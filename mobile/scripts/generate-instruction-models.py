#!/usr/bin/env python3
"""Rebuild the CC0 animated instruction GLBs from the bundled Quaternius source.

Requires Python 3 and NumPy (used by simplify-instruction-source.py for mesh
smoothing and skinned-space remapping). Child scripts use this Python interpreter.
"""
import argparse
import json
import struct
import subprocess
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_MODELS_DIR = SCRIPT_DIR.parent / "assets" / "models"
DEFAULT_SOURCE = DEFAULT_MODELS_DIR / "quaternius-universal-base-source.glb"


def read_glb(path):
    raw = path.read_bytes()
    magic, version, total = struct.unpack_from("<4sII", raw)
    assert (magic, version, total) == (b"glTF", 2, len(raw)), f"invalid GLB header: {path}"
    offset = 12
    document = None
    binary = None
    while offset < len(raw):
        chunk_length, chunk_type = struct.unpack_from("<II", raw, offset)
        offset += 8
        chunk = raw[offset:offset + chunk_length]
        assert len(chunk) == chunk_length, f"truncated GLB chunk: {path}"
        offset += chunk_length
        if chunk_type == 0x4E4F534A:
            document = json.loads(chunk)
        elif chunk_type == 0x004E4942:
            binary = chunk
    assert document is not None and binary is not None, f"missing GLB chunks: {path}"
    return document, binary


def accessor_bytes(document, binary, accessor_index):
    accessor = document["accessors"][accessor_index]
    view = document["bufferViews"][accessor["bufferView"]]
    component_sizes = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    type_widths = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
    item_size = component_sizes[accessor["componentType"]] * type_widths[accessor["type"]]
    stride = view.get("byteStride", item_size)
    offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    return b"".join(binary[offset + i * stride:offset + i * stride + item_size]
                    for i in range(accessor["count"]))


