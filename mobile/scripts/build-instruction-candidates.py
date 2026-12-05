#!/usr/bin/env python3
"""Build posed Quaternius CC0 GLBs while preserving source skin/bind data."""
import argparse
import copy
import json
import math
import struct
import zlib
from pathlib import Path

import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, required=True, help='simplified rest GLB')
parser.add_argument('--hands-source', type=Path, required=True, help='unsmoothed source GLB for detailed operator hands')
parser.add_argument('--standing-output', type=Path, required=True)
parser.add_argument('--bend-output', type=Path, required=True)
parser.add_argument('--phone-output', type=Path, required=True)
parser.add_argument('--overview-output', type=Path, required=True)
args = parser.parse_args()


def read_glb(path: Path):
    raw = path.read_bytes()
    magic, version, total = struct.unpack_from('<4sII', raw, 0)
    assert magic == b'glTF' and version == 2 and total == len(raw), f'invalid GLB: {path}'
    offset = 12
    doc = None
    binary = b''
    while offset < len(raw):
        n, t = struct.unpack_from('<II', raw, offset)
        offset += 8
        chunk = raw[offset : offset + n]
        offset += n
        if t == 0x4E4F534A:
            doc = json.loads(chunk)
        elif t == 0x004E4942:
            binary = chunk
    assert doc is not None and binary is not None
    return doc, binary


def pack_glb(doc, binary, path: Path):
    doc['buffers'][0]['byteLength'] = len(binary)
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    binary = bytes(binary)
    binary += b'\0' * ((-len(binary)) % 4)
    path.write_bytes(
        struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(binary))
        + struct.pack('<II', len(js), 0x4E4F534A)
        + js
        + struct.pack('<II', len(binary), 0x004E4942)
        + binary
    )


def read_acc(doc, binary, idx):
    a = doc['accessors'][idx]
    v = doc['bufferViews'][a['bufferView']]
    w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    fmt = {5126: 'f', 5123: 'H', 5125: 'I', 5121: 'B'}[a['componentType']]
    sz = struct.calcsize(fmt)
    st = v.get('byteStride', w * sz)
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.array(
        [struct.unpack_from('<' + fmt * w, binary, off + i * st) for i in range(a['count'])],
        dtype=float,
    )


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_rgb: int, alpha: float = 1.0):
    r = ((hex_rgb >> 16) & 0xFF) / 255.0
    g = ((hex_rgb >> 8) & 0xFF) / 255.0
    b = (hex_rgb & 0xFF) / 255.0
    return [srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha]


