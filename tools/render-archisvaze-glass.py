"""Build offline SVG textures for the adapted Archis Vaze glass surface.

The curved displacement is confined to the 8-pixel bezel used by the app.
Adapted from liquidglass.archisvaze.com (MIT), by Archis Vaze.
See src/liquid-glass-licenses/archisvaze-MIT.txt for the license.
"""

from math import cos, hypot, pi, sin, sqrt
from pathlib import Path

from PIL import Image

WIDTH, HEIGHT, RADIUS = 1360, 260, 24
THICKNESS, BEZEL, REFRACTIVE_INDEX = 80, 8, 3.0
SAMPLES = 128


def height_at(x):
    return (1 - (1 - x) ** 4) ** 0.25


def refraction_profile(bezel):
    eta = 1 / REFRACTIVE_INDEX
    for sample in range(SAMPLES):
        x = sample / SAMPLES
        height = height_at(x)
        derivative = (height_at(x + 0.0001) - height) / 0.0001
        magnitude = hypot(derivative, 1)
        nx, ny = -derivative / magnitude, -1 / magnitude
        ray = eta * ny + sqrt(1 - eta * eta * (1 - ny * ny))
        yield (-ray * nx) * ((height * bezel + THICKNESS) / (eta - ray * ny))


def render():
    bezel = max(1, min(BEZEL, RADIUS - 1, min(WIDTH, HEIGHT) / 2 - 1))
    profile = list(refraction_profile(bezel))
    scale = max(map(abs, profile))
    displacement = Image.new("RGBA", (WIDTH, HEIGHT), (128, 128, 0, 255))
    specular = Image.new("RGBA", (WIDTH, HEIGHT))
    displacement_pixels = displacement.load()
    specular_pixels = specular.load()
    light_x, light_y = cos(pi / 3), sin(pi / 3)
    for row in range(HEIGHT):
        y = row - min(max(row, RADIUS), HEIGHT - RADIUS)
        for column in range(WIDTH):
            x = column - min(max(column, RADIUS), WIDTH - RADIUS)
            distance = sqrt(x * x + y * y)
            if not 0 < distance < RADIUS + 1:
                continue
            depth = RADIUS - distance
            opacity = min(1, 1 + depth)
            normal_x, normal_y = x / distance, y / distance
            if depth <= bezel:
                sample = min(int(depth * SAMPLES / bezel), SAMPLES - 1)
                amount = profile[sample] / scale if sample >= 0 else 0
                red = int(128 - normal_x * amount * 127 * opacity + 0.5)
                green = int(128 - normal_y * amount * 127 * opacity + 0.5)
                displacement_pixels[column, row] = (red, green, 0, 255)
            if depth <= bezel * 2.5:
                from_side = depth
                edge = sqrt(max(0, 1 - (1 - from_side) ** 2))
                coefficient = abs(normal_x * light_x - normal_y * light_y) * edge
                color = int(255 * coefficient)
                alpha = int(color * coefficient * opacity)
                specular_pixels[column, row] = (color, color, color, alpha)
    output = Path(__file__).resolve().parents[1] / "src" / "images"
    displacement.save(output / "archisvaze-glass-displacement.png", optimize=True)
    specular.save(output / "archisvaze-glass-specular.png", optimize=True)
    print(f"Displacement scale at ratio 1.0: {scale:.15g}")


if __name__ == "__main__":
    render()
