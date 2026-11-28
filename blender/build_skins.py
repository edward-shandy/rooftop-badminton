"""Paints the sporty outfits for the Kenney Protagonists model.

Run it headless from the repo root (a few seconds):

    npm run assets:skins

Reads shared/characters.json and the base skins in
assets-src/kenney-animated-characters-protagonists/Skins/, writes one PNG per outfit to
public/assets/characters/skins/ (entries with `copy` are the untouched base skins, for the
Classic style).

The skin atlas (1024 px, y from the top) is laid out the same in every base skin:
- head and face:  x 0..640,   y 0..490
- shirt:          x 0..640,   y 490..1024 (front panel x 150..490, sleeves outside it)
- shoes:          x 639..824, y 134..524
- gloves/hands:   x 824..1024, y 134..524 and x 639..1024, y 524..765
- trousers:       x 611..1024, y 765..1024
Each outfit repaints those areas: a plain shirt (no print), new trousers that keep the fabric
shading, bare hands instead of gloves, new shoe accents, and optionally a new skin tone and
hair colour. Blender is only used here as an image loader with numpy.
"""

import json
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "assets-src", "kenney-animated-characters-protagonists", "Skins")
OUT = os.path.join(ROOT, "public", "assets", "characters", "skins")
SPEC = json.load(open(os.path.join(ROOT, "shared", "characters.json")))

BASE_SKIN = np.array([0.965, 0.592, 0.471])  # the peach skin tone in the base atlases


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def load(name):
    img = bpy.data.images.load(os.path.join(SRC, f"{name}.png"))
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(img)
    return px[::-1].copy()  # Blender rows run bottom-up; flip so y grows downwards


def save(px, name, size):
    h, w = px.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels = px[::-1].ravel()
    if size != w:
        img.scale(size, size)
    os.makedirs(OUT, exist_ok=True)
    img.filepath_raw = os.path.join(OUT, f"{name}.png")
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def lum(rgb):
    return rgb @ np.array([0.299, 0.587, 0.114])


def paint(spec):
    px = load(spec["base"])
    rgb = px[..., :3]
    H, W = rgb.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]

    def rect(x0, x1, y0, y1):
        return (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)

    skin = hex_rgb(spec["skin"]) if spec.get("skin") else BASE_SKIN
    L = lum(rgb)
    is_skin = (rgb[..., 0] > 0.8) & (rgb[..., 1] > 0.4) & (rgb[..., 1] < 0.78) & (rgb[..., 2] > 0.3) & (rgb[..., 2] < 0.68) & (rgb[..., 0] - rgb[..., 2] > 0.22)

    # Skin tone: keep each pixel's shading relative to the base tone.
    if spec.get("skin"):
        ratio = (L / lum(BASE_SKIN))[..., None]
        rgb[is_skin] = np.clip(skin * ratio, 0, 1)[is_skin]

    # Hair (and eyebrows): dark, reddish pixels in the head area.
    if spec.get("hair"):
        head = rect(0, 640, 0, 490)
        hairy = head & (L < 0.24) & (rgb[..., 0] > rgb[..., 1] + 0.03)
        ratio = np.clip(L / 0.12, 0.6, 1.5)[..., None]
        rgb[hairy] = np.clip(hex_rgb(spec["hair"]) * ratio, 0, 1)[hairy]

    # Shirt: one plain colour with a soft top-to-bottom shade, a skin-coloured neckline.
    shirt = hex_rgb(spec["shirt"])
    area = rect(0, 640, 490, 1024)
    shade = (1.02 - 0.1 * (yy - 490) / 534.0)[..., None]
    rgb[area] = np.clip(shirt * shade, 0, 1)[area]
    sleeves = area & ((xx < 150) | (xx >= 490))
    rgb[sleeves] = np.clip(shirt * 0.95, 0, 1)
    neck = rect(272, 368, 712, 782)
    rgb[neck] = skin * 0.97

    # Trousers: new colour, fabric folds kept from the base shading.
    legs = rect(611, 1024, 765, 1024)
    base_l = L[legs].mean()
    ratio = np.clip(L / base_l, 0.7, 1.2)[..., None]
    rgb[legs] = np.clip(hex_rgb(spec["pants"]) * ratio, 0, 1)[legs]

    # Bare hands: gloves (dark shapes on the hand areas) become skin.
    hands = rect(824, 1024, 134, 524) | rect(639, 1024, 524, 765)
    gloves = hands & (L < 0.35)
    rgb[gloves] = skin * 0.95
    rgb[hands & ~gloves] = skin  # tidy the background of those areas too

    # Shoes: saturated accents take the new colour; the white parts stay.
    shoes = rect(639, 824, 134, 524)
    sat = rgb.max(axis=-1) - rgb.min(axis=-1)
    accent = shoes & (sat > 0.3)
    ratio = np.clip(L / np.maximum(L[accent].mean(), 1e-3), 0.8, 1.15)[..., None]
    rgb[accent] = np.clip(hex_rgb(spec["shoe"]) * ratio, 0, 1)[accent]

    px[..., :3] = rgb
    px[..., 3] = 1.0
    return px


def main():
    for name, spec in SPEC["skins"].items():
        px = load(spec["base"]) if spec.get("copy") else paint(spec)
        save(px, name, spec.get("size", 1024))
        print(f"[skins] {name}")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