def encode_rgba_png(img: np.ndarray) -> bytes:
    """Encode an HxWx4 uint8 array as a valid RGBA PNG using only stdlib zlib."""
    h, w, c = img.shape
    assert c == 4 and img.dtype == np.uint8
    raw = b''.join(b'\x00' + img[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    return (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', ihdr)
        + chunk(b'IDAT', zlib.compress(raw, level=9))
        + chunk(b'IEND', b'')
    )


def smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def make_back_zone_png(region: str, size: int = 128) -> bytes:
    """Generate an anti-aliased RGBA dorsal zone highlight + spinal midline PNG."""
    u = np.linspace(0.0, 1.0, size)
    v = np.linspace(0.0, 1.0, size)
    uu, vv = np.meshgrid(u, v)
    # glTF UV (0,0) is top-left of PNG; map u->x in [-0.20, 0.20], v->y top-to-bottom.
    x = -0.20 + 0.40 * uu
    if region == 'thoracic':
        y = 1.54 - 0.44 * vv
        y_mask = smoothstep_np(1.14, 1.18, y) * (1.0 - smoothstep_np(1.45, 1.50, y))
        zone_rgb = np.array([56.0, 102.0, 245.0])  # sRGB ~ (0.22, 0.40, 0.96)
        spine_rgb = np.array([26.0, 46.0, 122.0])  # sRGB ~ (0.10, 0.18, 0.48)
    else:
        y = 1.20 - 0.28 * vv
        y_mask = smoothstep_np(0.95, 0.99, y) * (1.0 - smoothstep_np(1.13, 1.17, y))
        zone_rgb = np.array([26.0, 153.0, 166.0])  # sRGB ~ (0.10, 0.60, 0.65)
        spine_rgb = np.array([15.0, 77.0, 92.0])

    torso_w = 1.0 - smoothstep_np(0.11, 0.175, np.abs(x))
    mask = torso_w * y_mask
    spine_line = 1.0 - smoothstep_np(0.008, 0.022, np.abs(x))

    # Blend zone color with darker spinal midline
    t_spine = (spine_line * 0.62)[..., None]
    rgb = zone_rgb * (1.0 - t_spine) + spine_rgb * t_spine
    alpha = np.clip(mask * 0.58 + mask * spine_line * 0.16, 0.0, 0.80) * 255.0

    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(np.round(alpha), 0, 255).astype(np.uint8)
    return encode_rgba_png(rgba)


def _draw_segment_sdf(canvas: np.ndarray, p0, p1, half_width: float, color_rgb):
    h, w, _ = canvas.shape
    x0, y0 = p0
    x1, y1 = p1
    pad = int(math.ceil(half_width + 3))
    xmin = max(0, int(min(x0, x1)) - pad)
    xmax = min(w, int(max(x0, x1)) + pad + 1)
    ymin = max(0, int(min(y0, y1)) - pad)
    ymax = min(h, int(max(y0, y1)) + pad + 1)
    if xmin >= xmax or ymin >= ymax:
        return
    xs = np.arange(xmin, xmax, dtype=float)[None, :]
    ys = np.arange(ymin, ymax, dtype=float)[:, None]
    dx = x1 - x0
    dy = y1 - y0
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 < 1e-6 else np.clip(((xs - x0) * dx + (ys - y0) * dy) / l2, 0.0, 1.0)
    dist = np.hypot(xs - (x0 + t * dx), ys - (y0 + t * dy))
    cov = np.clip(half_width + 0.7 - dist, 0.0, 1.0)[..., None]
    patch = canvas[ymin:ymax, xmin:xmax, :3].astype(float)
    canvas[ymin:ymax, xmin:xmax, :3] = np.clip(
        patch * (1.0 - cov) + np.array(color_rgb, dtype=float) * cov, 0, 255
    ).astype(np.uint8)


def _draw_circle_sdf(canvas: np.ndarray, cx: float, cy: float, radius: float, color_rgb, ring_thickness: float = 0.0):
    h, w, _ = canvas.shape
    pad = int(math.ceil(radius + ring_thickness + 3))
    xmin = max(0, int(cx) - pad)
    xmax = min(w, int(cx) + pad + 1)
    ymin = max(0, int(cy) - pad)
    ymax = min(h, int(cy) + pad + 1)
    if xmin >= xmax or ymin >= ymax:
        return
    xs = np.arange(xmin, xmax, dtype=float)[None, :]
    ys = np.arange(ymin, ymax, dtype=float)[:, None]
    dist = np.hypot(xs - cx, ys - cy)
    if ring_thickness > 0:
        cov = np.clip(ring_thickness * 0.5 + 0.7 - np.abs(dist - radius), 0.0, 1.0)[..., None]
    else:
        cov = np.clip(radius + 0.7 - dist, 0.0, 1.0)[..., None]
    patch = canvas[ymin:ymax, xmin:xmax, :3].astype(float)
    canvas[ymin:ymax, xmin:xmax, :3] = np.clip(
        patch * (1.0 - cov) + np.array(color_rgb, dtype=float) * cov, 0, 255
    ).astype(np.uint8)


def _draw_rounded_rect_sdf(canvas: np.ndarray, x0: float, y0: float, x1: float, y1: float, r: float, color_rgb):
    h, w, _ = canvas.shape
    xmin = max(0, int(x0) - 3)
    xmax = min(w, int(x1) + 4)
    ymin = max(0, int(y0) - 3)
    ymax = min(h, int(y1) + 4)
    xs = np.arange(xmin, xmax, dtype=float)[None, :]
    ys = np.arange(ymin, ymax, dtype=float)[:, None]
    cx = 0.5 * (x0 + x1)
    cy = 0.5 * (y0 + y1)
    hx = 0.5 * (x1 - x0) - r
    hy = 0.5 * (y1 - y0) - r
    qx = np.abs(xs - cx) - hx
    qy = np.abs(ys - cy) - hy
    dist = np.hypot(np.maximum(qx, 0.0), np.maximum(qy, 0.0)) + np.minimum(np.maximum(qx, qy), 0.0) - r
    cov = np.clip(0.7 - dist, 0.0, 1.0)[..., None]
    patch = canvas[ymin:ymax, xmin:xmax, :3].astype(float)
    canvas[ymin:ymax, xmin:xmax, :3] = np.clip(
        patch * (1.0 - cov) + np.array(color_rgb, dtype=float) * cov, 0, 255
    ).astype(np.uint8)


def _draw_glyph(canvas: np.ndarray, ch: str, x: float, y: float, w: float, h: float, stroke: float, color_rgb):
    """Draw clean geometric sans-serif glyphs for 0, 2, 4, '.', '°'."""
    if ch == '0':
        # Vertical pill-oval zero
        r = w * 0.44
        cx = x + w * 0.5
        top_y = y + r
        bot_y = y + h - r
        for i in range(28):
            a0 = (i / 28.0) * 2.0 * math.pi
            a1 = ((i + 1) / 28.0) * 2.0 * math.pi
            p0 = (cx + math.cos(a0) * (w * 0.46), y + h * 0.5 + math.sin(a0) * (h * 0.48))
            p1 = (cx + math.cos(a1) * (w * 0.46), y + h * 0.5 + math.sin(a1) * (h * 0.48))
            _draw_segment_sdf(canvas, p0, p1, stroke, color_rgb)
    elif ch == '4':
        _draw_segment_sdf(canvas, (x + w * 0.72, y + h * 0.04), (x + w * 0.72, y + h * 0.96), stroke, color_rgb)
        _draw_segment_sdf(canvas, (x + w * 0.70, y + h * 0.05), (x + w * 0.08, y + h * 0.68), stroke, color_rgb)
        _draw_segment_sdf(canvas, (x + w * 0.08, y + h * 0.68), (x + w * 0.94, y + h * 0.68), stroke, color_rgb)
    elif ch == '2':
        # Smooth arch top + diagonal + bottom bar
        pts = []
        cx = x + w * 0.50
        cy = y + h * 0.28
        rx = w * 0.42
        ry = h * 0.25
        for i in range(15):
            ang = math.radians(195 - i * (215 / 14.0))
            pts.append((cx + math.cos(ang) * rx, cy - math.sin(ang) * ry))
        pts.append((x + w * 0.10, y + h * 0.94))
        pts.append((x + w * 0.92, y + h * 0.94))
        for p0, p1 in zip(pts[:-1], pts[1:]):
            _draw_segment_sdf(canvas, p0, p1, stroke, color_rgb)
    elif ch == '.':
        _draw_circle_sdf(canvas, x + w * 0.5, y + h * 0.90, stroke * 1.15, color_rgb)
    elif ch == '°':
        _draw_circle_sdf(canvas, x + w * 0.5, y + h * 0.18, w * 0.36, color_rgb, ring_thickness=stroke * 1.55)


def make_phone_screen_png(angle_text: str = '4.2°') -> bytes:
    """Generate crisp 512x224 phone screen texture matching the prototype 1:1."""
    W, H = 512, 224
    img = np.full((H, W, 4), 255, dtype=np.uint8)

    # Subtle outer screen border (#E4EAF3)
    border_rgb = (228, 234, 243)
    img[:5, :, :3] = border_rgb
    img[-5:, :, :3] = border_rgb
    img[:, :5, :3] = border_rgb
    img[:, -5:, :3] = border_rgb

    # Horizontal dashed tilt line (#DCE5F7)
    dash_rgb = (220, 229, 247)
    for sx in range(88, 396, 18):
        _draw_segment_sdf(img, (sx, 112), (min(sx + 9, 396), 112), 1.6, dash_rgb)

    # Crisp SpineTest blue angle text (#315EFB)
    blue_rgb = (49, 94, 251)
    cursor_x = 166.0
    glyph_y = 84.0
    glyph_h = 54.0
    for ch in angle_text:
        if ch in ('.',):
            gw = 14.0
        elif ch == '°':
            gw = 22.0
        else:
            gw = 36.0
        _draw_glyph(img, ch, cursor_x, glyph_y, gw, glyph_h, 3.6, blue_rgb)
        cursor_x += gw + (6.0 if ch not in ('.', '°') else 4.0)

    # Dynamic Island + front-facing camera lens on RIGHT (+X) edge
    _draw_rounded_rect_sdf(img, 456, 66, 484, 158, 14, (16, 20, 30))
    _draw_circle_sdf(img, 470, 86, 7.5, (42, 75, 150))
    _draw_circle_sdf(img, 468, 84, 2.3, (136, 176, 255))

    return encode_rgba_png(img)


def compute_vertex_normals(verts: np.ndarray, tris: np.ndarray) -> np.ndarray:
    normals = np.zeros_like(verts)
    v0, v1, v2 = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    for k in range(3):
        np.add.at(normals, tris[:, k], fn)
    lens = np.linalg.norm(normals, axis=1, keepdims=True)
    lens[lens < 1e-8] = 1.0
    return normals / lens


# ---------------------------------------------------------------------------
# GLB Buffer / Mesh Builders
# ---------------------------------------------------------------------------
def add_accessor(d, binary: bytearray, data: bytes, ctype: int, typ: str, count: int, target=None, minmax=None):
    while len(binary) % 4:
        binary.append(0)
    off = len(binary)
    binary.extend(data)
    bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
    if target is not None:
        bv['target'] = target
    vi = len(d['bufferViews'])
    d['bufferViews'].append(bv)
    acc = {'bufferView': vi, 'componentType': ctype, 'count': count, 'type': typ}
    if minmax is not None:
        acc['min'] = minmax[0]
        acc['max'] = minmax[1]
    ai = len(d['accessors'])
    d['accessors'].append(acc)
    return ai


def add_png_texture(d, binary: bytearray, png_bytes: bytes, name: str) -> int:
    while len(binary) % 4:
        binary.append(0)
    off = len(binary)
    binary.extend(png_bytes)
    vi = len(d['bufferViews'])
    d['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(png_bytes)})
    images = d.setdefault('images', [])
    img_idx = len(images)
    images.append({'name': name, 'bufferView': vi, 'mimeType': 'image/png'})
    samplers = d.setdefault('samplers', [])
    if not samplers:
        samplers.append({'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071})
    textures = d.setdefault('textures', [])
    tex_idx = len(textures)
    textures.append({'sampler': 0, 'source': img_idx})
    return tex_idx


def add_material(d, name: str, color_rgba, rough: float, metallic: float = 0.0, alpha_mode=None,
                 base_tex=None, emissive_factor=None, emissive_tex=None, double_sided=False) -> int:
    pbr = {
        'baseColorFactor': color_rgba,
        'metallicFactor': metallic,
        'roughnessFactor': rough,
    }
    if base_tex is not None:
        pbr['baseColorTexture'] = {'index': base_tex}
    mat = {'name': name, 'pbrMetallicRoughness': pbr}
    if alpha_mode is not None:
        mat['alphaMode'] = alpha_mode
    if emissive_factor is not None:
        mat['emissiveFactor'] = emissive_factor
    if emissive_tex is not None:
        mat['emissiveTexture'] = {'index': emissive_tex}
    if double_sided:
        mat['doubleSided'] = True
    d['materials'].append(mat)
    return len(d['materials']) - 1


def add_mesh_node(d, binary: bytearray, mesh_name: str, node_name: str, verts: np.ndarray, norms: np.ndarray,
                  tris: np.ndarray, mat_idx: int, parent_idx: int, uvs=None, translation=None, skin_idx=None,
                  joints=None, weights=None):
    pa = add_accessor(
        d, binary, verts.astype('<f4').tobytes(), 5126, 'VEC3', len(verts), 34962,
        minmax=(verts.min(axis=0).tolist(), verts.max(axis=0).tolist()),
    )
    na = add_accessor(d, binary, norms.astype('<f4').tobytes(), 5126, 'VEC3', len(norms), 34962)
    attrs = {'POSITION': pa, 'NORMAL': na}
    if uvs is not None:
        attrs['TEXCOORD_0'] = add_accessor(d, binary, uvs.astype('<f4').tobytes(), 5126, 'VEC2', len(uvs), 34962)
    if joints is not None and weights is not None:
        attrs['JOINTS_0'] = add_accessor(d, binary, joints.astype('<u1').tobytes(), 5121, 'VEC4', len(joints), 34962)
        attrs['WEIGHTS_0'] = add_accessor(d, binary, weights.astype('<f4').tobytes(), 5126, 'VEC4', len(weights), 34962)
    ia = add_accessor(d, binary, tris.astype('<u2').tobytes(), 5123, 'SCALAR', tris.size, 34963)
    prim = {'attributes': attrs, 'indices': ia, 'material': mat_idx}
    mi = len(d['meshes'])
    d['meshes'].append({'name': mesh_name, 'primitives': [prim]})
    node = {'name': node_name, 'mesh': mi}
    if translation is not None:
        node['translation'] = translation
    if skin_idx is not None:
        node['skin'] = skin_idx
    ni = len(d['nodes'])
    d['nodes'].append(node)
    if parent_idx is not None:
        d['nodes'][parent_idx].setdefault('children', []).append(ni)
    return ni


def make_box_geom(cx, cy, cz, sx, sy, sz):
    x0, x1 = cx - sx / 2, cx + sx / 2
    y0, y1 = cy - sy / 2, cy + sy / 2
    z0, z1 = cz - sz / 2, cz + sz / 2
    faces = [
        ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], [0, 0, 1]),
        ([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], [0, 0, -1]),
        ([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], [1, 0, 0]),
        ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], [-1, 0, 0]),
        ([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], [0, 1, 0]),
        ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], [0, -1, 0]),
    ]
    pos, nor, ind = [], [], []
    for verts, n in faces:
        k = len(pos)
        for v in verts:
            pos.append(v)
            nor.append(n)
        ind.append((k, k + 1, k + 2))
        ind.append((k, k + 2, k + 3))
    return np.array(pos, dtype=float), np.array(nor, dtype=float), np.array(ind, dtype=int)


