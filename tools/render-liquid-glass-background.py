"""Render the upstream Petrol smoke field as an offline WebP wallpaper.

Ported from rezzminator/liquid-glass, MIT. See src/liquid-glass-licenses.
Run with NumPy and Pillow from any working directory.
"""

from pathlib import Path

import numpy as np
from PIL import Image


def smoothstep(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, amount):
    return a * (1 - amount) + b * amount


def hash_grid(x, y):
    value = np.sin(x * 12.9898 + y * 78.233) * 43758.5453
    return value - np.floor(value)


def noise(x, y):
    i, j = np.floor(x), np.floor(y)
    f, g = x - i, y - j
    u, v = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
    bottom = mix(hash_grid(i, j), hash_grid(i + 1, j), u)
    top = mix(hash_grid(i, j + 1), hash_grid(i + 1, j + 1), u)
    return mix(bottom, top, v)


def fbm(x, y):
    value = np.zeros_like(x)
    amplitude = 0.5
    for _ in range(5):
        value += amplitude * noise(x, y)
        x, y = (0.8 * x - 0.6 * y) * 2.02 + 0.37, (0.6 * x + 0.8 * y) * 2.02 + 0.37
        amplitude *= 0.5
    return value


def smoke(x, y, time):
    y = y - 0.35 * time
    qx, qy = fbm(x, y), fbm(x + 5.2 + 0.15 * time, y + 1.3 + 0.15 * time)
    rx = fbm(x + 2.4 * qx + 1.7 + 0.12 * time, y + 2.4 * qy + 9.2 + 0.12 * time)
    ry = fbm(x + 2.4 * qx + 8.3 - 0.09 * time, y + 2.4 * qy + 2.8 - 0.09 * time)
    return fbm(x + 1.8 * rx, y + 1.8 * ry)


def rgb(hex_string):
    return np.array(list(bytes.fromhex(hex_string))) / 255


def render(width, height, time):
    u, v = np.meshgrid(
        (np.arange(width) + 0.5) / width,
        1 - (np.arange(height) + 0.5) / height,
    )
    x, y = u * width / height, v
    gradient = np.clip(0.35 * u + 0.65 * (1 - v), 0, 1)
    color = mix(rgb("071417"), rgb("123642"), smoothstep(0, 0.55, gradient)[..., None])
    color = mix(color, rgb("24647A"), smoothstep(0.45, 1, gradient)[..., None])
    dx = (u - 0.18 - 0.035 * np.sin(time * 2)) / 0.36
    dy = (v - 0.78 - 0.035 * np.cos(time * 1.5)) / 0.42
    color = mix(color, rgb("3C7C8F"), 0.35 * smoothstep(1, 0, dx * dx + dy * dy)[..., None])
    far = smoothstep(0.40, 0.90, smoke(x * 1.3 + 3.1, y * 1.3, time * 0.6))[..., None]
    near = smoothstep(0.44, 0.92, smoke(x * 2.4, y * 2.4 + 7.7, time))[..., None]
    color = mix(color, rgb("DCE9ED"), 0.4 * far)
    color = mix(color, rgb("EEF5F3"), 0.42 * far * far)
    color = mix(color, rgb("EEF5F3"), 0.55 * near * near)
    return Image.fromarray(np.rint(np.clip(color, 0, 1) * 255).astype(np.uint8))


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "src" / "images" / "liquid-glass-smoke.webp"
    render(960, 600, time=1.2).save(output, "WEBP", quality=90, method=6)
