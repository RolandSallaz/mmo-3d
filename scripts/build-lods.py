"""Rebuild flight assets with Python 3, Pillow and gltfpack 1.3 on PATH."""
import io
import json
from pathlib import Path
import struct
import subprocess
import tempfile

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src/lod"


def chunk(data, tag, padding):
    data += padding * (-len(data) % 4)
    return struct.pack("<I4s", len(data), tag) + data


def resize_textures(source, target, limit):
    raw = source.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + size])
    payload = raw[28 + size:]
    views = doc["bufferViews"]
    images = {image["bufferView"]: image for image in doc.get("images", [])}
    # Repack the physical buffer only. Meshopt's virtual fallback buffer is unmodified.
    buf = bytearray()
    for i, view in enumerate(views):
        block = view.get("extensions", {}).get("EXT_meshopt_compression", view)
        assert block["buffer"] == 0
        start = block.get("byteOffset", 0)
        data = payload[start:start + block["byteLength"]]
        if i in images:
            image = Image.open(io.BytesIO(data))
            image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
            encoded = io.BytesIO()
            image.save(encoded, "PNG")
            images[i]["mimeType"] = "image/png"
            data = encoded.getvalue()
        block.update(byteOffset=len(buf), byteLength=len(data))
        buf.extend(data)
        buf.extend(bytes(-len(buf) % 4))
    doc["buffers"][0]["byteLength"] = len(buf)
    body = chunk(json.dumps(doc, separators=(",", ":")).encode(), b"JSON", b" ") + chunk(buf, b"BIN\0", b"\0")
    target.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body)
    triangles = sum(doc["accessors"][p["indices"]]["count"] // 3 for m in doc["meshes"] for p in m["primitives"])
    print(target.name, triangles, "triangles,", target.stat().st_size, "bytes")


OUT.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    packed = Path(tmp) / "packed.glb"
    for asset, normal, distant, resolution in [
        ("src/pirate-ship.glb", 0.22, 0.09, 128),
        ("src/security-ship.glb", 0.28, 0.12, 128),
        ("src/courier-02.glb", 0.7, 0.27, 128),
        ("assets/abyssal-alien.glb", 0.36, 0.17, 512),
    ]:
        source = ROOT / asset
        levels = [(1, normal, 0.055 if source.stem == "pirate-ship" else 0.04), (2, distant, 0.08)]
        if source.stem == "pirate-ship":
            levels.append((3, 0.04, 0.14))
        for level, ratio, error in levels:
            # Tentacles are animated in local space by node name.
            flags = ["-kn", "-vpf"] if source.stem == "abyssal-alien" else []
            subprocess.run(["gltfpack", "-i", source, "-o", packed, "-c", "-sp",
                            "-si", str(ratio), "-se", str(error), *flags], check=True)
            resize_textures(packed, OUT / f"{source.stem}-{level}.glb", resolution // level)
