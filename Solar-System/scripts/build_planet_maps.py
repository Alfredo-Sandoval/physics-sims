"""Build the two planet maps that show visible-light colors.

venus_clouds.webp: the usual Venus map is a radar image of the surface, which the
clouds hide completely. In visible light Venus is a pale, nearly blank cream. This
draws faint, made-up streaks swept back from the equator, the shape its clouds take in
ultraviolet, at a few percent contrast.

neptune_natural.webp: neptune.jpg follows Voyager 2 releases whose blue was enhanced.
Reprocessed images (Irwin et al. 2024, MNRAS 527, 11521) show Neptune as a pale
greenish blue, slightly bluer than Uranus. This keeps the map's cloud features at
lower contrast around that color.

Run from the repository root, `git add` the outputs, then run build_textures.py:
    uv run --with pillow --with numpy Solar-System/scripts/build_planet_maps.py
"""

from pathlib import Path

import numpy as np
from PIL import Image

TEXTURES = Path(__file__).resolve().parents[1] / "textures"
WIDTH, HEIGHT = 2048, 1024
VENUS_CREAM = np.array([236, 221, 184], dtype=np.float32)
NEPTUNE_BLUE = np.array([132, 180, 214], dtype=np.float32)


def save(name: str, rgb: np.ndarray) -> None:
    pixels = np.clip(rgb, 0, 255).round().astype(np.uint8)
    Image.fromarray(pixels).save(TEXTURES / name, "WEBP", quality=92, method=6)
    print(name, pixels.mean(axis=(0, 1)).round().astype(int))


def venus_clouds() -> np.ndarray:
    rng = np.random.default_rng(243)
    latitude = np.linspace(np.pi / 2, -np.pi / 2, HEIGHT, dtype=np.float32)[:, None]
    longitude = np.linspace(-np.pi, np.pi, WIDTH, endpoint=False, dtype=np.float32)[None, :]
    swept = longitude + 1.9 * np.abs(np.sin(latitude)) ** 1.4
    # Sampling waves on a cylinder shrunk by cos(latitude) joins the map's edges and poles.
    x, y = np.cos(swept) * np.cos(latitude), np.sin(swept) * np.cos(latitude)
    field = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
    for frequency in (1.5, 3, 6, 12):
        for _ in range(14):
            angle, phase = rng.uniform(0, 2 * np.pi, 2)
            tilt = rng.normal(0, 3.2 * frequency)
            wave = frequency * (np.cos(angle) * x + np.sin(angle) * y) + tilt * latitude + phase
            field += np.sin(wave) / frequency**0.8
    field /= np.abs(field).max()
    collar = np.exp(-(((np.abs(latitude) - 1.15) / 0.2) ** 2))
    shade = 1 + 0.055 * field + 0.03 * collar
    # Darker streaks are also slightly yellower, as sulfur compounds absorb blue.
    return VENUS_CREAM * np.stack([shade, shade**1.25, shade**2.1], axis=-1)


def neptune_natural() -> np.ndarray:
    with Image.open(TEXTURES / "neptune.jpg") as source:
        pixels = np.asarray(source.convert("RGB"), dtype=np.float32)
    luminance = pixels @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    contrast = 1 + 0.32 * (luminance / luminance.mean() - 1)
    return NEPTUNE_BLUE * contrast[..., None]


if __name__ == "__main__":
    save("venus_clouds.webp", venus_clouds())
    save("neptune_natural.webp", neptune_natural())