def make_rounded_slab_geom(w, h, thickness, radius, corner_segs=8):
    """Extruded rounded rectangle slab centered at origin with crisp front/back/side normals."""
    hw = w / 2.0
    hh = h / 2.0
    hz = thickness / 2.0
    corners = [
        (hw - radius, hh - radius, 0.0, math.pi * 0.5),
        (-hw + radius, hh - radius, math.pi * 0.5, math.pi),
        (-hw + radius, -hh + radius, math.pi, math.pi * 1.5),
        (hw - radius, -hh + radius, math.pi * 1.5, math.pi * 2.0),
    ]
    ring = []
    for cx, cy, a0, a1 in corners:
        for i in range(corner_segs):
            a = a0 + (a1 - a0) * (i / corner_segs)
            ring.append((cx + math.cos(a) * radius, cy + math.sin(a) * radius))
    n = len(ring)

    verts, norms, tris = [], [], []
    # Front cap (+Z)
    f_center = len(verts)
    verts.append((0.0, 0.0, hz))
    norms.append((0.0, 0.0, 1.0))
    f_start = len(verts)
    for x, y in ring:
        verts.append((x, y, hz))
        norms.append((0.0, 0.0, 1.0))
    for i in range(n):
        tris.append((f_center, f_start + i, f_start + (i + 1) % n))

    # Back cap (-Z)
    b_center = len(verts)
    verts.append((0.0, 0.0, -hz))
    norms.append((0.0, 0.0, -1.0))
    b_start = len(verts)
    for x, y in ring:
        verts.append((x, y, -hz))
        norms.append((0.0, 0.0, -1.0))
    for i in range(n):
        tris.append((b_center, b_start + (i + 1) % n, b_start + i))

    # Side strip
    for i in range(n):
        x0, y0 = ring[i]
        x1, y1 = ring[(i + 1) % n]
        ex, ey = x1 - x0, y1 - y0
        elen = max(1e-8, math.hypot(ex, ey))
        nx, ny = ey / elen, -ex / elen
        base = len(verts)
        verts.extend([(x0, y0, hz), (x0, y0, -hz), (x1, y1, -hz), (x1, y1, hz)])
        norms.extend([(nx, ny, 0.0)] * 4)
        tris.append((base, base + 1, base + 2))
        tris.append((base, base + 2, base + 3))

    return np.array(verts, dtype=float), np.array(norms, dtype=float), np.array(tris, dtype=int)


def make_rounded_plane_geom(w, h, z, radius, corner_segs=8):
    """Flat rounded screen mesh at z with UV mapping [0,1]x[0,1] (v=0 at top, v=1 at bottom)."""
    hw = w / 2.0
    hh = h / 2.0
    corners = [
        (hw - radius, hh - radius, 0.0, math.pi * 0.5),
        (-hw + radius, hh - radius, math.pi * 0.5, math.pi),
        (-hw + radius, -hh + radius, math.pi, math.pi * 1.5),
        (hw - radius, -hh + radius, math.pi * 1.5, math.pi * 2.0),
    ]
    ring = []
    for cx, cy, a0, a1 in corners:
        for i in range(corner_segs):
            a = a0 + (a1 - a0) * (i / corner_segs)
            ring.append((cx + math.cos(a) * radius, cy + math.sin(a) * radius))
    n = len(ring)

    verts = [(0.0, 0.0, z)]
    norms = [(0.0, 0.0, 1.0)]
    uvs = [(0.5, 0.5)]
    for x, y in ring:
        verts.append((x, y, z))
        norms.append((0.0, 0.0, 1.0))
        uvs.append(((x + hw) / w, (hh - y) / h))
    tris = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    return np.array(verts, dtype=float), np.array(norms, dtype=float), np.array(uvs, dtype=float), np.array(tris, dtype=int)


def make_tube_geom(points: np.ndarray, radius: float, radial_segs: int = 12):
    """Build a closed smooth 3D tube along a polyline."""
    m = len(points)
    verts, norms, tris = [], [], []
    tangents = np.zeros_like(points)
    tangents[0] = points[1] - points[0]
    tangents[-1] = points[-1] - points[-2]
    for i in range(1, m - 1):
        tangents[i] = points[i + 1] - points[i - 1]
    tangents /= np.maximum(np.linalg.norm(tangents, axis=1, keepdims=True), 1e-8)

    # Parallel-transport frame
    ref = np.array([0.0, 0.0, 1.0])
    if abs(np.dot(tangents[0], ref)) > 0.9:
        ref = np.array([0.0, 1.0, 0.0])
    b0 = np.cross(tangents[0], ref)
    b0 /= np.linalg.norm(b0)
    n0 = np.cross(b0, tangents[0])

    frames = [(n0, b0)]
    for i in range(1, m):
        prev_n, _ = frames[-1]
        t = tangents[i]
        n_vec = prev_n - np.dot(prev_n, t) * t
        n_len = np.linalg.norm(n_vec)
        if n_len < 1e-6:
            n_vec = np.cross(t, np.array([0.0, 0.0, 1.0]))
            n_len = np.linalg.norm(n_vec)
        n_vec /= n_len
        b_vec = np.cross(t, n_vec)
        frames.append((n_vec, b_vec))

    for i in range(m):
        p = points[i]
        nv, bv = frames[i]
        for j in range(radial_segs):
            ang = (j / radial_segs) * 2.0 * math.pi
            d = math.cos(ang) * nv + math.sin(ang) * bv
            verts.append(p + d * radius)
            norms.append(d)

    for i in range(m - 1):
        r0 = i * radial_segs
        r1 = (i + 1) * radial_segs
        for j in range(radial_segs):
            jn = (j + 1) % radial_segs
            tris.append((r0 + j, r1 + j, r1 + jn))
            tris.append((r0 + j, r1 + jn, r0 + jn))

    return np.array(verts, dtype=float), np.array(norms, dtype=float), np.array(tris, dtype=int)


def make_sphere_geom(cx, cy, cz, radius: float, rings: int = 12, segs: int = 18):
    verts, norms, tris = [], [], []
    for i in range(rings + 1):
        phi = math.pi * (i / rings)
        sp, cp = math.sin(phi), math.cos(phi)
        for j in range(segs):
            theta = 2.0 * math.pi * (j / segs)
            nx, ny, nz = sp * math.cos(theta), cp, sp * math.sin(theta)
            verts.append((cx + nx * radius, cy + ny * radius, cz + nz * radius))
            norms.append((nx, ny, nz))
    for i in range(rings):
        for j in range(segs):
            jn = (j + 1) % segs
            a = i * segs + j
            b = (i + 1) * segs + j
            c = (i + 1) * segs + jn
            d = i * segs + jn
            if i > 0:
                tris.append((a, b, d))
            if i < rings - 1:
                tris.append((d, b, c))
    return np.array(verts, dtype=float), np.array(norms, dtype=float), np.array(tris, dtype=int)


