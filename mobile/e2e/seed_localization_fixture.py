#!/usr/bin/env python3
"""Seed one deterministic, fictional assessment into an installed iOS simulator app."""

import argparse
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import zlib

APP_ID = "org.spinetest"
ASSESSMENTS_KEY = "spinecare.assessments.v1"
ACKNOWLEDGED_KEY = "spinecare.acknowledged.v1"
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

    ellipse(400, 130, 72, 82, fill)
    ellipse(400, 130, 72, 82, outline)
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


def fixture(photo_only: bool = False) -> dict:
    ident = "1796212800000-e2efixture"
    captured = FIXTURE_DATE
    rotation = {}
    for region, degrees in (() if photo_only else (("upperThoracic", -7.4), ("mainThoracic", 3.2), ("lumbar", 2.6))):
        rotation[region] = {
            "region": region,
            "degrees": degrees,
            "capturedAt": captured,
            "calibrationDegrees": 0.2,
            "stableForMs": 2000,
            "rangeDegrees": 0.3,
        }
    top, mid, bottom, left, right = [(point["x"], point["y"]) for point in POINTS]
    length = ((bottom[0] - top[0]) ** 2 + (bottom[1] - top[1]) ** 2) ** 0.5

    def distance(point: tuple[float, float]) -> float:
        return abs(
            (bottom[0] - top[0]) * (top[1] - point[1])
            - (top[0] - point[0]) * (bottom[1] - top[1])
        ) / length

    metrics = {
        "lowerBackOffset": (bottom[0] - top[0]) / length * 100,
        "midBackDeviation": distance(mid) / length * 100,
        "scapulaHeightGap": (right[1] - left[1]) / length * 100,
        "leftScapulaDistance": distance(left) / length * 100,
        "rightScapulaDistance": distance(right) / length * 100,
        "scapulaDistanceDifference": abs(distance(left) - distance(right)) / length * 100,
    }
    return {
        "schemaVersion": 1,
        "id": ident,
        "createdAt": captured,
        "photo": {"filename": f"{ident}.jpg", "width": WIDTH, "height": HEIGHT, "points": POINTS, "metrics": metrics},
        "rotation": rotation,
    }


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


def find_manifest(container: Path) -> Path:
    base = container / "Library" / "Application Support"
    matches = [path for path in base.glob("*/RCTAsyncLocalStorage_V1/manifest.json") if path.is_file()]
    if len(matches) != 1:
        raise RuntimeError(f"Expected exactly one AsyncStorage manifest in the target app container; found {len(matches)}.")
    return matches[0]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Seed one non-overwriting fictional assessment into an installed iOS simulator app.",
        epilog="Requires macOS Xcode simulator tools (xcrun) and sips. Run the onboarding Maestro flow and stop the app first; this helper does not install or launch it.",
    )
    parser.add_argument("--simulator-id", required=True, help="Explicit UDID of a booted iOS Simulator (physical devices are unsupported).")
    parser.add_argument("--bundle-id", required=True, help="Must be the installed SpineTest bundle ID: org.spinetest.")
    parser.add_argument("--standing-only", action="store_true", help="Leave all ATR regions unrecorded so instruction-only flows can reach trunk rotation.")
    parser.add_argument("--photo-only", action="store_true", help="Seed an assessment with no trunk-rotation readings.")
    args = parser.parse_args()
    if args.bundle_id != APP_ID:
        parser.error(f"--bundle-id must be {APP_ID}")

    try:
        container = simulator_container(args.simulator_id, args.bundle_id)
        manifest_path = find_manifest(container)
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if not isinstance(manifest, dict):
            raise RuntimeError("The target AsyncStorage manifest is not a JSON object.")
        if manifest.get(ACKNOWLEDGED_KEY) != "yes":
            raise RuntimeError("Run the normal onboarding Maestro flow first; acknowledged state is missing.")
        if ASSESSMENTS_KEY in manifest:
            raise RuntimeError("Refusing to overwrite existing assessments. Use a clean simulator and rerun onboarding.")

        assessment = fixture(photo_only=args.photo_only or args.standing_only)
        photo_dir = container / "Documents" / "assessments"
        photo_path = photo_dir / assessment["photo"]["filename"]
        if photo_path.exists():
            raise RuntimeError("Refusing to overwrite the fixture photo already in the target app container.")
        photo_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="spinetest-e2e-") as temporary:
            png_path = Path(temporary) / "fixture.png"
            png_path.write_bytes(synthetic_png())
            subprocess.run(["sips", "-s", "format", "jpeg", str(png_path), "--out", str(photo_path)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)

        manifest[ASSESSMENTS_KEY] = json.dumps([assessment], separators=(",", ":"))
        temporary_manifest = manifest_path.with_name(f".{manifest_path.name}.e2e-tmp")
        temporary_manifest.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
        os.replace(temporary_manifest, manifest_path)
        print(f"Seeded one fictional assessment ({assessment['id']}) in simulator {args.simulator_id}.")
        return 0
    except (OSError, ValueError, subprocess.CalledProcessError, RuntimeError, KeyError) as error:
        print(f"Fixture seeding failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
