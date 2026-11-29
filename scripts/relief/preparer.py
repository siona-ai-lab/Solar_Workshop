"""Prepare the local LV95 terrain catalogue without retaining source archives."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import ssl
import time
from threading import Lock
from urllib.request import urlopen

import certifi
import numpy as np
import rasterio
from rasterio._err import CPLE_BaseError
from rasterio.io import MemoryFile
from rasterio.windows import Window, from_bounds


STAC = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo."
NODATA = -32768
TLS = ssl.create_default_context(cafile=certifi.where())


def fetch(url):
    for attempt in range(3):
        try:
            with urlopen(url, timeout=40, context=TLS) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def page(url):
    result = json.loads(fetch(url))
    next_url = next((link["href"] for link in result["links"] if link["rel"] == "next"), None)
    return result["features"], next_url


def items(product):
    url = STAC + product + "/items?limit=1000"
    while url:
        features, url = page(url)
        yield from features


def add_features(entries, features):
    for feature in features:
        match = re.fullmatch(r"swissalti3d_(\d{4})_(\d+)-(\d+)", feature["id"])
        if not match:
            continue
        year, e, n = match.groups()
        key = e + "_" + n
        for name, asset in feature["assets"].items():
            if name.endswith("_2_2056_5728.tif") and (key not in entries or year > entries[key][0]):
                entries[key] = [year, asset["href"]]


def national_catalogue(root):
    path = root / "catalogue-near.json"
    if path.exists():
        return json.loads(path.read_text())
    checkpoint = root / "catalogue-near.partial.json"
    state = json.loads(checkpoint.read_text()) if checkpoint.exists() else {
        "next": STAC + "swissalti3d/items?limit=1000",
        "entries": {},
        "pages": 0,
    }
    while state["next"]:
        features, state["next"] = page(state["next"])
        add_features(state["entries"], features)
        state["pages"] += 1
        if state["pages"] % 5 == 0 or not state["next"]:
            atomic(checkpoint, json.dumps(state, separators=(",", ":")).encode())
            print(f"Catalogue: {len(state['entries'])} tuiles ({state['pages']} pages)", flush=True)
    if not state["entries"]:
        raise RuntimeError("SwissALTI3D catalogue is empty")
    atomic(path, json.dumps(state["entries"], sort_keys=True).encode())
    return state["entries"]


def atomic(path, payload):
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(payload)
    os.replace(temp, path)


def save(root, level, key, data, source):
    relative = f"{level}/{key}.bin.gz"
    payload = gzip.compress(data.astype("<i2").tobytes(), compresslevel=3, mtime=0)
    atomic(root / relative, payload)
    return {"file": relative, "digest": hashlib.sha256(payload).hexdigest(), "source": source}


def available(root, entry, source):
    return (entry.get("source") == source and (root / entry["file"]).is_file()
            and (root / entry["file"]).stat().st_size > 0)


def near(root, key, url):
    x, y = (int(v) * 1000 for v in key.split("_"))
    with MemoryFile(fetch(url)) as memory, memory.open() as dataset:
        if (dataset.crs.to_epsg() != 2056 or dataset.res != (2, 2)
                or dataset.shape != (500, 500) or tuple(dataset.bounds) != (x, y, x + 1000, y + 1000)):
            raise ValueError(f"Unexpected grid for {url}: {dataset.crs}, {dataset.bounds}, {dataset.res}")
        south_first = dataset.read(1, masked=True)[::-1]
        valid = (~np.ma.getmaskarray(south_first) & np.isfinite(south_first.data)
                 & (south_first.data >= -500) & (south_first.data <= 9000))
        values = np.full(south_first.shape, NODATA, dtype=np.int16)
        values[valid] = np.rint(south_first.data[valid] * 4)
    return save(root, "near", key, values, url)


def read_regional_window(url, x, y):
    # A failed COG read can leave a GDAL handle in an error state. Reopen it
    # for each attempt and close it before publishing the converted tile.
    config = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=3,
                  GDAL_HTTP_RETRY_DELAY=2, GDAL_HTTP_TIMEOUT=60, CURL_CA_BUNDLE=certifi.where())
    with rasterio.Env(**config), rasterio.open(url) as dataset:
        if dataset.crs.to_epsg() != 2056 or dataset.res != (10, 10):
            raise ValueError("Unexpected swissALTIRegio reference grid")
        e, n = x * 20000, y * 20000
        window = from_bounds(e, n, e + 20000, n + 20000, dataset.transform)
        if window.width != 2000 or window.height != 2000:
            raise ValueError("Unexpected regional window")
        # COG cells can be half a step off the output grid. Include both
        # neighbours on the shared boundaries in the elevation bounds.
        window = Window(math.floor(window.col_off) - 1, math.floor(window.row_off) - 1, 2002, 2002)
        return dataset.read(1, window=window, boundless=True, masked=True)[::-1]


def regional(root, url, bounds, previous):
    failures = []
    for x in range(math.floor(bounds[0] / 20000), math.ceil(bounds[2] / 20000)):
        for y in range(math.floor(bounds[1] / 20000), math.ceil(bounds[3] / 20000)):
            key = f"{x}_{y}"
            if available(root, previous.get(key, {}), url):
                continue
            for attempt in range(3):
                try:
                    raster = read_regional_window(url, x, y)
                    break
                except (OSError, rasterio.errors.RasterioError, CPLE_BaseError) as error:
                    print(f"Région {key}, lecture {attempt + 1}/3 : {error}", flush=True)
                    if attempt < 2:
                        time.sleep(2 ** attempt)
            else:
                failures.append(key)
                continue
            raster = raster.astype("float32").filled(np.nan)
            windows = np.lib.stride_tricks.sliding_window_view(raster, (12, 12))[::10, ::10]
            complete = np.isfinite(windows).all(axis=(2, 3))
            minimum = np.floor(np.where(np.isfinite(windows), windows, np.inf).min(axis=(2, 3)))
            maximum = np.ceil(np.where(np.isfinite(windows), windows, -np.inf).max(axis=(2, 3)))
            # Working margin includes foreign height datum uncertainty.
            uncertainty = 15
            valid = complete & (minimum >= -500) & (maximum <= 9000)
            low = np.where(valid, minimum - uncertainty, NODATA)
            high = np.where(valid, maximum + uncertainty, NODATA)
            yield key, save(root, "far", key, np.stack([low, high], axis=-1), url)
    if failures:
        raise RuntimeError("Tuiles régionales à reprendre : " + ", ".join(failures))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(".local-data/relief"))
    parser.add_argument("--jobs", type=int, default=8)
    parser.add_argument("--bounds", nargs=4, type=int, help="Select a verification region in LV95")
    parser.add_argument("--near-catalogue", type=Path, help="Use a saved swissALTI3D STAC FeatureCollection")
    parser.add_argument("--layer", choices=("near", "far", "both"), default="both")
    args = parser.parse_args()
    root = args.output
    for level in ("near", "far"):
        (root / level).mkdir(parents=True, exist_ok=True)
    path = root / "index.json"
    state = json.loads(path.read_text()) if path.exists() else {
        "format": "siona-relief/1", "near": {}, "far": {}}

    lock = Lock()

    def commit():
        layers = {k: state[k] for k in ("near", "far")}
        content = json.dumps(layers, sort_keys=True, separators=(",", ":")).encode()
        state["edition"] = "swisstopo-" + hashlib.sha256(content).hexdigest()[:16]
        atomic(path, json.dumps(state, sort_keys=True, separators=(",", ":")).encode())

    def prepare_near():
        failures = 0
        if args.near_catalogue:
            entries = {}
            add_features(entries, json.loads(args.near_catalogue.read_text())["features"])
        else:
            entries = national_catalogue(root)
        if args.bounds:
            xmin, ymin, xmax, ymax = args.bounds
            entries = {key: entry for key, entry in entries.items()
                       if xmin // 1000 <= int(key.split("_")[0]) < math.ceil(xmax / 1000)
                       and ymin // 1000 <= int(key.split("_")[1]) < math.ceil(ymax / 1000)}
        todo = [(key, url) for key, (_, url) in entries.items()
                if not available(root, state["near"].get(key, {}), url)]
        print(f"Tuiles à 2 m: {len(todo)} à convertir sur {len(entries)}", flush=True)
        with ThreadPoolExecutor(max_workers=args.jobs) as pool:
            for start in range(0, len(todo), 100):
                if shutil.disk_usage(root).free < 3 * 1024 ** 3:
                    raise RuntimeError("Less than 3 GiB of disk space available")
                jobs = {pool.submit(near, root, key, url): key for key, url in todo[start:start + 100]}
                converted = {}
                for job in as_completed(jobs):
                    key = jobs[job]
                    try:
                        converted[key] = job.result()
                    except Exception as error:
                        failures += 1
                        print(f"Tuile {key}: {error}", flush=True)
                with lock:
                    state["near"].update(converted)
                    commit()
                print(f"Tuiles à 2 m sur disque: {len(state['near'])}", flush=True)
        if failures:
            raise RuntimeError(f"{failures} SwissALTI3D tile(s) failed")

    def prepare_far():
        feature = next(feature for feature in items("swissaltiregio") if feature["id"] == "swissaltiregio")
        url = next(asset["href"] for name, asset in feature["assets"].items() if name.endswith(".tif"))
        bounds = args.bounds or (2370000, 970000, 2940000, 1400000)
        for key, entry in regional(root, url, bounds, state["far"]):
            with lock:
                state["far"][key] = entry
                commit()
            print(f"Tuile régionale {key}", flush=True)
    layers = {"near": prepare_near, "far": prepare_far}
    selected = layers.values() if args.layer == "both" else [layers[args.layer]]
    with ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(prepare) for prepare in selected]
        errors = []
        for task in as_completed(tasks):
            try:
                task.result()
            except Exception as error:
                errors.append(str(error))
                print(f"Préparation incomplète : {error}", flush=True)
    commit()
    if errors:
        raise RuntimeError(" / ".join(errors))


if __name__ == "__main__":
    main()
