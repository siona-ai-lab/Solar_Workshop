"""Index spatial par blocs de 10 km pour les fragments nationaux de 500 m."""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

from fiona.transform import transform
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

from preparer import CELL, write_json


def indexer(catalogue, root):
    items = json.loads(catalogue.read_text())
    regions = defaultdict(list)
    fragments = defaultdict(list)
    missing = []
    for item in items:
        asset = next(iter(item["assets"].values()))
        sha = asset["checksum:multihash"][4:].lower()
        folder = item["id"] + "-" + sha[:12]
        manifest = root / folder / "index.json"
        if not manifest.exists():
            missing.append(item["id"])
            continue
        data = json.loads(manifest.read_text())
        if data["source"]["sha256"] != sha:
            raise ValueError("Source incohérente : " + folder)
        for tile in data["tiles"]:
            fragments[tile["id"]].append([folder + "/" + tile["file"], tile["sha256"]])
        ring = item["geometry"]["coordinates"][0]
        east, north = transform("EPSG:4326","EPSG:2056",*[list(col) for col in zip(*ring)])
        # Les angles du découpage officiel sont métriques. En revenant du
        # polygone STAC arrondi en degrés, éliminer uniquement le bruit
        # centimétrique qui créerait une fissure entre deux feuilles jointives.
        def snap(v):
            return round(v) if abs(v-round(v)) <= 0.02 else v
        region = Polygon([(snap(e),snap(n)) for e,n in zip(east,north)])
        w,s,e,n = [int(v) for v in region.bounds]
        for x in range(w//10000,e//10000+1):
            for y in range(s//10000,n//10000+1):
                regions[x,y].append(region)

    blocks = defaultdict(dict)
    for key, paths in fragments.items():
        x,y = map(int,key.split("_"))
        blocks[x//10000,y//10000][key] = {"parts":paths, "covered":False}
    if not missing:
        for (bx,by), polygons in regions.items():
            union = unary_union(polygons)
            block = blocks[bx,by]
            for x in range(bx*10000,(bx+1)*10000,CELL):
                for y in range(by*10000,(by+1)*10000,CELL):
                    if union.covers(box(x,y,x+CELL,y+CELL)):
                        block.setdefault(f"{x}_{y}",{"parts":[]})["covered"]=True
    result = {}
    with TemporaryDirectory(dir=root) as d:
        for (x,y), cells in sorted(blocks.items()):
            block = Path(d)/"block.json"
            write_json(block,cells)
            name=f"block_{x}_{y}_"+hashlib.sha256(block.read_bytes()).hexdigest()[:16]+".json"
            block.replace(root/name)
            result[f"{x}_{y}"]=name
        path=Path(d)/"index.json"
        write_json(path,{"format":"siona-buildings-national/1","expected":len(items),
                         "converted":len(items)-len(missing),"missing":missing,"blocks":result})
        path.replace(root/"index.json")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalogue",type=Path)
    parser.add_argument("root",type=Path)
    args=parser.parse_args()
    indexer(args.catalogue,args.root)
