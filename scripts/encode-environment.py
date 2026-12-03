#!/usr/bin/env python3
# Encode an environment map the way public/environments/ stores them:
# RGB half-float, DWAA compression at level 200, original header metadata kept.
#
#   python3 -m venv /tmp/exr && /tmp/exr/bin/pip install OpenEXR numpy
#   /tmp/exr/bin/python scripts/encode-environment.py in.exr public/environments/out.exr
#
# The game's EXR loader (three-stdlib) converts every map to half-float on load
# and clamps at 65504, so half-float storage loses nothing the game draws. DWAA
# level 200 measured 43.7–53 dB PSNR against the originals, tone-mapped as the
# backdrop is drawn (docs/ASSET_CREDITS.md); environmentEncoding.test.js holds
# every shipped map to this encoding.
import sys, os, numpy as np, OpenEXR
HALF_MAX = 65504.0
src, dst = sys.argv[1], sys.argv[2]
STRUCTURAL = {'channels', 'compression', 'dataWindow', 'displayWindow', 'lineOrder', 'type', 'chunkCount', 'tiles', 'dwaCompressionLevel'}
with OpenEXR.File(src) as f:
    # Keep the file's own metadata (Poly Haven's conversion history is how the
    # credits test proves where a map came from), and say what was done to it.
    kept = {k: v for k, v in f.header().items() if k not in STRUCTURAL}
    ch = f.channels()
    px = ch['RGBA'].pixels[..., :3] if 'RGBA' in ch else ch['RGB'].pixels if 'RGB' in ch else np.stack([ch[c].pixels for c in 'RGB'], -1)
    rgb = np.nan_to_num(px.astype(np.float32), nan=0.0, posinf=HALF_MAX, neginf=-HALF_MAX)
    rgb = np.clip(rgb, -HALF_MAX, HALF_MAX).astype(np.float16)
header = {**kept, 'compression': OpenEXR.DWAA_COMPRESSION, 'type': OpenEXR.scanlineimage, 'dwaCompressionLevel': 200.0,
          'comments': 'WORM-3: re-encoded as RGB half-float, DWAA level 200, clamped to 65504 (the loader converts to half anyway).'}
with OpenEXR.File(header, {'RGB': np.ascontiguousarray(rgb)}) as out:
    out.write(dst)
print(os.path.basename(src), os.path.getsize(src) // 1024, '->', os.path.getsize(dst) // 1024, 'KB')
