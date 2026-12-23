"""Build the close-up maps of Earth, the Moon, Mars, Mercury, Jupiter, Pluto and Charon.

Every source is a public NASA, USGS or PDS product. Download the files listed in
SOURCES (about 3.6 GB) into one folder, then run from the repository root:
    uv run --with numpy,pillow,opencv-python-headless,tifffile \\
        Solar-System/scripts/build_surface_maps.py DOWNLOADS [name ...]
Then `git add` the results and run scripts/build_textures.py for the smaller copies.
"""

import os
import sys
from pathlib import Path

os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", str(2**40))
import cv2
import numpy as np
import tifffile
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
TEXTURES = Path(__file__).resolve().parents[1] / "textures"
NASA = "https://assets.science.nasa.gov/content/dam/science"
USGS = "https://planetarymaps.usgs.gov/mosaic"
PDS = "https://pds-geosciences.wustl.edu"
SOURCES = {
    # Blue Marble Next Generation, July 2004, with and without shaded relief
    "earth_day.jpg": f"{NASA}/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg",
    "earth_base_big.jpg": f"{NASA}/esd/eo/images/bmng/bmng-base/july/world.200407.3x21600x10800.jpg",
    "earth_night.jpg": f"{NASA}/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg",
    "clouds_2048.tif": f"{NASA}/esd/eo/content-feature/bluemarble/images/cloud_combined_2048.tif",
    "moon_color.tif": "https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_16bit_srgb_8k.tif",
    "moon_height.img": f"{PDS}/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_16.img",
    "mars_color.tif": f"{USGS}/Mars_Viking_ClrMosaic_global_925m.tif",
    "mars_height.img": f"{PDS}/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img",
    "mercury_color.tif": f"{USGS}/Mercury_MESSENGER_MDIS_Basemap_MD3Color_Mosaic_Global_665m.tif",
    "mercury_height.tif": f"{USGS}/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif",
    "jupiter.jpg": f"{NASA}/psd/photojournal/pia/pia07/pia07782/PIA07782.jpg",
    # New Horizons. The first two are USGS brightness and height; NASA's map adds color.
    "pluto_gray.tif": f"{USGS}/Pluto_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif",
    "pluto_height.tif": f"{USGS}/Pluto_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif",
    "pluto_color.jpg": f"{NASA}/psd/photojournal/pia/pia11/pia11707/PIA11707.jpg",
    "charon_gray.tif": f"{USGS}/Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif",
    "charon_height.tif": f"{USGS}/Charon_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif",
}
# Slopes are stored steeper than they are, because gentle ones would round to flat in
# 8 bits. src/rendering/surface.js divides by the same gain.
RELIEF_GAIN = {"moon": 4, "mercury": 4, "mars": 8, "pluto": 4, "charon": 4}
RADIUS_M = {"moon": 1_737_400, "mercury": 2_439_400, "mars": 3_389_500, "pluto": 1_188_300, "charon": 606_000}


