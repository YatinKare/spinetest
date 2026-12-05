#!/usr/bin/env python3
"""Seed deterministic, fictional assessments into an installed iOS simulator app."""

import argparse
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

APP_ID = "org.spinetest"
ASSESSMENTS_KEY = "spinecare.assessments.v1"
ACKNOWLEDGED_KEY = "spinecare.acknowledged.v1"
LANGUAGE_KEY = "spinetest.language.v1"
POSTURE_REMINDER_KEY = "spinetest.posture-reminder.v1"
SUPPORTED_LANGUAGES = ("en", "ko")
SCENARIOS = ("default", "green", "yellow", "red", "photo-only", "multi-session")
FIXTURE_DATE = "2026-12-02T12:00:00.000Z"
WIDTH, HEIGHT = 800, 1200
POINTS = [
    {"x": 400, "y": 150},
    {"x": 422.5, "y": 450},
    {"x": 400, "y": 750},
    {"x": 240, "y": 375},
    {"x": 560, "y": 405},
]


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def synthetic_png() -> bytes:
    """Draw a neutral schematic figure without using or bundling a person's photo."""
    background = (246, 248, 252)
    outline = (91, 119, 176)
    fill = (219, 229, 248)
    pixels = bytearray(bytes(background) * WIDTH * HEIGHT)

    def pixel(x: int, y: int, color: tuple[int, int, int]) -> None:
        if 0 <= x < WIDTH and 0 <= y < HEIGHT:
            offset = (y * WIDTH + x) * 3
            pixels[offset : offset + 3] = bytes(color)

    def ellipse(cx: int, cy: int, rx: int, ry: int, color: tuple[int, int, int]) -> None:
        for y in range(max(0, cy - ry), min(HEIGHT, cy + ry + 1)):
            for x in range(max(0, cx - rx), min(WIDTH, cx + rx + 1)):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1:
                    pixel(x, y, color)

    def line(x0: int, y0: int, x1: int, y1: int, color: tuple[int, int, int], thickness: int = 1) -> None:
        dx, dy = abs(x1 - x0), abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        error = dx - dy
        while True:
            for oy in range(-thickness // 2, thickness // 2 + 1):
                for ox in range(-thickness // 2, thickness // 2 + 1):
                    pixel(x0 + ox, y0 + oy, color)
            if x0 == x1 and y0 == y1:
                break
            twice = 2 * error
            if twice > -dy:
                error -= dy
                x0 += sx
            if twice < dx:
                error += dx
                y0 += sy

    def polygon(points: list[tuple[int, int]], color: tuple[int, int, int]) -> None:
        ymin, ymax = min(y for _, y in points), max(y for _, y in points)
        for y in range(ymin, ymax + 1):
            crossings = []
            for index, (x1, y1) in enumerate(points):
                x2, y2 = points[(index + 1) % len(points)]
                if (y1 <= y < y2) or (y2 <= y < y1):
                    crossings.append(round(x1 + (y - y1) * (x2 - x1) / (y2 - y1)))
            crossings.sort()
            for start, end in zip(crossings[::2], crossings[1::2]):
                for x in range(start, end + 1):
                    pixel(x, y, color)

    # Draw outer head stroke first, then inner fill so the head fill remains visible.
    ellipse(400, 130, 77, 87, outline)
    ellipse(400, 130, 72, 82, fill)
    polygon([(325, 235), (475, 235), (535, 545), (485, 565), (465, 435), (455, 710), (445, 1080), (380, 1080), (370, 710), (350, 435), (315, 565), (265, 545)], fill)
    for a, b in [((325, 235), (475, 235)), ((475, 235), (535, 545)), ((535, 545), (485, 565)), ((485, 565), (465, 435)), ((465, 435), (455, 710)), ((455, 710), (445, 1080)), ((445, 1080), (380, 1080)), ((380, 1080), (370, 710)), ((370, 710), (350, 435)), ((350, 435), (315, 565)), ((315, 565), (265, 545)), ((265, 545), (325, 235))]:
        line(*a, *b, outline, 5)
    line(400, 260, 400, 760, outline, 6)
    line(260, 375, 560, 405, (139, 159, 203), 4)
    for point in POINTS:
        ellipse(round(point["x"]), round(point["y"]), 9, 9, (49, 94, 251))

    rows = b"".join(b"\0" + pixels[y * WIDTH * 3 : (y + 1) * WIDTH * 3] for y in range(HEIGHT))
    header = struct.pack(">IIBBBBB", WIDTH, HEIGHT, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", header) + png_chunk(b"IDAT", zlib.compress(rows, 9)) + png_chunk(b"IEND", b"")


def compute_metrics(points: list[dict[str, float]]) -> dict[str, float]:
    top, mid, bottom, left, right = [(point["x"], point["y"]) for point in points]
    length = ((bottom[0] - top[0]) ** 2 + (bottom[1] - top[1]) ** 2) ** 0.5

    def distance(point: tuple[float, float]) -> float:
        return abs(
            (bottom[0] - top[0]) * (top[1] - point[1])
            - (top[0] - point[0]) * (bottom[1] - top[1])
        ) / length

    return {
        "lowerBackOffset": (bottom[0] - top[0]) / length * 100,
        "midBackDeviation": distance(mid) / length * 100,
        "scapulaHeightGap": (right[1] - left[1]) / length * 100,
        "leftScapulaDistance": distance(left) / length * 100,
        "rightScapulaDistance": distance(right) / length * 100,
        "scapulaDistanceDifference": abs(distance(left) - distance(right)) / length * 100,
    }


def build_assessment(
    ident: str,
    created_at: str,
    readings: tuple[tuple[str, float], ...],
    points: list[dict[str, float]] = POINTS,
) -> dict:
    rotation = {}
    for region, degrees in readings:
        rotation[region] = {
            "region": region,
            "degrees": degrees,
            "capturedAt": created_at,
            "calibrationDegrees": 0.2,
            "stableForMs": 2000,
            "rangeDegrees": 0.3,
        }
    return {
        "schemaVersion": 2,
        "id": ident,
        "createdAt": created_at,
        "photo": {
            "filename": f"{ident}.jpg",
            "width": WIDTH,
            "height": HEIGHT,
            "points": [dict(point) for point in points],
            "metrics": compute_metrics(points),
        },
        "rotation": rotation,
    }


def build_scenario(scenario: str) -> list[dict]:
    """Build deterministic schema-v2 Assessment records for a named E2E scenario."""
    if scenario == "default":
        return [build_assessment("1796212800000-e2efixture", FIXTURE_DATE, (("thoracic", -7.4), ("lumbar", 2.6)))]
    if scenario == "green":
        return [build_assessment("1796212800000-e2egreen", FIXTURE_DATE, (("thoracic", 2.2), ("lumbar", -1.8)))]
    if scenario == "yellow":
        return [build_assessment("1796212800000-e2eyellow", FIXTURE_DATE, (("thoracic", 5.6), ("lumbar", -2.4)))]
    if scenario == "red":
        return [build_assessment("1796212800000-e2ered", FIXTURE_DATE, (("thoracic", -8.4), ("lumbar", 3.1)))]
    if scenario == "photo-only":
        return [build_assessment("1796212800000-e2efixture", FIXTURE_DATE, ())]
    if scenario == "multi-session":
        # Stored newest-first (matching App.tsx saveStanding); HistoryChart sorts chronologically.
        return [
            build_assessment("1796212800000-e2esession3", "2026-12-02T12:00:00.000Z", (("thoracic", -6.2), ("lumbar", 2.4))),
            build_assessment("1795608000000-e2esession2", "2026-11-25T12:00:00.000Z", (("thoracic", -7.1), ("lumbar", 2.8))),
            build_assessment("1795003200000-e2esession1", "2026-11-18T12:00:00.000Z", (("thoracic", -4.2), ("lumbar", 1.9))),
        ]
    raise ValueError(f"Unsupported scenario: {scenario!r}. Expected one of {', '.join(SCENARIOS)}.")


def fixture(photo_only: bool = False) -> dict:
    """Backward-compatible helper returning the single default or photo-only fixture."""
    return build_scenario("photo-only" if photo_only else "default")[0]


def simulator_container(simulator_id: str, bundle_id: str) -> Path:
    devices = json.loads(subprocess.check_output(["xcrun", "simctl", "list", "devices", "--json"], text=True))
    device = next((item for group in devices["devices"].values() for item in group if item.get("udid") == simulator_id), None)
    if not device or not device.get("isAvailable") or device.get("state") != "Booted":
        raise RuntimeError("The supplied simulator ID must identify an available, booted simulator.")
    result = subprocess.check_output(["xcrun", "simctl", "get_app_container", simulator_id, bundle_id, "data"], text=True).strip()
    container = Path(result).resolve(strict=True)
    if not container.is_dir():
        raise RuntimeError("The installed app data container could not be resolved.")
    return container


def find_manifest(container: Path, *, create_if_missing: bool = False) -> Path:
    base = container / "Library" / "Application Support"
    matches = [path for path in base.glob("*/RCTAsyncLocalStorage_V1/manifest.json") if path.is_file()]
    if len(matches) == 1:
        return matches[0]
    if len(matches) > 1:
        raise RuntimeError(f"Expected at most one AsyncStorage manifest in the target app container; found {len(matches)}.")
    if not create_if_missing:
        raise RuntimeError("Expected exactly one AsyncStorage manifest in the target app container; found 0.")
    manifest_path = base / APP_ID / "RCTAsyncLocalStorage_V1" / "manifest.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text("{}", encoding="utf-8")
    return manifest_path


def write_fixture_photos(photo_paths: list[Path], *, dry_run: bool = False) -> None:
    if not photo_paths:
        return
    png_bytes = synthetic_png()
    sips_path = shutil.which("sips")
    if sips_path:
        with tempfile.TemporaryDirectory(prefix="spinetest-e2e-") as temporary:
            png_path = Path(temporary) / "fixture.png"
            png_path.write_bytes(png_bytes)
            subprocess.run(
                [sips_path, "-s", "format", "jpeg", str(png_path), "--out", str(photo_paths[0])],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
            )
        for extra_path in photo_paths[1:]:
            shutil.copyfile(photo_paths[0], extra_path)
        return
    if dry_run:
        for photo_path in photo_paths:
            photo_path.write_bytes(png_bytes)
        return
    raise RuntimeError("macOS 'sips' is required to convert fixture photos to JPEG (use --dry-run-dir on non-macOS hosts).")


def seed_container(
    container: Path,
    *,
    scenario: str = "default",
    reset: bool = False,
    language: str | None = None,
    dry_run: bool = False,
) -> list[dict]:
    if language is not None and language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"Unsupported language: {language!r}. Expected one of {', '.join(SUPPORTED_LANGUAGES)}.")
    assessments = build_scenario(scenario)

    if dry_run:
        container.mkdir(parents=True, exist_ok=True)
    manifest_path = find_manifest(container, create_if_missing=reset)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict):
        raise RuntimeError("The target AsyncStorage manifest is not a JSON object.")

    if reset:
        manifest[ACKNOWLEDGED_KEY] = "yes"
        manifest.pop(POSTURE_REMINDER_KEY, None)
    else:
        if manifest.get(ACKNOWLEDGED_KEY) != "yes":
            raise RuntimeError("Run the normal onboarding Maestro flow first (or pass --reset); acknowledged state is missing.")
        if ASSESSMENTS_KEY in manifest:
            raise RuntimeError("Refusing to overwrite existing assessments. Pass --reset or use a clean simulator.")

    if language is not None:
        manifest[LANGUAGE_KEY] = language

    photo_dir = container / "Documents" / "assessments"
    photo_paths = [photo_dir / assessment["photo"]["filename"] for assessment in assessments]
    if reset:
        if photo_dir.is_dir():
            for existing in photo_dir.glob("*.jpg"):
                existing.unlink()
    else:
        existing_photos = [path for path in photo_paths if path.exists()]
        if existing_photos:
            raise RuntimeError(f"Refusing to overwrite existing fixture photo(s): {', '.join(p.name for p in existing_photos)}.")

    photo_dir.mkdir(parents=True, exist_ok=True)
    write_fixture_photos(photo_paths, dry_run=dry_run)

    manifest[ASSESSMENTS_KEY] = json.dumps(assessments, separators=(",", ":"))
    temporary_manifest = manifest_path.with_name(f".{manifest_path.name}.e2e-tmp")
    temporary_manifest.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    os.replace(temporary_manifest, manifest_path)
    return assessments


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Seed deterministic fictional assessment fixtures into an installed iOS simulator app.",
        epilog="Requires macOS Xcode simulator tools (xcrun) and sips unless --dry-run-dir is passed.",
    )
    target_group = parser.add_mutually_exclusive_group(required=True)
    target_group.add_argument("--simulator-id", help="Explicit UDID of a booted iOS Simulator (physical devices are unsupported).")
    target_group.add_argument("--dry-run-dir", type=Path, help="Seed into a local directory simulating an app data container (no xcrun/sips required).")
    parser.add_argument("--bundle-id", default=APP_ID, help=f"Installed SpineTest bundle ID (must be {APP_ID}).")
    parser.add_argument("--scenario", choices=SCENARIOS, default="default", help="Named assessment fixture scenario to seed.")
    parser.add_argument("--standing-only", action="store_true", help="Backward-compatible alias for --scenario photo-only.")
    parser.add_argument("--photo-only", action="store_true", help="Backward-compatible alias for --scenario photo-only.")
    parser.add_argument("--reset", "--force", dest="reset", action="store_true", help="Initialize AsyncStorage if missing, acknowledge onboarding, clear posture reminders, and overwrite existing fixtures.")
    parser.add_argument("--language", choices=SUPPORTED_LANGUAGES, help="Optional language preference (en or ko) to write into spinetest.language.v1.")
    return parser


def resolve_scenario(args: argparse.Namespace, parser: argparse.ArgumentParser) -> str:
    if args.photo_only or args.standing_only:
        if args.scenario not in ("default", "photo-only"):
            parser.error(f"--photo-only/--standing-only cannot be combined with --scenario {args.scenario}")
        return "photo-only"
    return args.scenario


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.bundle_id != APP_ID:
        parser.error(f"--bundle-id must be {APP_ID}")
    scenario = resolve_scenario(args, parser)

    try:
        dry_run = args.dry_run_dir is not None
        container = args.dry_run_dir if dry_run else simulator_container(args.simulator_id, args.bundle_id)
        assessments = seed_container(
            container,
            scenario=scenario,
            reset=args.reset,
            language=args.language,
            dry_run=dry_run,
        )
        ids = ", ".join(item["id"] for item in assessments)
        target_label = f"dry-run dir {container}" if dry_run else f"simulator {args.simulator_id}"
        print(f"Seeded {len(assessments)} fictional assessment(s) [{scenario}] ({ids}) in {target_label}.")
        return 0
    except (OSError, ValueError, subprocess.CalledProcessError, RuntimeError, KeyError) as error:
        print(f"Fixture seeding failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
