"""Lay out the current full-frame artwork on a continuous printable ribbon."""
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent
DEST = ROOT / "assets/ring"
BLOCKS = 4
GUTTER = 2


def read(name):
    return json.loads((ROOT / name).read_text())


def make_panorama(columns, works, length, full_width):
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
    return paper


def make_pages(columns, works, length, width):
    """Cut native artwork into individually fetchable sections of the front face."""
    count = 16
    paper = make_panorama(columns, works, length, count * width)
    height = paper.height
    paths = []
    for index in range(count):
        start = index * width
        section = Image.new("RGB", (width + 2 * GUTTER, height + 2 * GUTTER))
        section.paste(paper.crop((start, 0, start + width, height)), (GUTTER, GUTTER))
        for gutter_x in range(GUTTER):
            for dest, source in [(gutter_x, start - GUTTER + gutter_x),
                                 (GUTTER + width + gutter_x, start + width + gutter_x)]:
                x = source % paper.width
                section.paste(paper.crop((x, 0, x + 1, height)), (dest, GUTTER))
        for y in range(GUTTER):
            section.paste(section.crop((0, GUTTER, section.width, GUTTER + 1)), (0, y))
            section.paste(section.crop((0, GUTTER + height - 1, section.width, GUTTER + height)),
                          (0, GUTTER + height + y))
        tmp = DEST / f"front-{width}-{index:02d}.webp"
        section.save(tmp, quality=91, method=5)
        digest = hashlib.sha256(tmp.read_bytes()).hexdigest()[:10]
        name = f"front-{width}-{index:02d}-{digest}.webp"
        tmp.replace(DEST / name)
        paths.append("assets/ring/" + name)
    return {"width": width, "height": height, "urls": paths}


def make_texture(columns, works, length, full_width):
    paper = make_panorama(columns, works, length, full_width)
    height = paper.height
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


def join_landscape(panel, overlap):
    """Join the native edges through similar pixels so the river can wrap without mirroring."""
    w, h = panel.size
    period = w - overlap
    left = panel.crop((0, 0, overlap, h))
    right = panel.crop((period, 0, w, h))
    a, b = left.filter(ImageFilter.GaussianBlur(2)).load(), right.filter(ImageFilter.GaussianBlur(2)).load()
    # Leave space for the soft transition on either side of the join.
    margin = 8
    xs = range(margin, overlap - margin)
    previous = [0] * overlap
    parents = []
    for y in range(h):
        row = [float("inf")] * overlap
        route = bytearray(overlap)
        for x in xs:
            step = min(range(max(margin, x - 1), min(overlap - margin, x + 2)),
                       key=lambda i: previous[i] + 3 * abs(i - x))
            row[x] = previous[step] + 3 * abs(step - x) + abs(a[x, y] - b[x, y])
            route[x] = step - x + 1
        previous = row
        parents.append(route)
    x = min(xs, key=lambda i: previous[i])
    mask = Image.new("L", (overlap, h))
    for y in range(h - 1, -1, -1):
        mask.paste(255, (0, y, x + 1, y + 1))
        x += parents[y][x] - 1
    result = panel.crop((0, 0, period, h))
    # Match broad ink washes over a wider band while keeping roofs and trees crisp.
    soft_mask = mask.filter(ImageFilter.GaussianBlur(18))
    sharp_mask = mask.filter(ImageFilter.GaussianBlur(3))
    low_left = left.filter(ImageFilter.GaussianBlur(10))
    low_right = right.filter(ImageFilter.GaussianBlur(10))
    low = Image.composite(low_right, low_left, soft_mask)
    joint = Image.composite(right, left, sharp_mask)
    reference = Image.composite(low_right, low_left, sharp_mask)
    high = ImageChops.subtract(joint, reference, offset=128)
    result.paste(ImageChops.add(low, high, offset=-128), (0, 0))
    return result


def make_lining():
    with Image.open(ROOT / "assets/gallery/the-silk-river-screen.webp") as im:
        w, h = im.size
        panel = im.crop((round(.049*w), round(.275*h), round(.95*w), round(.767*h)))
    tone = ImageOps.autocontrast(ImageOps.grayscale(panel), cutoff=0.5)
    tone = tone.filter(ImageFilter.MedianFilter(3))
    tone = join_landscape(tone, round(.242 * tone.width))
    # Extend both edges before resampling and sharpening to maintain the wrap.
    pad = 12
    extended = Image.new("L", (tone.width + 2 * pad, tone.height))
    extended.paste(tone, (pad, 0))
    extended.paste(tone.crop((tone.width - pad, 0, tone.width, tone.height)), (0, 0))
    extended.paste(tone.crop((0, 0, pad, tone.height)), (pad + tone.width, 0))
    extended = extended.filter(ImageFilter.UnsharpMask(1.25, 105, 2))
    tone = extended.resize((2048, 512), Image.Resampling.LANCZOS,
                           box=(pad, 0, pad + tone.width, tone.height))
    print_ink = ImageOps.colorize(tone, black="#173f34", mid="#839d87", white="#f1edd7")
    path = DEST / "lining.webp"
    print_ink.save(path, quality=86, method=6)
    name = "lining-" + hashlib.sha256(path.read_bytes()).hexdigest()[:10] + ".webp"
    path.replace(DEST / name)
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
                "pages": [make_pages(columns, works, length, width) for width in (768, 1024, 1536)], "lining": make_lining(), "cells": layouts}
    (ROOT / "ring-layout.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