def resize(image: np.ndarray, width: int) -> np.ndarray:
    return cv2.resize(np.ascontiguousarray(image), (width, width // 2), interpolation=cv2.INTER_AREA)


def photo(path: Path, width: int) -> np.ndarray:
    with Image.open(path) as source:
        return resize(np.asarray(source.convert("RGB")), width).astype(np.float32)


def planar(path: Path, width: int) -> np.ndarray:
    bands = tifffile.memmap(path, mode="r")
    return np.stack([resize(band, width) for band in bands], axis=-1).astype(np.float32)


def luminance(rgb: np.ndarray) -> np.ndarray:
    return rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def smoothstep(low: float, high: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(value: np.ndarray, stops: list[tuple[float, tuple[int, int, int]]]) -> np.ndarray:
    at = [stop for stop, _ in stops]
    return np.stack([np.interp(value, at, [color[i] for _, color in stops]) for i in range(3)], axis=-1)


def save(name: str, pixels: np.ndarray, quality: int) -> None:
    target = TEXTURES / name
    target.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(pixels + 0.5, 0, 255).astype(np.uint8)).save(target, "WEBP", method=6, quality=quality)
    print(f"{name:42s} {pixels.shape[1]}x{pixels.shape[0]} {target.stat().st_size / 1024:7.0f} KiB", flush=True)


def water(source: Path, width: int) -> tuple[np.ndarray, np.ndarray]:
    """Cloudless Earth and its open water, which that image paints one flat navy blue."""
    base = photo(source / "earth_base_big.jpg", width)
    return base, 1 - smoothstep(10, 34, np.abs(base - np.array([2, 5, 20], np.float32)).max(axis=-1))


def earth(source: Path) -> None:
    base, sea = water(source, 8192)
    relief = photo(source / "earth_day.jpg", 8192)
    # From space the sea floor is invisible and deep water is almost black; the blue
    # comes from the air above it. Keep a trace of the shelves, which do look paler.
    ocean = 0.72 * np.array([5, 14, 34], np.float32) + 0.28 * relief
    save("earth_bluemarble.webp", relief + (ocean - relief) * sea[..., None], 82)


def earth_water(source: Path) -> None:
    _, sea = water(source, 4096)
    save("detail/earth_water.webp", 255 * sea, 80)


def earth_night(source: Path) -> None:
    # The picture shows lights over a moonlit blue Earth; only the lights are warm.
    rgb = photo(source / "earth_night.jpg", 4096)
    lights = np.clip(rgb[..., 0] - 0.62 * rgb[..., 2] - 9, 0, None)
    save("detail/earth_night.webp", 255 * np.clip(lights / 215, 0, 1) ** 0.75, 88)


def earth_clouds(source: Path) -> None:
    # 2048 px is the largest cloud map NASA still serves. Finer wisps are invented:
    # noise that only acts on the ragged, half-covered edges.
    measured = cv2.imread(str(source / "clouds_2048.tif"), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
    width = 4096
    cover = np.clip(cv2.resize(measured, (width, width // 2), interpolation=cv2.INTER_CUBIC), 0, 1)
    random = np.random.default_rng(3)
    noise = np.zeros_like(cover)
    for cell, weight in ((8, 1.0), (4, 0.7), (2, 0.5)):
        coarse = random.standard_normal((width // 2 // cell, width // cell)).astype(np.float32)
        coarse[:, -1] = coarse[:, 0]
        noise += weight * cv2.resize(coarse, (width, width // 2), interpolation=cv2.INTER_CUBIC)
    noise /= noise.std()
    save("earth_cloudcover.webp", 255 * np.clip(cover + 0.2 * noise * cover * (1 - cover), 0, 1), 82)


def moon(source: Path) -> None:
    raw = cv2.imread(str(source / "moon_color.tif"), cv2.IMREAD_UNCHANGED)[..., ::-1]
    color = resize(raw, 8192).astype(np.float32) / 65535
    # The mosaic stretches faint hues; keep about half of that.
    grey = luminance(color)[..., None]
    save("Moon_JPG_Collection/moon_lroc.webp", 255 * (grey + 0.55 * (color - grey)) ** 1.6, 78)


def mars(source: Path) -> None:
    raw = planar(source / "mars_color.tif", 8192)
    # The mosaic exaggerates color until dark rock looks blue. Rebuild it from
    # brightness: grey-brown basalt to butterscotch dust, with white polar ice.
    bright = 0.6 * raw[..., 0] + 0.4 * raw[..., 1]
    dust = ramp(bright, [(20, (62, 47, 41)), (75, (112, 80, 62)), (125, (178, 122, 82)), (170, (214, 158, 112)), (255, (240, 205, 170))])
    latitude = np.abs(np.linspace(90, -90, raw.shape[0], dtype=np.float32))[:, None]
    ice = smoothstep(125, 185, raw[..., 2]) * smoothstep(55, 68, latitude)
    save("mars_viking.webp", dust + (np.array([232, 226, 220], np.float32) * (luminance(raw) / 215)[..., None] - dust) * ice[..., None], 80)


def mercury(source: Path) -> None:
    raw = planar(source / "mercury_color.tif", 8192)
    grey = luminance(raw)
    gaps = raw.max(axis=-1) < 1
    average = grey[~gaps].mean()
    # Low sun near the poles left hard shadows, and the last degree was never imaged.
    latitude = np.abs(np.linspace(90, -90, raw.shape[0], dtype=np.float32))[:, None]
    trust = np.where(gaps, 0, 1 - 0.75 * smoothstep(62, 84, latitude)).astype(np.float32)
    trust = np.minimum(trust, cv2.GaussianBlur(trust, (0, 0), 12))
    contrast = 0.42 * trust * (grey / average - 1)
    tint = 1 + 0.08 * trust[..., None] * (raw / np.maximum(grey, 24)[..., None] - 1)
    save("mercury_messenger.webp", np.array([133, 128, 125], np.float32) * (1 + contrast)[..., None] * tint, 78)


def jupiter(source: Path) -> None:
    save("jupiter_cassini.webp", photo(source / "jupiter.jpg", 3600), 90)


def fill_unseen(image: np.ndarray, seen: np.ndarray) -> np.ndarray:
    """Continue an image into places never photographed, as ever broader averages."""
    height, width = seen.shape
    small = (1024, 512)
    image = image.reshape(height, width, -1)
    known = cv2.resize(seen.astype(np.float32), small, interpolation=cv2.INTER_AREA)
    values = cv2.resize(image * seen[..., None], small, interpolation=cv2.INTER_AREA).reshape(512, 1024, -1)
    fill = np.broadcast_to(values.sum(axis=(0, 1)) / known.sum(), values.shape).astype(np.float32)
    wrap = lambda m: np.concatenate([m, m, m], axis=1)
    for sigma in (90, 40, 16, 6):
        weight = cv2.GaussianBlur(wrap(known), (0, 0), sigma)[:, 1024:2048, None]
        blurred = cv2.GaussianBlur(wrap(values), (0, 0), sigma).reshape(512, 3072, -1)[:, 1024:2048]
        near = smoothstep(0.02, 0.4, weight)
        fill = fill + (blurred / np.maximum(weight, 1e-6) - fill) * near
    fill = cv2.resize(fill, (width, height), interpolation=cv2.INTER_CUBIC).reshape(height, width, -1)
    trust = cv2.GaussianBlur(cv2.erode(seen.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=width // 340).astype(np.float32), (0, 0), width / 900)
    return fill + (image - fill) * (trust * seen)[..., None]


def new_horizons(path: Path, width: int) -> tuple[np.ndarray, np.ndarray]:
    raw = tifffile.memmap(path, mode="r")
    seen = resize((raw > 0).astype(np.uint8) * 255, width) > 250
    return resize(raw, width).astype(np.float32), seen


def pluto(source: Path) -> None:
    grey, seen = new_horizons(source / "pluto_gray.tif", 8192)
    color = photo(source / "pluto_color.jpg", 2048)
    known = color.max(axis=-1) > 12
    # NASA's map exaggerates color. Keep under half, over the pale tan of natural views.
    hue = fill_unseen(color / np.maximum(luminance(color), 20)[..., None], known)
    hue = cv2.resize(cv2.GaussianBlur(hue, (0, 0), 3), (8192, 4096), interpolation=cv2.INTER_CUBIC)
    shade = fill_unseen(grey, seen) / 255
    tan = np.array([1.05, 0.98, 0.89], np.float32) * (1 + 0.42 * (hue - 1))
    # Both sources are centered on 180 degrees east, the middle of the heart.
    save("pluto_newhorizons.webp", np.roll(255 * (0.06 + 0.98 * shade) * tan, 4096, axis=1), 80)


def charon(source: Path) -> None:
    grey, seen = new_horizons(source / "charon_gray.tif", 4096)
    shade = fill_unseen(grey, seen) / 255
    latitude = np.linspace(90, -90, 2048, dtype=np.float32)[:, None, None]
    # Its north pole is stained red by gas that escaped from Pluto.
    stain = 0.75 * smoothstep(58, 78, latitude)
    tint = np.array([1.0, 0.985, 0.965], np.float32) + stain * np.array([0.12, -0.05, -0.16], np.float32)
    save("Moon_JPG_Collection/charon_newhorizons.webp", 255 * (0.08 + 0.72 * shade) * tint, 82)


def normal_map(body: str, height: np.ndarray, width: int = 4096, starts_at_zero: bool = True) -> None:
    # Most height maps start at longitude 0; the color maps start at 180 degrees west.
    height = resize(height.astype(np.float32), width)
    if starts_at_zero:
        height = np.roll(height, width // 2, axis=1)
    latitude = np.linspace(np.pi / 2, -np.pi / 2, width // 2, dtype=np.float32)[:, None]
    step = 2 * np.pi * RADIUS_M[body] / width
    east = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * step * np.maximum(np.cos(latitude), 0.03))
    north = -np.gradient(height, axis=0) / step
    gain = RELIEF_GAIN[body]
    normal = np.stack([-gain * east, -gain * north, np.ones_like(east)], axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    slopes = np.degrees(np.arctan(np.hypot(east, north)))
    print(f"  {body} slopes: median {np.median(slopes):.1f}, 99th percentile {np.percentile(slopes, 99):.1f} degrees")
    save(f"detail/{body}_normal.webp", 127.5 + 127.5 * normal, 88)


def moon_normal(source: Path) -> None:
    normal_map("moon", np.fromfile(source / "moon_height.img", "<i2").reshape(2880, 5760) * 0.5)


def mars_normal(source: Path) -> None:
    normal_map("mars", np.fromfile(source / "mars_height.img", ">i2").reshape(2880, 5760))


def mercury_normal(source: Path) -> None:
    normal_map("mercury", tifffile.memmap(source / "mercury_height.tif", mode="r").clip(-9000, 9000))


def pluto_normal(source: Path) -> None:
    normal_map("pluto", new_horizons_height(source / "pluto_height.tif"))


def charon_normal(source: Path) -> None:
    normal_map("charon", new_horizons_height(source / "charon_height.tif"), starts_at_zero=False)


def new_horizons_height(path: Path) -> np.ndarray:
    raw = tifffile.memmap(path, mode="r")
    missing = raw == -32768
    seen = resize(missing.astype(np.uint8) * 255, 4096) < 5
    return fill_unseen(resize(np.where(missing, 0, raw).astype(np.float32), 4096), seen)[..., 0]


BUILDERS = {build.__name__: build for build in (
    earth, earth_water, earth_night, earth_clouds, moon, moon_normal, mars, mars_normal, mercury, mercury_normal, jupiter,
    pluto, pluto_normal, charon, charon_normal)}

if __name__ == "__main__":
    if len(sys.argv) < 2 or not set(sys.argv[2:]) <= BUILDERS.keys():
        sys.exit(f"{__doc__}\nNames: {', '.join(BUILDERS)}\n\n" + "\n".join(f"{name}  {url}" for name, url in SOURCES.items()))
    for name in sys.argv[2:] or BUILDERS:
        BUILDERS[name](Path(sys.argv[1]))
