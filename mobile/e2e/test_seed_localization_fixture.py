#!/usr/bin/env python3
"""Unit tests for seed_localization_fixture.py (runs on Linux/macOS without Xcode)."""

import json
from pathlib import Path
import re
import struct
import tempfile
import unittest
import zlib

import seed_localization_fixture as seeder

ID_PATTERN = re.compile(r"^\d+-[a-z0-9]+$")


def decode_rgb_pixel(png_bytes: bytes, x: int, y: int) -> tuple[int, int, int]:
    assert png_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    offset = 8
    width = height = 0
    idat = bytearray()
    while offset < len(png_bytes):
        length = struct.unpack(">I", png_bytes[offset : offset + 4])[0]
        kind = png_bytes[offset + 4 : offset + 8]
        data = png_bytes[offset + 8 : offset + 8 + length]
        offset += 12 + length
        if kind == b"IHDR":
            width, height = struct.unpack(">II", data[:8])
        elif kind == b"IDAT":
            idat.extend(data)
    raw = zlib.decompress(bytes(idat))
    stride = 1 + width * 3
    row_start = y * stride + 1
    px = row_start + x * 3
    return raw[px], raw[px + 1], raw[px + 2]


class SeedLocalizationFixtureTests(unittest.TestCase):
    def test_synthetic_png_preserves_head_fill_inside_outline(self) -> None:
        png = seeder.synthetic_png()
        # Center of head (400, 130) must be fill (not overwritten by outline),
        # while the ring at (400, 130 - 85 = 45) must be outline.
        self.assertEqual(decode_rgb_pixel(png, 400, 130), (219, 229, 248))
        self.assertEqual(decode_rgb_pixel(png, 400, 45), (91, 119, 176))

    def test_all_scenarios_match_schema_v2_and_takeaway_bands(self) -> None:
        expected_bands = {
            "default": ("red", 1),
            "green": ("green", 1),
            "yellow": ("yellow", 1),
            "red": ("red", 1),
            "photo-only": (None, 1),
            "multi-session": ("yellow", 3),
        }
        for scenario, (expected_band, expected_count) in expected_bands.items():
            with self.subTest(scenario=scenario):
                items = seeder.build_scenario(scenario)
                self.assertEqual(len(items), expected_count)
                seen_ids = set()
                for item in items:
                    self.assertEqual(item["schemaVersion"], 2)
                    self.assertRegex(item["id"], ID_PATTERN)
                    self.assertNotIn(item["id"], seen_ids)
                    seen_ids.add(item["id"])
                    self.assertEqual(item["photo"]["filename"], f"{item['id']}.jpg")
                    self.assertEqual(len(item["photo"]["points"]), 5)
                    for region, reading in item["rotation"].items():
                        self.assertIn(region, ("thoracic", "lumbar"))
                        self.assertEqual(reading["region"], region)
                        self.assertEqual(reading["capturedAt"], item["createdAt"])

                latest = items[0]
                if expected_band is None:
                    self.assertEqual(latest["rotation"], {})
                else:
                    largest = max(abs(r["degrees"]) for r in latest["rotation"].values())
                    band = "green" if largest < 5 else "yellow" if largest < 7 else "red"
                    self.assertEqual(band, expected_band)

        # Multi-session timestamps are distinct and stored newest-first.
        multi = seeder.build_scenario("multi-session")
        dates = [item["createdAt"] for item in multi]
        self.assertEqual(len(set(dates)), 3)
        self.assertEqual(dates, sorted(dates, reverse=True))

    def test_reset_initializes_fresh_container_and_preserves_language(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            container = Path(tmp) / "container"
            rc = seeder.main(["--dry-run-dir", str(container), "--reset", "--scenario", "green", "--language", "en"])
            self.assertEqual(rc, 0)

            manifest_path = container / "Library" / "Application Support" / seeder.APP_ID / "RCTAsyncLocalStorage_V1" / "manifest.json"
            self.assertTrue(manifest_path.is_file())
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(manifest[seeder.ACKNOWLEDGED_KEY], "yes")
            self.assertEqual(manifest[seeder.LANGUAGE_KEY], "en")
            assessments = json.loads(manifest[seeder.ASSESSMENTS_KEY])
            self.assertEqual(len(assessments), 1)
            self.assertEqual(assessments[0]["id"], "1796212800000-e2egreen")
            self.assertTrue((container / "Documents" / "assessments" / "1796212800000-e2egreen.jpg").is_file())

            # Inject a posture reminder, then re-seed with --force without --language:
            # posture reminder must be cleared, language preserved, and stale photo cleaned.
            manifest[seeder.POSTURE_REMINDER_KEY] = json.dumps({"enabled": True, "intervalMinutes": 30, "notificationId": "n1"})
            manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

            rc2 = seeder.main(["--dry-run-dir", str(container), "--force", "--scenario", "multi-session"])
            self.assertEqual(rc2, 0)
            manifest2 = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertNotIn(seeder.POSTURE_REMINDER_KEY, manifest2)
            self.assertEqual(manifest2[seeder.LANGUAGE_KEY], "en")
            assessments2 = json.loads(manifest2[seeder.ASSESSMENTS_KEY])
            self.assertEqual(len(assessments2), 3)
            photos = sorted(p.name for p in (container / "Documents" / "assessments").glob("*.jpg"))
            self.assertEqual(
                photos,
                [
                    "1795003200000-e2esession1.jpg",
                    "1795608000000-e2esession2.jpg",
                    "1796212800000-e2esession3.jpg",
                ],
            )

    def test_non_reset_safety_guards_and_backward_compat_flags(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            container = Path(tmp) / "container"
            # Missing manifest fails without --reset.
            self.assertEqual(seeder.main(["--dry-run-dir", str(container)]), 1)

            # Manifest without acknowledged fails without --reset.
            manifest_path = container / "Library" / "Application Support" / seeder.APP_ID / "RCTAsyncLocalStorage_V1" / "manifest.json"
            manifest_path.parent.mkdir(parents=True, exist_ok=True)
            manifest_path.write_text("{}", encoding="utf-8")
            self.assertEqual(seeder.main(["--dry-run-dir", str(container)]), 1)

            # Acknowledged manifest succeeds with --standing-only.
            manifest_path.write_text(json.dumps({seeder.ACKNOWLEDGED_KEY: "yes"}), encoding="utf-8")
            self.assertEqual(seeder.main(["--dry-run-dir", str(container), "--standing-only"]), 0)
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(json.loads(manifest[seeder.ASSESSMENTS_KEY])[0]["rotation"], {})

            # Refuses overwrite without --reset.
            self.assertEqual(seeder.main(["--dry-run-dir", str(container), "--photo-only"]), 1)

            # Succeeds with --reset and --photo-only.
            self.assertEqual(seeder.main(["--dry-run-dir", str(container), "--reset", "--photo-only"]), 0)

    def test_conflicting_scenario_and_photo_only_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(SystemExit) as ctx:
                seeder.main(["--dry-run-dir", tmp, "--scenario", "green", "--photo-only"])
            self.assertNotEqual(ctx.exception.code, 0)


if __name__ == "__main__":
    unittest.main()
