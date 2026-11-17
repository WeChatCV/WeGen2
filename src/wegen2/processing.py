import math
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps


def load_image(source):
    if isinstance(source, (str, Path)):
        with Image.open(source) as image:
            return load_image(image)
    if not isinstance(source, Image.Image):
        raise TypeError("Expected a PIL image or a local image path.")
    image = ImageOps.exif_transpose(source)
    if image.mode in {"RGBA", "LA"} or "transparency" in image.info:
        rgba = image.convert("RGBA")
        background = Image.new("RGBA", rgba.size, "white")
        image = Image.alpha_composite(background, rgba)
    return image.convert("RGB")


def reference_size(size, stride=32, pixel_budget=1048576, max_side=2048, min_side=128):
    width, height = size
    if min(width, height, stride, pixel_budget, max_side, min_side) <= 0:
        raise ValueError("Image dimensions and resize limits must be positive.")

    def align(value):
        return max(stride, round(round(value) / stride) * stride)

    scale = max(min(max_side / max(size), 1.0), min_side / min(size))
    width, height = align(width * scale), align(height * scale)
    if width * height > pixel_budget:
        scale = math.sqrt(pixel_budget / (width * height))
        width, height = (max(stride, int(v * scale // stride) * stride) for v in (width, height))
    if max(width, height) > max_side:
        scale = max_side / max(width, height)
        width, height = align(width * scale), align(height * scale)
    return width, height


def image_tensor(source, stride=32, pixel_budget=1048576):
    image = load_image(source)
    size = reference_size(image.size, stride, pixel_budget)
    image = image.resize(size, Image.Resampling.BICUBIC)
    array = np.array(image, dtype=np.uint8, copy=True)
    return (
        torch.from_numpy(array).permute(2, 0, 1).float().div_(255).sub_(0.5).div_(0.5).unsqueeze(0)
    )


def tensor_image(pixels):
    pixels = ((pixels.squeeze(0).float() * 0.5 + 0.5).clamp(0, 1) * 255).to(torch.uint8)
    return Image.fromarray(pixels.permute(1, 2, 0).cpu().numpy())
