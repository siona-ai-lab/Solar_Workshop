"""Inventaire des dernières FileGDB tuilées de swissBUILDINGS3D."""
import argparse
import json
import re
import subprocess
from pathlib import Path

COLLECTION = "ch.swisstopo.swissbuildings3d_3_0"
BASE = "https://data.geo.admin.ch/"


def download(url, destination=None):
    if not url.startswith(BASE):
        raise ValueError("URL extérieure au catalogue officiel")
    command = ["curl", "--fail", "--silent", "--show-error", "--location", "--retry", "3",
               "--max-time", "600", url]
    if destination:
        subprocess.run(command + ["--output", str(destination)], check=True)
    else:
        return subprocess.check_output(command)


def catalogue():
    next_url = BASE + "api/stac/v1/collections/" + COLLECTION + "/items?limit=100"
    latest = {}
    seen = set()
    while next_url:
        if next_url in seen:
            raise ValueError("Pagination STAC cyclique")
        seen.add(next_url)
        page = json.loads(download(next_url))
        for item in page["features"]:
            assets = {k: v for k, v in item["assets"].items()
                      if k.endswith("_2056_5728.gdb.zip") and v.get("geoadmin:variant") == "tiled"}
            if not assets:
                if any(v.get("geoadmin:variant") == "tiled" for v in item["assets"].values()):
                    raise ValueError(f"Archive attendue absente : {item['id']}")
                continue
            match = re.fullmatch(r"swissbuildings3d_3_0_(\d{4})_(\d{4}-\d{2})", item["id"])
            if not match or len(assets) != 1:
                raise ValueError(item["id"])
            year, tile = match.groups()
            asset = next(iter(assets.values()))
            asset["checksum:multihash"] = asset["file:checksum"]
            if tile not in latest or item["id"] > latest[tile]["id"]:
                latest[tile] = {k: item[k] for k in ("id","collection","geometry","properties")}
                latest[tile]["assets"] = assets
        next_url = next((link["href"] for link in page["links"] if link["rel"] == "next"), None)
    if not latest:
        raise ValueError("Catalogue vide")
    return [latest[k] for k in sorted(latest)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    path = parser.parse_args().output
    result = catalogue()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    tmp.replace(path)
    print(len(result), "sources")