def make_cone_geom(tip_pos: np.ndarray, direction: np.ndarray, radius: float, height: float, segs: int = 16):
    """Cone centered at tip_pos, pointing along unit direction."""
    d = direction / np.linalg.norm(direction)
    ref = np.array([0.0, 0.0, 1.0]) if abs(d[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    u = np.cross(d, ref)
    u /= np.linalg.norm(u)
    v = np.cross(d, u)
    apex = tip_pos + d * (height * 0.5)
    base_c = tip_pos - d * (height * 0.5)

    verts, norms, tris = [], [], []
    # Side triangles
    ring_pts = [base_c + (math.cos(2 * math.pi * j / segs) * u + math.sin(2 * math.pi * j / segs) * v) * radius for j in range(segs)]
    for j in range(segs):
        p0 = ring_pts[j]
        p1 = ring_pts[(j + 1) % segs]
        fn = np.cross(p1 - p0, apex - p0)
        fn /= max(1e-8, np.linalg.norm(fn))
        k = len(verts)
        verts.extend([p0, p1, apex])
        norms.extend([fn, fn, fn])
        tris.append((k, k + 1, k + 2))
    # Base cap
    bc = len(verts)
    verts.append(base_c)
    norms.append(-d)
    bs = len(verts)
    for p in ring_pts:
        verts.append(p)
        norms.append(-d)
    for j in range(segs):
        tris.append((bc, bs + (j + 1) % segs, bs + j))

    return np.array(verts, dtype=float), np.array(norms, dtype=float), np.array(tris, dtype=int)


# ---------------------------------------------------------------------------
# Quaternion & Vector Helpers
# ---------------------------------------------------------------------------
def qnorm(q):
    n = math.sqrt(sum(x * x for x in q))
    return [x / n for x in q]


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]


def qinv(q):
    return [-q[0], -q[1], -q[2], q[3]]


def qaxis(axis, deg):
    l = math.sqrt(sum(c * c for c in axis))
    axis = [c / l for c in axis]
    t = math.radians(deg) / 2.0
    s = math.sin(t)
    return [axis[0] * s, axis[1] * s, axis[2] * s, math.cos(t)]


def qfrom_to(a, b):
    a = qnorm(a)
    b = qnorm(b)
    d = max(-1.0, min(1.0, sum(x * y for x, y in zip(a, b))))
    if d < -0.999999:
        return [1.0, 0.0, 0.0, 0.0]
    c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    return qnorm([*c, 1.0 + d])


def vadd(a, b):
    return [a[i] + b[i] for i in range(3)]


def vsub(a, b):
    return [a[i] - b[i] for i in range(3)]


def vscale(a, s):
    return [x * s for x in a]


def vlen(a):
    return math.sqrt(sum(x * x for x in a))


def qrot(q, v):
    return qmul(qmul(q, [v[0], v[1], v[2], 0.0]), qinv(q))[:3]


def node_matrix(node, rot_override=None):
    if 'matrix' in node and rot_override is None:
        return np.array(node['matrix'], dtype=float).reshape(4, 4).T
    q = rot_override if rot_override is not None else node.get('rotation', [0, 0, 0, 1])
    x, y, z, w = q
    r = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    m = np.eye(4)
    m[:3, :3] = r @ np.diag(node.get('scale', [1, 1, 1]))
    m[:3, 3] = node.get('translation', [0, 0, 0])
    return m


# ---------------------------------------------------------------------------
# Extract Real CC0 Quaternius Claw-Grip 3D Operator Hands
# ---------------------------------------------------------------------------
def extract_operator_hands(raw_source_path: Path):
    """Extract and pose real Quaternius claw-grip hands around the 0.284 x 0.124 x 0.016 phone."""
    doc, binary = read_glb(raw_source_path)
    names = {n.get('name'): i for i, n in enumerate(doc['nodes']) if n.get('name')}
    parents = [None] * len(doc['nodes'])
    for pi, n in enumerate(doc['nodes']):
        for ci in n.get('children', []):
            parents[ci] = pi

    rot_overrides = {}

    def world_mat(i, overrides):
        m = node_matrix(doc['nodes'][i], overrides.get(i))
        return m if parents[i] is None else world_mat(parents[i], overrides) @ m

    def rotate_joint_world(node_name, world_axis, deg):
        idx = names[node_name]
        p = parents[idx]
        p_world = world_mat(p, rot_overrides)[:3, :3] if p is not None else np.eye(3)
        local_axis = np.linalg.inv(p_world) @ np.array(world_axis, dtype=float)
        base = rot_overrides.get(idx, doc['nodes'][idx].get('rotation', [0, 0, 0, 1]))
        rot_overrides[idx] = qnorm(qmul(qaxis(local_axis.tolist(), deg), base))

    # 1. Index finger hooks snugly around top-left corner
    rotate_joint_world('index_01_l', [0, 1, 0], -16)
    rotate_joint_world('index_01_l', [0, 0, -1], 18)
    rotate_joint_world('index_02_l', [0, 1, 0], -28)
    rotate_joint_world('index_02_l', [0, 0, -1], 24)
    rotate_joint_world('index_03_l', [0, 1, 0], -24)
    rotate_joint_world('index_03_l', [0, 0, -1], 18)

    # 2. Middle, ring, pinky curled cleanly behind the phone
    for finger, angles in [
        ('middle', (58, 66, 36)),
        ('ring', (62, 68, 36)),
        ('pinky', (64, 68, 34)),
    ]:
        for seg, deg in enumerate(angles, start=1):
            rotate_joint_world(f'{finger}_0{seg}_l', [0, 0, -1], deg)

    # 3. Thumb extends horizontally inline under bottom edge
    rotate_joint_world('thumb_01_l', [0, 1, 0], -40)
    rotate_joint_world('thumb_01_l', [1, 0, 0], -12)
    rotate_joint_world('thumb_02_l', [0, 1, 0], -14)
    rotate_joint_world('thumb_03_l', [0, 0, -1], 6)

    skin = doc['skins'][0]
    ibm = read_acc(doc, binary, skin['inverseBindMatrices']).reshape((-1, 4, 4)).transpose(0, 2, 1)
    skin_mats = [world_mat(j, rot_overrides) @ ibm[k] for k, j in enumerate(skin['joints'])]

    prim = doc['meshes'][2]['primitives'][0]
    pos = read_acc(doc, binary, prim['attributes']['POSITION'])
    jids = read_acc(doc, binary, prim['attributes']['JOINTS_0']).astype(int)
    wts = read_acc(doc, binary, prim['attributes']['WEIGHTS_0'])
    tris = read_acc(doc, binary, prim['indices']).astype(int).reshape(-1, 3)

    skinned = np.zeros_like(pos)
    for inf in range(4):
        for j in np.unique(jids[:, inf]):
            idx = np.where(jids[:, inf] == j)[0]
            pts = np.c_[pos[idx], np.ones(len(idx))] @ skin_mats[j].T
            skinned[idx] += pts[:, :3] * wts[idx, inf : inf + 1]

    joint_names = [doc['nodes'][j].get('name') for j in skin['joints']]
    l_hand_j = {
        i for i, n in enumerate(joint_names)
        if n and n.endswith('_l') and any(k in n for k in ['hand', 'thumb', 'index', 'middle', 'ring', 'pinky'])
    }
    l_w = np.zeros(len(pos))
    for k in range(4):
        for j in l_hand_j:
            l_w += np.where(jids[:, k] == j, wts[:, k], 0.0)

    hand_origin = world_mat(names['hand_l'], rot_overrides)[:3, 3]
    keep_mask = (l_w > 0.08) & (skinned[:, 0] >= hand_origin[0] - 0.055)
    tri_mask = keep_mask[tris[:, 0]] & keep_mask[tris[:, 1]] & keep_mask[tris[:, 2]]
    kept_tris = tris[tri_mask]
    used_verts, inverse = np.unique(kept_tris.ravel(), return_inverse=True)
    l_verts = skinned[used_verts].copy()
    l_tris = inverse.reshape(-1, 3)

    thumb_tip = world_mat(names['thumb_04_leaf_l'], rot_overrides)[:3, 3] - hand_origin
    index_tip = world_mat(names['index_04_leaf_l'], rot_overrides)[:3, 3] - hand_origin
    v = l_verts - hand_origin

    ex = np.array([0.24, 0.96, -0.14], dtype=float)
    ex /= np.linalg.norm(ex)
    ey_raw = np.array([-0.18, 0.12, 0.97], dtype=float)
    ey = ey_raw - np.dot(ey_raw, ex) * ex
    ey /= np.linalg.norm(ey)
    ez = np.cross(ex, ey)
    R = np.column_stack([ex, ey, ez])

    t_tip_u = R @ thumb_tip
    i_tip_u = R @ index_tip
    span_y = i_tip_u[1] - t_tip_u[1]
    hand_scale = max(0.92, min(1.38, 0.146 / max(0.08, span_y)))

    v_rot = (v @ R.T) * hand_scale
    t_tip_rot = t_tip_u * hand_scale

    # Left thumb tip inline directly under bottom edge with centered ~8cm spine gap
    target_tip = np.array([-0.040, -0.075, -0.002])
    l_final = v_rot + (target_tip - t_tip_rot)

    # Project any touching inner webbing vertices cleanly onto the outer phone boundary (0 clipping)
    clip_mask = (
        (l_final[:, 0] > -0.1425) & (l_final[:, 0] < 0.1425) &
        (l_final[:, 1] > -0.0625) & (l_final[:, 1] < 0.0625) &
        (l_final[:, 2] > -0.009) & (l_final[:, 2] < 0.0095)
    )
    for idx in np.where(clip_mask)[0]:
        px, py, pz = l_final[idx]
        d_left = abs(px - (-0.1435))
        d_bot = abs(py - (-0.0635))
        d_top = abs(py - 0.0635)
        d_back = abs(pz - (-0.0105))
        m = min(d_left, d_bot, d_top, d_back)
        if m == d_bot:
            l_final[idx, 1] = -0.0635
        elif m == d_top:
            l_final[idx, 1] = 0.0635
        elif m == d_left:
            l_final[idx, 0] = -0.1435
        else:
            l_final[idx, 2] = -0.0105

    still_clipping = int((
        (l_final[:, 0] > -0.1415) & (l_final[:, 0] < 0.1415) &
        (l_final[:, 1] > -0.0615) & (l_final[:, 1] < 0.0615) &
        (l_final[:, 2] > -0.0085) & (l_final[:, 2] < 0.009)
    ).sum())
    assert still_clipping == 0, f'operator hand has {still_clipping} clipping vertices'

    r_final = l_final.copy()
    r_final[:, 0] *= -1.0
    r_tris = l_tris[:, [0, 2, 1]].copy()

    l_norms = compute_vertex_normals(l_final, l_tris)
    r_norms = compute_vertex_normals(r_final, r_tris)
    return (l_final, l_norms, l_tris), (r_final, r_norms, r_tris)


# ---------------------------------------------------------------------------
# Detailed 3D Phone + Back Dorsal Patches + Crest Guide Builders
# ---------------------------------------------------------------------------
def append_detailed_phone(d, binary: bytearray, parent_idx: int, angle_text: str, hands_data=None):
    """Append the 1:1 rounded 3D phone (white screen, Dynamic Island on right, orange USB-C port on left)."""
    W, H, T, R = 0.284, 0.124, 0.016, 0.018
    hw, hh = W / 2.0, H / 2.0

    case_mat = add_material(d, 'Phone graphite case', hex_to_linear_rgba(0x262C38), 0.36, metallic=0.45)
    screen_tex = add_png_texture(d, binary, make_phone_screen_png(angle_text), f'phone-screen-{angle_text}')
    screen_mat = add_material(
        d, 'Phone white screen', [1.0, 1.0, 1.0, 1.0], 0.85, metallic=0.0,
        base_tex=screen_tex, emissive_factor=[0.42, 0.42, 0.42], emissive_tex=screen_tex,
    )
    bump_mat = add_material(d, 'Phone rear camera', hex_to_linear_rgba(0x1B202A), 0.25, metallic=0.50)
    port_slot_mat = add_material(d, 'Charging port slot', hex_to_linear_rgba(0x090C12), 0.60)
    port_ring_mat = add_material(
        d, 'Charging port orange ring', hex_to_linear_rgba(0xEB7A24), 0.40,
        emissive_factor=[c * 0.35 for c in hex_to_linear_rgba(0xEB7A24)[:3]],
    )

    v_body, n_body, t_body = make_rounded_slab_geom(W, H, T, R, corner_segs=8)
    add_mesh_node(d, binary, 'Phone case', 'phone-case', v_body, n_body, t_body, case_mat, parent_idx)

    # White screen sits at +Z face (z = +0.0086, matching calibrated 0.0088 screen plane)
    v_scr, n_scr, uv_scr, t_scr = make_rounded_plane_geom(W - 0.016, H - 0.014, T / 2.0 + 0.0006, 0.012, corner_segs=8)
    add_mesh_node(d, binary, 'Phone screen', 'phone-screen', v_scr, n_scr, t_scr, screen_mat, parent_idx, uvs=uv_scr)

    # Rear camera bump on back (-Z)
    v_cam, n_cam, t_cam = make_box_geom(hw - 0.036, hh - 0.036, -T / 2.0 - 0.002, 0.050, 0.050, 0.004)
    add_mesh_node(d, binary, 'Phone rear camera', 'phone-rear-camera', v_cam, n_cam, t_cam, bump_mat, parent_idx)

    # USB-C Charging port on LEFT (-X) edge with orange highlight collar
    v_ring, n_ring, t_ring = make_box_geom(-hw - 0.0005, 0.0, 0.0, 0.005, 0.046, 0.014)
    add_mesh_node(d, binary, 'Charging port ring', 'charger-port-ring', v_ring, n_ring, t_ring, port_ring_mat, parent_idx)

    v_slot, n_slot, t_slot = make_box_geom(-hw - 0.0014, 0.0, 0.0, 0.004, 0.032, 0.008)
    add_mesh_node(d, binary, 'Charging port', 'charger-port', v_slot, n_slot, t_slot, port_slot_mat, parent_idx)

    if hands_data is not None:
        hands_root = len(d['nodes'])
        d['nodes'].append({'name': 'operator-hands', 'children': []})
        d['nodes'][parent_idx].setdefault('children', []).append(hands_root)
        hand_mat = add_material(d, 'Operator hands', hex_to_linear_rgba(0xEAD0BE), 0.72, metallic=0.0)
        (lv, ln, lt), (rv, rn, rt) = hands_data
        add_mesh_node(d, binary, 'Operator hand left', 'operator-hand-left', lv, ln, lt, hand_mat, hands_root)
        add_mesh_node(d, binary, 'Operator hand right', 'operator-hand-right', rv, rn, rt, hand_mat, hands_root)


def append_crest_guide(d, binary: bytearray, anchor_idx: int):
    """Append subtle 3D highest-spot sighting arc + peak sphere under operator-phone."""
    crest_root = len(d['nodes'])
    d['nodes'].append({'name': 'crest-guide', 'translation': [0.0, -0.056, 0.0], 'children': []})
    d['nodes'][anchor_idx].setdefault('children', []).append(crest_root)

    blue_lin = hex_to_linear_rgba(0x315EFB)
    arc_mat = add_material(
        d, 'Crest guide arc', blue_lin, 0.70,
        emissive_factor=[c * 0.50 for c in blue_lin[:3]],
    )
    peak_mat = add_material(
        d, 'Crest guide peak', blue_lin, 0.60,
        emissive_factor=[c * 0.50 for c in blue_lin[:3]],
    )

    pts = np.array([
        [(-1.0 + 2.0 * i / 24.0) * 0.16, -0.024 * ((-1.0 + 2.0 * i / 24.0) ** 2) + 0.012, 0.0]
        for i in range(25)
    ], dtype=float)
    va, na, ta = make_tube_geom(pts, 0.0045, radial_segs=10)
    add_mesh_node(d, binary, 'Crest guide arc', 'crest-arc', va, na, ta, arc_mat, crest_root)

    vp, np_, tp = make_sphere_geom(0.0, 0.014, 0.0, 0.011, rings=12, segs=18)
    add_mesh_node(d, binary, 'Crest guide peak', 'crest-peak', vp, np_, tp, peak_mat, crest_root)


def append_dorsal_region_overlays(d, binary: bytearray, default_alpha: float = 0.0):
    """Create skinned dorsal surface patches for Thoracic (T1-T12) and Lumbar (L1-L5) with spine midline."""
    body_prim = d['meshes'][2]['primitives'][0]
    pos = read_acc(d, binary, body_prim['attributes']['POSITION'])
    norm = read_acc(d, binary, body_prim['attributes']['NORMAL'])
    jids = read_acc(d, binary, body_prim['attributes']['JOINTS_0']).astype(int)
    wts = read_acc(d, binary, body_prim['attributes']['WEIGHTS_0'])
    tris = read_acc(d, binary, body_prim['indices']).astype(int).reshape(-1, 3)

    arm_idx = next(i for i, n in enumerate(d['nodes']) if n.get('name') == 'Armature')

    configs = [
        ('thoracic', 1.10, 1.54, 0.44),
        ('lumbar', 0.92, 1.20, 0.28),
    ]
    for region, y_min, y_max, y_span in configs:
        # Keep strictly dorsal back triangles within the region bounding window
        v_ok = (pos[:, 2] < -0.018) & (np.abs(pos[:, 0]) < 0.20) & (pos[:, 1] >= y_min) & (pos[:, 1] <= y_max)
        tri_mask = v_ok[tris[:, 0]] & v_ok[tris[:, 1]] & v_ok[tris[:, 2]]
        kept = tris[tri_mask]
        used, inv = np.unique(kept.ravel(), return_inverse=True)
        local_tris = inv.reshape(-1, 3)

        # Offset slightly outward (+3.8 mm) along vertex normal so overlay never z-fights the body mesh
        p_sub = pos[used] + norm[used] * 0.0038
        n_sub = norm[used]
        j_sub = jids[used]
        w_sub = wts[used]

        u_coord = np.clip((pos[used, 0] + 0.20) / 0.40, 0.0, 1.0)
        v_coord = np.clip((y_max - pos[used, 1]) / y_span, 0.0, 1.0)
        uv_sub = np.column_stack([u_coord, v_coord])

        tex_idx = add_png_texture(d, binary, make_back_zone_png(region), f'{region}-zone-tex')
        mat_idx = add_material(
            d, f'{region} zone', [1.0, 1.0, 1.0, default_alpha], 0.78, metallic=0.0,
            alpha_mode='BLEND', base_tex=tex_idx,
        )
        add_mesh_node(
            d, binary, f'{region.title()} zone', region, p_sub, n_sub, local_tris,
            mat_idx, arm_idx, uvs=uv_sub, skin_idx=0, joints=j_sub, weights=w_sub,
        )


def build_standalone_phone_glb(output_path: Path):
    """Build standalone phone-instruction.glb (Slide 4 Flip Phone + Slide 5 Calibrate)."""
    d = {
        'asset': {'version': '2.0', 'copyright': 'SpineTest — Procedural 3D Phone'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [
            {'name': 'phone-scene-root', 'children': [1, 2, 3]},
            {'name': 'standalone-phone', 'children': []},
            {'name': 'studio-table-root', 'children': []},
            {'name': 'flip-arrow', 'children': []},
        ],
        'materials': [],
        'meshes': [],
        'accessors': [],
        'bufferViews': [],
        'buffers': [{'byteLength': 0}],
    }
    binary = bytearray()

    append_detailed_phone(d, binary, parent_idx=1, angle_text='0.0°', hands_data=None)

    # Flat studio table for Slide 5 Calibrate
    table_mat = add_material(d, 'Studio table', hex_to_linear_rgba(0xEBE8E1), 0.85)
    vt, nt, tt = make_box_geom(0.0, -0.076, 0.0, 1.1, 0.025, 0.65)
    add_mesh_node(d, binary, 'Studio table', 'studio-table', vt, nt, tt, table_mat, parent_idx=2)

    # Crisp 3D Clockwise Rotation Arrow (Tube arc + Cone head in SpineTest Blue!)
    blue_lin = hex_to_linear_rgba(0x315EFB)
    arrow_mat = add_material(
        d, 'Clockwise arrow', blue_lin, 0.70,
        emissive_factor=[c * 0.50 for c in blue_lin[:3]],
    )
    radius = 0.195
    start_ang = math.radians(115.0)
    end_ang = math.radians(14.0)
    arc_pts = np.array([
        [math.cos(start_ang + (end_ang - start_ang) * (i / 28.0)) * radius,
         math.sin(start_ang + (end_ang - start_ang) * (i / 28.0)) * radius,
         0.012]
        for i in range(29)
    ], dtype=float)
    va, na, ta = make_tube_geom(arc_pts, 0.0065, radial_segs=12)
    add_mesh_node(d, binary, 'Flip arrow arc', 'flip-arrow-arc', va, na, ta, arrow_mat, parent_idx=3)

    tip_pos = arc_pts[-1]
    tangent = arc_pts[-1] - arc_pts[-2]
    vc, nc, tc = make_cone_geom(tip_pos, tangent, radius=0.018, height=0.040, segs=16)
    add_mesh_node(d, binary, 'Flip arrow head', 'flip-arrow-head', vc, nc, tc, arrow_mat, parent_idx=3)

    pack_glb(d, binary, output_path)
    print(f'{output_path.name} {output_path.stat().st_size} nodes {len(d["nodes"])}')


def build_overview_pair_glb(standing_doc, standing_bin: bytes, output_path: Path):
    """Build single-scene dual upright 3D back pair (Middle Back | Lower Back) for Slide 1."""
    parents = hierarchy(standing_doc)
    worlds = [None] * len(standing_doc['nodes'])

    def world(i):
        if worlds[i] is None:
            worlds[i] = (
                node_matrix(standing_doc['nodes'][i])
                if parents[i] is None
                else world(parents[i]) @ node_matrix(standing_doc['nodes'][i])
            )
        return worlds[i]

    for i in range(len(worlds)):
        world(i)

    skin = standing_doc['skins'][0]
    ibm = read_acc(standing_doc, standing_bin, skin['inverseBindMatrices']).reshape((-1, 4, 4)).transpose(0, 2, 1)
    skin_mats = [world(joint) @ ibm[k] for k, joint in enumerate(skin['joints'])]

    body_prim = standing_doc['meshes'][2]['primitives'][0]
    pos = read_acc(standing_doc, standing_bin, body_prim['attributes']['POSITION'])
    jids = read_acc(standing_doc, standing_bin, body_prim['attributes']['JOINTS_0']).astype(int)
    wts = read_acc(standing_doc, standing_bin, body_prim['attributes']['WEIGHTS_0'])
    tris = read_acc(standing_doc, standing_bin, body_prim['indices']).astype(int).reshape(-1, 3)

    skinned = np.zeros((len(pos), 3))
    for inf in range(4):
        for joint in np.unique(jids[:, inf]):
            idxs = np.where(jids[:, inf] == joint)[0]
            pts = np.c_[pos[idxs], np.ones(len(idxs))] @ skin_mats[joint].T
            skinned[idxs] += pts[:, :3] * wts[idxs, inf : inf + 1]
    norms = compute_vertex_normals(skinned, tris)

    out_doc = {
        'asset': {'version': '2.0', 'copyright': 'Quaternius — CC0 1.0 Universal'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [
            {'name': 'overview-pair-root', 'children': []},
        ],
        'materials': [],
        'meshes': [],
        'accessors': [],
        'bufferViews': [],
        'buffers': [{'byteLength': 0}],
    }
    out_bin = bytearray()

    # Keep upper/mid/lower torso + arms + hips (y >= 0.55) for fast loading & crisp framing
    keep_v = skinned[:, 1] >= 0.55
    keep_t = keep_v[tris[:, 0]] & keep_v[tris[:, 1]] & keep_v[tris[:, 2]]
    kept_body_tris = tris[keep_t]
    body_used, body_inv = np.unique(kept_body_tris.ravel(), return_inverse=True)
    body_verts = skinned[body_used]
    body_norms = norms[body_used]
    body_tris = body_inv.reshape(-1, 3)

    body_mat = add_material(out_doc, 'Soft neutral gray', [0.72, 0.735, 0.75, 1.0], 0.72, metallic=0.0)
    for x_off, side in ((-0.54, 'left'), (0.54, 'right')):
        shifted = body_verts + np.array([x_off, 0.0, 0.0])
        add_mesh_node(
            out_doc, out_bin, f'Overview body {side}', f'overview-{side}',
            shifted, body_norms, body_tris, body_mat, parent_idx=0,
        )

    # Dorsal highlight patches: thoracic (blue) on left, lumbar (teal) on right
    for x_off, region, y_min, y_max, y_span in (
        (-0.54, 'thoracic', 1.10, 1.54, 0.44),
        (0.54, 'lumbar', 0.92, 1.20, 0.28),
    ):
        v_ok = (pos[:, 2] < -0.018) & (np.abs(pos[:, 0]) < 0.20) & (pos[:, 1] >= y_min) & (pos[:, 1] <= y_max)
        tri_mask = v_ok[tris[:, 0]] & v_ok[tris[:, 1]] & v_ok[tris[:, 2]]
        kept = tris[tri_mask]
        used, inv = np.unique(kept.ravel(), return_inverse=True)
        local_tris = inv.reshape(-1, 3)

        p_sub = skinned[used] + norms[used] * 0.0042 + np.array([x_off, 0.0, 0.0])
        n_sub = norms[used]
        u_coord = np.clip((pos[used, 0] + 0.20) / 0.40, 0.0, 1.0)
        v_coord = np.clip((y_max - pos[used, 1]) / y_span, 0.0, 1.0)
        uv_sub = np.column_stack([u_coord, v_coord])

        tex_idx = add_png_texture(out_doc, out_bin, make_back_zone_png(region), f'overview-{region}-tex')
        mat_idx = add_material(
            out_doc, f'overview {region} zone', [1.0, 1.0, 1.0, 1.0], 0.78, metallic=0.0,
            alpha_mode='BLEND', base_tex=tex_idx,
        )
        add_mesh_node(
            out_doc, out_bin, f'Overview {region}', f'overview-{region}',
            p_sub, n_sub, local_tris, mat_idx, parent_idx=0, uvs=uv_sub,
        )

    pack_glb(out_doc, out_bin, output_path)
    print(f'{output_path.name} {output_path.stat().st_size} nodes {len(out_doc["nodes"])}')


# ---------------------------------------------------------------------------
# Main Character Pose & Forward Bend Builder
# ---------------------------------------------------------------------------
SRC = args.source
source_doc, source_bin = read_glb(SRC)
hands_geometry = extract_operator_hands(args.hands_source)

# Source skinned mesh bounds in the rest pose: Y=-0.009510..1.810077m.
SOURCE_MIN_Y = -0.00950967
SOURCE_MAX_Y = 1.81007671
SCALE = 2.05 / (SOURCE_MAX_Y - SOURCE_MIN_Y)
GROUND = -SOURCE_MIN_Y * SCALE


def node_index(d, name):
    return next(i for i, n in enumerate(d['nodes']) if n.get('name') == name)


def mesh_doc():
    d = copy.deepcopy(source_doc)
    for m in d['materials']:
        p = m.setdefault('pbrMetallicRoughness', {})
        p['baseColorFactor'] = [0.72, 0.735, 0.75, 1.0]
        p['metallicFactor'] = 0.0
        p['roughnessFactor'] = 0.72
        m['name'] = 'Soft neutral gray'
    d['asset']['copyright'] = 'Quaternius — CC0 1.0 Universal'
    arm = node_index(d, 'Armature')
    wrapper = len(d['nodes'])
    d['nodes'].append({
        'name': 'normalized-character-root',
        'translation': [0, GROUND, 0],
        'scale': [SCALE, SCALE, SCALE],
        'rotation': [0, 1, 0, 0],
        'children': [arm],
    })
    d['scenes'][0]['nodes'] = [wrapper]
    return d


def add_helpers(d, with_phone):
    ns = d['nodes']
    ix = {n.get('name'): i for i, n in enumerate(ns)}
    hips = len(ns)
    ns.append({
        'name': 'hips',
        'translation': [0, 0, 0],
        'extras': {'semantic': 'hips', 'sourceJoint': 'pelvis', 'coordinateFrame': 'pelvis-local'},
    })
    ns[ix['pelvis']].setdefault('children', []).append(hips)
    phone = None
    if with_phone:
        phone = len(ns)
        ns.append({
            'name': 'operator-phone',
            'translation': [0, 0.0736, -0.14995],
            'rotation': [0, 1, 0, 0],
            'children': [],
            'extras': {
                'semantic': 'phone anchor',
                'dimensions': [0.32, 0.14, 0.018],
                'rendered': True,
                'parent': 'spine_03',
            },
        })
        ns[ix['spine_03']].setdefault('children', []).append(phone)
    return phone


def hierarchy(d):
    parents = [None] * len(d['nodes'])
    for pi, n in enumerate(d['nodes']):
        for ci in n.get('children', []):
            parents[ci] = pi
    return parents


def world_fk(d, rotations):
    ns = d['nodes']
    parents = hierarchy(d)
    cache = {}
    scales = {}

    def get(i):
        if i in cache:
            return cache[i]
        n = ns[i]
        p = parents[i]
        localq = qnorm(rotations.get(i, n.get('rotation', [0, 0, 0, 1])))
        localp = n.get('translation', [0, 0, 0])
        localscale = n.get('scale', [1, 1, 1])
        if p is None:
            pos = localp
            q = localq
            scales[i] = localscale
        else:
            pp, pq = get(p)
            pos = vadd(pp, qrot(pq, [localp[j] * scales[p][j] for j in range(3)]))
            q = qnorm(qmul(pq, localq))
            scales[i] = [scales[p][j] * localscale[j] for j in range(3)]
        cache[i] = (pos, q)
        return cache[i]

    return get


def phone_anchor_placements(d, rotations):
    fk = world_fk(d, rotations)
    parents = hierarchy(d)
    names = {n.get('name'): i for i, n in enumerate(d['nodes']) if n.get('name')}
    parent_scale = {}
    for i in range(len(d['nodes'])):
        chain = []
        node = i
        while node is not None:
            chain.append(node)
            node = parents[node]
        scale = [1.0, 1.0, 1.0]
        for node in reversed(chain):
            local = d['nodes'][node].get('scale', [1, 1, 1])
            scale = [scale[k] * local[k] for k in range(3)]
        parent_scale[i] = scale
    spine = names['spine_03']
    spine_pos, spine_q = fk(spine)
    spine_scale = parent_scale[spine]
    inverse_spine = qinv(spine_q)
    source = {
        'thoracic': ('spine_03', [0, 0.07360, -0.14995]),
        'lumbar': ('spine_01', [0, 0.00834, -0.05750]),
    }
    result = {}
    for region, (parent_name, point) in source.items():
        parent = names[parent_name]
        parent_pos, parent_q = fk(parent)
        world_point = vadd(parent_pos, qrot(parent_q, [point[k] * parent_scale[parent][k] for k in range(3)]))
        local_point = qrot(inverse_spine, vsub(world_point, spine_pos))
        local_point = [local_point[k] / spine_scale[k] for k in range(3)]
        rotation = [0.0, 1.0, 0.0, 0.0]
        if region == 'lumbar':
            rotation = qnorm(qmul(qmul(inverse_spine, parent_q), rotation))
        result[region] = {'position': local_point, 'rotation': rotation}
    return result


def calibrate_phone_clearance(d, binary, placements, target=0.007):
    parents = hierarchy(d)
    worlds = [None] * len(d['nodes'])

    def world(i):
        if worlds[i] is None:
            worlds[i] = node_matrix(d['nodes'][i]) if parents[i] is None else world(parents[i]) @ node_matrix(d['nodes'][i])
        return worlds[i]

    for i in range(len(worlds)):
        world(i)
    skin = d['skins'][0]
    ibm = read_acc(d, binary, skin['inverseBindMatrices']).reshape((-1, 4, 4)).transpose(0, 2, 1)
    skin_matrices = [world(joint) @ ibm[k] for k, joint in enumerate(skin['joints'])]
    body_primitive = d['meshes'][2]['primitives'][0]
    positions = read_acc(d, binary, body_primitive['attributes']['POSITION'])
    joint_ids = read_acc(d, binary, body_primitive['attributes']['JOINTS_0']).astype(int)
    weights = read_acc(d, binary, body_primitive['attributes']['WEIGHTS_0'])
    triangles = read_acc(d, binary, body_primitive['indices']).astype(int).reshape(-1, 3)
    skinned = np.zeros((len(positions), 3))
    for influence in range(4):
        for joint in np.unique(joint_ids[:, influence]):
            indices = np.where(joint_ids[:, influence] == joint)[0]
            points = np.c_[positions[indices], np.ones(len(indices))] @ skin_matrices[joint].T
            skinned[indices] += points[:, :3] * weights[indices, influence : influence + 1]
    triangle_points = skinned[triangles]
    spine_index = next(i for i, n in enumerate(d['nodes']) if n.get('name') == 'spine_03')
    spine_world = world(spine_index)
    spine_rotation = spine_world[:3, :3] / np.linalg.norm(spine_world[:3, :3], axis=0)
    spine_scale = np.linalg.norm(spine_world[:3, :3], axis=0)

    def first_hit(origin, direction):
        a, b, c = triangle_points[:, 0], triangle_points[:, 1], triangle_points[:, 2]
        edge1 = b - a
        edge2 = c - a
        h = np.cross(np.broadcast_to(direction, edge2.shape), edge2)
        determinant = (edge1 * h).sum(axis=1)
        valid = np.abs(determinant) > 1e-10
        inv = np.zeros_like(determinant)
        inv[valid] = 1.0 / determinant[valid]
        s = origin - a
        u = inv * (s * h).sum(axis=1)
        q = np.cross(s, edge1)
        v = inv * (np.broadcast_to(direction, edge1.shape) * q).sum(axis=1)
        distance = inv * (edge2 * q).sum(axis=1)
        hits = valid & (u >= 0) & (v >= 0) & (u + v <= 1) & (distance > 0)
        assert hits.any(), 'phone screen normal does not intersect the final skinned body'
        return float(distance[hits].min())

    for placement in placements.values():
        local_rotation = placement['rotation']
        x, y, z, w = local_rotation
        rot = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ])
        phone_world = spine_world[:3, :3] @ rot
        screen_normal = phone_world[:, 2] / np.linalg.norm(phone_world[:, 2])
        origin = (spine_world @ np.r_[np.array(placement['position']), 1])[:3] + phone_world[:, 2] * 0.0088
        inward = -screen_normal
        distance = first_hit(origin + screen_normal * 0.5, inward)
        correction = distance - target - 0.5
        local_correction = (spine_rotation.T @ (inward * correction)) / spine_scale
        placement['position'] = [placement['position'][k] + local_correction[k] for k in range(3)]
        placement['clearanceMeters'] = first_hit(origin + inward * correction, inward)
        assert abs(placement['clearanceMeters'] - target) < 1e-5, 'screen-to-back clearance calibration failed'


def pose(d, bend_deg, arm_mode='bend', settle=0):
    ns = d['nodes']
    names = {n.get('name'): i for i, n in enumerate(ns) if n.get('name')}
    rotations = {}
    parents = hierarchy(d)
    base_fk = world_fk(d, {})
    if bend_deg:
        cumulative = {
            'pelvis': bend_deg * (55 / 75),
            'spine_01': bend_deg * (66 / 75),
            'spine_02': bend_deg * (73 / 75),
            'spine_03': bend_deg,
        }
    else:
        cumulative = {}
    for nm, deg in cumulative.items():
        i = names[nm]
        p = parents[i]
        fk = world_fk(d, rotations)
        parentq = fk(p)[1] if p is not None else [0, 0, 0, 1]
        baseworld = base_fk(i)[1]
        children = ns[i].get('children', [])
        next_bone = {
            'pelvis': 'spine_01',
            'spine_01': 'spine_02',
            'spine_02': 'spine_03',
            'upperarm_l': 'lowerarm_l',
            'upperarm_r': 'lowerarm_r',
        }
        bone_child = names.get(next_bone.get(nm, ''))
        if bone_child not in children:
            bone_child = None
        bone_axis = [0, 1, 0] if bone_child is None else qnorm(ns[bone_child].get('translation', [0, 1, 0]))
        target_axis = qrot(qaxis([1, 0, 0], -deg), qrot(baseworld, bone_axis))
        align = qfrom_to(qrot(baseworld, bone_axis), target_axis)
        desired = qnorm(qmul(align, baseworld))
        rotations[i] = qnorm(qmul(qinv(parentq), desired))
    fk = world_fk(d, rotations)
    if bend_deg:
        for nm in ('thigh_l', 'thigh_r'):
            if nm in names:
                i = names[nm]
                p = parents[i]
                parentq = fk(p)[1] if p is not None else [0, 0, 0, 1]
                rotations[i] = qnorm(qmul(qinv(parentq), base_fk(i)[1]))
        fk = world_fk(d, rotations)

    shoulder_l = fk(names['upperarm_l'])[0]
    shoulder_r = fk(names['upperarm_r'])[0]
    shoulder_mid = vscale(vadd(shoulder_l, shoulder_r), 0.5)
    for side, sign in [('l', 1), ('r', -1)]:
        upper = names['upperarm_' + side]
        lower = names['lowerarm_' + side]
        hand = names['hand_' + side]
        shoulder, _ = fk(upper)
        ltrans = ns[lower].get('translation', [0, 0, 0])
        htrans = ns[hand].get('translation', [0, 0, 0])
        L1 = vlen(ltrans) * SCALE
        L2 = vlen(htrans) * SCALE
        reach = L1 + L2 - (0.008 if arm_mode == 'standing' else 0.025)
        if arm_mode == 'standing':
            outward = 0.085 * (1 - settle) + 0.045 * settle
            arm_sign = -sign
            desired = vadd(shoulder, [arm_sign * outward, -reach * math.sqrt(max(0, 1 - (outward / reach) ** 2)), 0])
        else:
            desired = [-sign * (0.015 / SCALE), shoulder_mid[1] - (0.46 / SCALE), shoulder_mid[2] + (0.015 / SCALE)]
            dv = vsub(desired, shoulder)
            dist = vlen(dv)
            if dist > reach:
                desired = vadd(shoulder, vscale(dv, reach / dist))
        dv = vsub(desired, shoulder)
        dist = vlen(dv)
        if dist > L1 + L2:
            desired = vadd(shoulder, vscale(dv, (L1 + L2 - 0.001) / dist))
            dv = vsub(desired, shoulder)
            dist = vlen(dv)
        axis = [-sign, 0, 0]
        along = vscale(dv, 1 / max(dist, 1e-8))
        proj = vscale(along, sum(axis[j] * along[j] for j in range(3)))
        perp = vsub(axis, proj)
        if vlen(perp) < 1e-5:
            perp = [0, 0, 1]
        perp = vscale(perp, 1 / max(vlen(perp), 1e-8))
        alonglen = max(0, min(L1, (dist * dist + L1 * L1 - L2 * L2) / (2 * max(dist, 1e-8))))
        h = math.sqrt(max(0, L1 * L1 - alonglen * alonglen))
        elbow = vadd(vadd(shoulder, vscale(along, alonglen)), vscale(perp, h))

        upper_axis = qnorm(ltrans)
        upper_base = base_fk(upper)[1]
        q_upper_world = qnorm(qmul(qfrom_to(qrot(upper_base, upper_axis), vsub(elbow, shoulder)), upper_base))
        parent = parents[upper]
        parentq = fk(parent)[1] if parent is not None else [0, 0, 0, 1]
        rotations[upper] = qnorm(qmul(qinv(parentq), q_upper_world))
        fk = world_fk(d, rotations)

        lower_axis = qnorm(htrans)
        lower_base = base_fk(lower)[1]
        q_lower_world = qnorm(qmul(qfrom_to(qrot(lower_base, lower_axis), vsub(desired, elbow)), lower_base))
        parent = parents[lower]
        parentq = fk(parent)[1] if parent is not None else [0, 0, 0, 1]
        rotations[lower] = qnorm(qmul(qinv(parentq), q_lower_world))
        fk = world_fk(d, rotations)
    return rotations, fk


def build(output_path: Path, bend: bool = False):
    d = mesh_doc()
    phone = add_helpers(d, bend)
    binary = bytearray(source_bin)

    # Smooth skinned dorsal overlays (Thoracic T1-T12 blue + Lumbar L1-L5 teal + spinal midline)
    append_dorsal_region_overlays(d, binary, default_alpha=0.0)

    if bend:
        phone_visuals = len(d['nodes'])
        d['nodes'].append({'name': 'phone-visuals', 'children': []})
        d['nodes'][phone].setdefault('children', []).append(phone_visuals)
        append_detailed_phone(d, binary, parent_idx=phone_visuals, angle_text='4.2°', hands_data=hands_geometry)
        append_crest_guide(d, binary, anchor_idx=phone)

    if bend:
        states = [(0, 0.0), (26, 0.35), (54, 0.72), (75, 1.0)]
        clip = 'Forward bend 0 to 75 degrees'
        poses = [pose(d, 0, 'standing', settle=1.0) if b == 0 else pose(d, b, 'bend') for b, _ in states]
    else:
        states = [(0, 0.0), (0, 0.5), (0, 1.0)]
        clip = 'Arm settle to relaxed standing'
        poses = [pose(d, 0, 'standing', settle=s) for _, s in states]

    rest_rot = {i: list(n.get('rotation', [0, 0, 0, 1])) for i, n in enumerate(d['nodes'])}
    final = poses[-1][0]
    for i, q in final.items():
        d['nodes'][i]['rotation'] = q

    if bend:
        placements = phone_anchor_placements(d, final)
        calibrate_phone_clearance(d, binary, placements)
        spine = node_index(d, 'spine_03')
        spine_q = world_fk(d, final)(spine)[1]
        inverse_spine = qinv(spine_q)
        for placement in placements.values():
            placement['position'] = vadd(
                vadd(placement['position'], qrot(placement['rotation'], [0, 0, 0.0088])),
                qrot(inverse_spine, [0, 0.062, 0]),
            )
            placement['edgeClearanceMeters'] = placement.pop('clearanceMeters')
            placement['rotation'] = inverse_spine
            placement['hold'] = 'upright-landscape-charger-left'
        d['nodes'][phone]['translation'] = placements['thoracic']['position']
        d['nodes'][phone]['rotation'] = placements['thoracic']['rotation']
        d.setdefault('extras', {})['phonePlacements'] = placements

    anim_targets = sorted(set().union(*(p.keys() for p, _ in poses)))
    times = [0.0, 0.85, 1.75, 2.6] if bend else [0.0, 1.3, 2.6]
    ti = add_accessor(
        d, binary, struct.pack(f'<{len(times)}f', *times), 5126, 'SCALAR', len(times),
        minmax=([min(times)], [max(times)]),
    )
    samplers, channels = [], []
    for ni in anim_targets:
        qs = []
        for r, _ in poses:
            qs.extend(r.get(ni, rest_rot[ni]))
        fixed = []
        for k in range(len(times)):
            q = qs[k * 4 : (k + 1) * 4]
            if fixed and sum(fixed[-4 + j] * q[j] for j in range(4)) < 0:
                q = [-x for x in q]
            fixed.extend(q)
        oi = add_accessor(d, binary, struct.pack(f'<{len(fixed)}f', *fixed), 5126, 'VEC4', len(times))
        si = len(samplers)
        samplers.append({'input': ti, 'output': oi, 'interpolation': 'LINEAR'})
        channels.append({'sampler': si, 'target': {'node': ni, 'path': 'rotation'}})
    d['animations'] = [{'name': clip, 'samplers': samplers, 'channels': channels}]

    pack_glb(d, binary, output_path)
    print(f'{output_path.name} {output_path.stat().st_size} nodes {len(d["nodes"])} animations {len(channels)}')
    if bend:
        print('final-pose phone placement data:', json.dumps(d['extras']['phonePlacements'], sort_keys=True))
    return d, bytes(binary)


standing_doc, standing_bin = build(args.standing_output, bend=False)
build(args.bend_output, bend=True)
build_standalone_phone_glb(args.phone_output)
build_overview_pair_glb(standing_doc, standing_bin, args.overview_output)
