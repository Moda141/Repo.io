#!/usr/bin/env python3
"""Convert assets/img/screens/*.png (from capture.js) to 1600 px WebP and delete the PNGs."""
import glob, os
from PIL import Image
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "img", "screens")
for p in sorted(glob.glob(os.path.join(D, "*.png"))):
    im = Image.open(p).convert("RGB")
    im.resize((1600, round(im.height * 1600 / im.width)), Image.LANCZOS).save(p[:-4] + ".webp", quality=80, method=6)
    os.remove(p)
    print(os.path.basename(p)[:-4])
