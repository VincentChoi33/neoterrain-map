"""Build the three static atlas windows from public, overlapping rasters.

Python 3.12, NumPy 2.5 and Rasterio 1.5. Run with a new output folder.
Use --rgb, --cover and --height to point at local copies in the original CRS.
"""

import argparse
import gzip
import hashlib
import json
from math import cos, radians
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import numpy as np
import rasterio
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject
from rasterio.windows import from_bounds as window_for

RGB = "https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N37/ESA_WorldCover_10m_2021_v200_N37E127_S2RGBNIR.tif"
COVER = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N36E126_Map.tif"
HEIGHT = "https://s3.amazonaws.com/elevation-tiles-prod/skadi/N37/N37E127.hgt.gz"
SITES = {
    "paldang": (127.302, 37.535),
    "cheongpyeong": (127.45, 37.717),
    "jamsil": (127.085, 37.523),
}
SIZE, CELL = 400, 30


def extent(lon, lat):
    # Fixed local tangent approximation. Each pixel represents a nominal 30 m square.
    f = radians(lat)
    lat_m = 111132.92 - 559.82 * cos(2 * f) + 1.175 * cos(4 * f)
    lon_m = 111412.84 * cos(f) - 93.5 * cos(3 * f) + 0.118 * cos(5 * f)
    dx, dy = SIZE * CELL / (2 * lon_m), SIZE * CELL / (2 * lat_m)
    return [lon - dx, lat - dy, lon + dx, lat + dy]


def crop(dataset, bounds, n, resampling):
    assert dataset.crs.to_epsg() == 4326
    win = window_for(*bounds, transform=dataset.transform)
    win = rasterio.windows.Window(
        int(win.col_off) - 3,
        int(win.row_off) - 3,
        int(win.width) + 8,
        int(win.height) + 8,
    )
    samples = dataset.read(window=win)
    assert samples.shape[1:] == (win.height, win.width)
    out = np.empty((dataset.count, n, n), dtype=samples.dtype)
    reproject(
        samples,
        out,
        src_transform=dataset.window_transform(win),
        src_crs=dataset.crs,
        dst_transform=from_bounds(*bounds, n, n),
        dst_crs=dataset.crs,
        resampling=resampling,
    )
    return out


def index(a, b):
    return np.clip(np.rint(100 * (a - b) / np.maximum(1, a + b)), -100, 100).astype(
        "i1"
    )


def majority(cover):
    # Most frequent of nine 10 m samples. Ties go to the lower source code.
    groups = cover.reshape(SIZE, 3, SIZE, 3)
    classes = np.unique(cover)
    votes = np.stack([(groups == c).sum((1, 3)) for c in classes])
    return classes[np.argmax(votes, axis=0)].astype("u1")


def build_site(name, center, rgb, cover, height, folder):
    bbox = extent(*center)
    fine = crop(rgb, bbox, SIZE * 3, Resampling.bilinear).astype(np.float32)
    land = crop(cover, bbox, SIZE * 3, Resampling.nearest)[0]
    z = crop(height, bbox, SIZE, Resampling.bilinear)[0].astype("<i2")
    assert z.min() > -150 and z.max() < 2000
    assert np.all(np.isin(land, [10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100]))
    assert np.all(fine.sum(0) > 0)
    red, green, _, nir = fine.reshape(4, SIZE, 3, SIZE, 3).mean(axis=(2, 4))
    vegetation = index(nir, red)
    water = index(green, nir)
    modes = majority(land)
    raw = z.tobytes() + modes.tobytes() + vegetation.tobytes() + water.tobytes()
    (folder / (name + ".bin")).write_bytes(raw)
    # Display transform only. Scientific indices above use unstretched band samples.
    reflectance = (
        np.maximum(0, fine[:3] - np.array([115, 125, 160])[:, None, None]) / 2700
    )
    srgb = np.clip(reflectance, 0, 1) ** 0.61
    srgb = np.clip((srgb - 0.36) * 1.22 + 0.36, 0, 1)
    rgb8 = np.rint(srgb * 255).astype("u1")
    for step, suffix in [(1, ""), (6, "-sm")]:
        layer = (
            rgb8
            if step == 1
            else np.rint(rgb8.reshape(3, 200, 6, 200, 6).mean((2, 4))).astype("u1")
        )
        with rasterio.open(
            folder / (name + suffix + ".jpg"),
            "w",
            driver="JPEG",
            count=3,
            width=layer.shape[2],
            height=layer.shape[1],
            dtype="uint8",
            quality=91,
        ) as dst:
            dst.write(layer)
    print(
        name,
        "elevation",
        int(z.min()),
        int(z.max()),
        "m; classes",
        np.unique(modes),
        "water NDWI (median)",
        float(np.median(water[modes == 80])) / 100,
        flush=True,
    )
    return {
        "bounds": bbox,
        "grid": SIZE,
        "cell": CELL,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output", type=Path)
    p.add_argument("--rgb", default=RGB)
    p.add_argument("--cover", default=COVER)
    p.add_argument("--height")
    args = p.parse_args()
    folder = args.output
    folder.mkdir(parents=True, exist_ok=True)
    if any(folder.iterdir()):
        raise SystemExit("Provide an empty output directory")
    with (
        TemporaryDirectory() as temp,
        rasterio.Env(
            GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
            GDAL_HTTP_TIMEOUT="240",
            GDAL_HTTP_MAX_RETRY="2",
            GDAL_HTTP_RETRY_DELAY="3",
        ),
    ):
        hgt = args.height or str(Path(temp) / "N37E127.hgt")
        if not args.height:
            with urlopen(HEIGHT, timeout=180) as r:
                Path(hgt).write_bytes(gzip.decompress(r.read(20_000_000)))
        with (
            rasterio.open(args.rgb) as rgb,
            rasterio.open(args.cover) as cover,
            rasterio.open(hgt) as height,
        ):
            meta = {
                name: build_site(name, center, rgb, cover, height, folder)
                for name, center in SITES.items()
            }
    (folder / "scenes.json").write_text(
        json.dumps(meta, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