def validate_generated(source_path, character_paths, phone_path, overview_path):
    source, source_binary = read_glb(source_path)
    source_skin = source["skins"][0]
    source_ibm = accessor_bytes(source, source_binary, source_skin["inverseBindMatrices"])
    source_skin_attributes = []
    for mesh in source["meshes"]:
        for primitive in mesh["primitives"]:
            attributes = primitive["attributes"]
            for semantic in ("JOINTS_0", "WEIGHTS_0", "JOINTS_1", "WEIGHTS_1"):
                if semantic in attributes:
                    source_skin_attributes.append((semantic, accessor_bytes(source, source_binary, attributes[semantic])))

    for output_path in character_paths:
        document, binary = read_glb(output_path)
        assert len(document["skins"]) == 1, f"expected one preserved skin: {output_path}"
        skin = document["skins"][0]
        assert len(skin["joints"]) == len(source_skin["joints"]), f"joint count changed: {output_path}"
        assert accessor_bytes(document, binary, skin["inverseBindMatrices"]) == source_ibm, f"inverse binds changed: {output_path}"
        output_skin_attributes = []
        for mesh in document["meshes"][:len(source["meshes"])]:
            for primitive in mesh["primitives"]:
                attributes = primitive["attributes"]
                for semantic in ("JOINTS_0", "WEIGHTS_0", "JOINTS_1", "WEIGHTS_1"):
                    if semantic in attributes:
                        output_skin_attributes.append((semantic, accessor_bytes(document, binary, attributes[semantic])))
        assert output_skin_attributes == source_skin_attributes, f"skin weights or joint indices changed: {output_path}"
        assert all(0 <= child < len(document["nodes"]) for node in document["nodes"]
                   for child in node.get("children", [])), f"invalid node hierarchy: {output_path}"
        assert all("mesh" not in node or 0 <= node["mesh"] < len(document["meshes"])
                   for node in document["nodes"]), f"invalid mesh reference: {output_path}"
        assert len(document["animations"]) == 1, f"expected one animation: {output_path}"
        animation = document["animations"][0]
        assert len(animation["channels"]) > 0 and len(animation["samplers"]) > 0
        for sampler in animation["samplers"]:
            times = document["accessors"][sampler["input"]]
            assert times["min"] == [0.0] and abs(times["max"][0] - 2.6) < 1e-5, f"animation must last 2.6 seconds: {output_path}"
        for channel in animation["channels"]:
            sampler = animation["samplers"][channel["sampler"]]
            target = channel["target"]
            accessor = document["accessors"][sampler["output"]]
            components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[accessor["type"]]
            view = document["bufferViews"][accessor["bufferView"]]
            value_offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
            values = struct.unpack_from(f"<{accessor['count'] * components}f", binary, value_offset)
            final_value = list(values[-components:])
            static_value = document["nodes"][target["node"]].get(
                target["path"], [0.0, 0.0, 0.0, 1.0] if components == 4 else [0.0] * components
            )
            assert all(abs(a - b) < 1e-5 for a, b in zip(final_value, static_value)), \
                f"static default pose differs from animation end pose: {output_path}"

        names = {node.get("name"): i for i, node in enumerate(document["nodes"])}
        assert {"thoracic", "lumbar"} <= names.keys(), f"dorsal region overlays missing: {output_path}"
        for region in ("thoracic", "lumbar"):
            assert document["nodes"][names[region]].get("skin") == 0, f"{region} overlay must be skinned"

        if output_path.name == "forward-bend-instruction.glb":
            assert animation["name"] == "Forward bend 0 to 75 degrees", "expected 0 to 75 degree bend clip"
            assert {"spine_01", "spine_03", "operator-phone", "phone-visuals", "thoracic", "lumbar"} <= names.keys()
            assert names["operator-phone"] in document["nodes"][names["spine_03"]]["children"]
            assert set(document["extras"]["phonePlacements"]) == {"thoracic", "lumbar"}
            placements = document["extras"]["phonePlacements"]
            assert all(placement["hold"] == "upright-landscape-charger-left" for placement in placements.values())
            assert all(abs(placement["edgeClearanceMeters"] - 0.007) < 1e-6 for placement in placements.values()), \
                "each long bottom edge must keep 7 mm clearance from the final skinned back"
            expected_nodes = {
                "phone-case", "phone-screen", "phone-rear-camera",
                "charger-port", "charger-port-ring",
                "operator-hands", "operator-hand-left", "operator-hand-right",
                "crest-guide", "crest-arc", "crest-peak",
            }
            assert expected_nodes <= names.keys(), f"missing forward-bend nodes: {expected_nodes - names.keys()}"
            assert "operator-thumb--1" not in names and "operator-thumb-1" not in names, \
                "boxy thumb cubes must be replaced by Quaternius 3D hands"

            def multiply(a, b):
                x, y, z, w = a
                X, Y, Z, W = b
                return [w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X,
                        w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z]

            parents = {child: parent for parent, node in enumerate(document["nodes"]) for child in node.get("children", [])}

            def world_rotation(index):
                local = document["nodes"][index].get("rotation", [0, 0, 0, 1])
                return multiply(world_rotation(parents[index]), local) if index in parents else local

            screen = world_rotation(names["operator-phone"])
            assert all(abs(value) < 1e-6 for value in screen[:3]) and abs(abs(screen[3]) - 1) < 1e-6, \
                "phone must be upright with screen facing operator"
            assert len(placements) == 2 and all(len(p["position"]) == 3 and len(p["rotation"]) == 4 for p in placements.values())
        print(f"{output_path.name}: GLB structure, 2.6 s animation, {len(skin['joints'])} joints and unchanged skin weights/IBMs valid")

    phone_doc, _ = read_glb(phone_path)
    phone_names = {node.get("name") for node in phone_doc["nodes"] if node.get("name")}
    expected_phone = {
        "standalone-phone", "phone-case", "phone-screen", "phone-rear-camera",
        "charger-port", "charger-port-ring", "studio-table", "flip-arrow",
        "flip-arrow-arc", "flip-arrow-head",
    }
    assert expected_phone <= phone_names, f"missing standalone phone nodes: {expected_phone - phone_names}"
    print(f"{phone_path.name}: standalone phone, tabletop, and 3D clockwise arrow valid")

    ov_doc, _ = read_glb(overview_path)
    ov_names = {node.get("name") for node in ov_doc["nodes"] if node.get("name")}
    expected_ov = {"overview-left", "overview-right", "overview-thoracic", "overview-lumbar"}
    assert expected_ov <= ov_names, f"missing overview pair nodes: {expected_ov - ov_names}"
    print(f"{overview_path.name}: dual upright Thoracic/Lumbar pair valid")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="Quaternius Universal Base Characters source GLB")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_MODELS_DIR,
                        help="directory for generated instruction GLBs")
    args = parser.parse_args()
    source = args.source.resolve()
    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    rest = output_dir / ".instruction-model-rest.glb"
    standing = output_dir / "standing-instruction.glb"
    bend = output_dir / "forward-bend-instruction.glb"
    phone = output_dir / "phone-instruction.glb"
    overview = output_dir / "overview-pair-instruction.glb"

    try:
        subprocess.run([
            sys.executable, str(SCRIPT_DIR / "simplify-instruction-source.py"),
            "--source", str(source), "--output", str(rest),
        ], check=True)
        subprocess.run([
            sys.executable, str(SCRIPT_DIR / "build-instruction-candidates.py"),
            "--source", str(rest),
            "--hands-source", str(source),
            "--standing-output", str(standing),
            "--bend-output", str(bend),
            "--phone-output", str(phone),
            "--overview-output", str(overview),
        ], check=True)
        validate_generated(source, (standing, bend), phone, overview)
        document, _ = read_glb(bend)
        (output_dir / "forward-bend-placements.json").write_text(json.dumps(document["extras"]["phonePlacements"], indent=2) + "\n")
    finally:
        rest.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
