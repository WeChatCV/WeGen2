"""Lay out the current full-frame artwork on a continuous printable ribbon."""
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent
DEST = ROOT / "assets/ring"
BLOCKS = 4
GUTTER = 2


def read(name):
    return json.loads((ROOT / name).read_text())


def make_texture(columns, works, length, full_width):
    height = round(full_width / length)
    paper = Image.new("RGB", (full_width, height))
    for x, width, cells in columns:
        left = round(x * full_width / length)
        right = round((x + width) * full_width / length)
        for key, y, bottom in cells:
            item = works[key]
            source = ROOT / "assets/gallery" / (item.get("asset", key) + ".webp")
            top, end = round(y * height), round(bottom * height)
            with Image.open(source) as img:
                frame = img.convert("RGB").resize((right - left, end - top), Image.Resampling.LANCZOS)
            paper.paste(frame, (left, top))
    # Four short rows fit older GPUs. Duplicate neighboring texels on every
    # side so interpolation across a fold or the closing seam is continuous.
    width = full_width // BLOCKS
    packed = Image.new("RGB", (width + 2 * GUTTER, (height + 2 * GUTTER) * BLOCKS))
    for row in range(BLOCKS):
        left = row * width
        strip = Image.new("RGB", (width + 2 * GUTTER, height))
        strip.paste(paper.crop((left, 0, left + width, height)), (GUTTER, 0))
        for x in range(GUTTER):
            for dst, src in [(x, left - GUTTER + x), (width + GUTTER + x, left + width + x)]:
                src %= full_width
                strip.paste(paper.crop((src, 0, src + 1, height)), (dst, 0))
        y = row * (height + 2 * GUTTER)
        packed.paste(strip, (0, y + GUTTER))
        for i in range(GUTTER):
            packed.paste(strip.crop((0, 0, strip.width, 1)), (0, y + i))
            packed.paste(strip.crop((0, height - 1, strip.width, height)), (0, y + height + GUTTER + i))
    output = DEST / "ribbon.webp"
    packed.save(output, quality=85 if full_width > 4096 else 80, method=6)
    sha = hashlib.sha256(output.read_bytes()).hexdigest()[:10]
    name = f"ribbon-{full_width}-{sha}.webp"
    output.replace(DEST / name)
    return {"src": "assets/ring/" + name, "width": width, "height": height}


def make_lining():
    # Detail from the collection's embroidered river landscape, used as a
    # two-ink print on the reverse. The outward gallery keeps its full frame.
    with Image.open(ROOT / "assets/gallery/the-silk-river-screen.webp") as im:
        w, h = im.size
        crop = im.crop((round(.049*w), round(.267*h), round(.95*w), round(.788*h)))
    relief = ImageOps.autocontrast(ImageOps.grayscale(crop), cutoff=1)
    relief = relief.resize((880, 300), Image.Resampling.LANCZOS).filter(ImageFilter.UnsharpMask(2, 115, 2))
    ink = ImageOps.colorize(relief, black="#27483e", white="#e1ddba", mid="#849889")
    # Print the fine linework into the reverse once, so it follows the paper
    # and doesn't require thousands of path segments on each animation frame.
    detail = 2
    plate = ink.resize((ink.width * detail, ink.height * detail), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(plate, "RGBA")
    for n in range(-6, 47):
        t = n / 40
        points = []
        for j in range(241):
            a = math.pi * j / 240
            wave = (.072 * math.sin(a * 5.5 + t * 4) * math.sin(a * 1.6 + t * 2)
                    + .041 * math.sin(a * 11 - t * 4))
            points.append((round(j * (plate.width - 1) / 240), round(plate.height * (t + wave))))
        draw.line(points, fill=(240, 226, 165, 94 if n % 5 == 0 else 41), width=2)
    ink = plate.resize(ink.size, Image.Resampling.LANCZOS)
    loop = Image.new("RGB", (ink.width*2+6, ink.height))
    loop.paste(ink);loop.paste(ImageOps.mirror(ink), (ink.width,0))
    loop.paste(ink.crop((0,0,6,ink.height)), (ink.width*2,0))
    path = DEST / "lining.webp"
    loop.save(path, quality=77, method=6)
    name = "lining-" + hashlib.sha256(path.read_bytes()).hexdigest()[:10] + ".webp"
    path.replace(DEST/name)
    return "assets/ring/" + name


def main():
    works = {item["id"]: item for item in read("gallery.json")}
    groups, canopy = read("scroll.json"), read("canopy.json")
    canopy = [key for group in canopy for key in group] if isinstance(canopy[0], list) else canopy
    columns, seen, length = [], set(), 0
    for i, group in enumerate(groups):
        start, stop = (round(len(canopy) * n / len(groups)) for n in (i, i + 1))
        upper = canopy[start:stop]
        # Alternate tall single prints and columns of smaller companion works.
        ordered = upper[:1] + group[:3] + upper[1:] + group[3:]
        count = 0
        while ordered:
            n = (1, 3, 2, 3, 2, 2)[count % 6] if i % 3 == 0 else (2, 3, 3, 2, 3)[count % 5]
            if len(ordered) == n + 1 and n > 1:
                n += 1
            keys, ordered = ordered[:n], ordered[n:]
            heights = [works[k]["height"] / works[k]["width"] for k in keys]
            width = 1 / sum(heights)
            y, cells = 0, []
            for key, h in zip(keys, heights):
                if key in seen:
                    raise ValueError(f"Duplicate artwork: {key}")
                seen.add(key)
                cells.append((key, y, y + h * width))
                y += h * width
            columns.append((length, width, cells))
            length += width
            count += 1
    assert seen == set(canopy).union(*groups)
    DEST.mkdir(exist_ok=True)
    layouts = [
        [key, round(x / length, 8), round((x + width) / length, 8), round(y, 8), round(bottom, 8)]
        for x, width, cells in columns for key, y, bottom in cells
    ]
    manifest = {"aspect": round(length, 8), "blocks": BLOCKS, "gutter": GUTTER,
                "preview": make_texture(columns, works, length, 3072),
                "detail": make_texture(columns, works, length, 8192), "lining": make_lining(), "cells": layouts}
    (ROOT / "ring-layout.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
