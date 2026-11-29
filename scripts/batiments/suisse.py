"""Conversion nationale reprenable, un dossier par source officielle."""
import argparse
import gzip
import hashlib
import json
import math
import os
import shutil
import sys
import traceback
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID
from zipfile import ZipFile

import fiona

from catalogue import download
from indexer import indexer
from preparer import CELL, CREDIT, FORMAT, LAYERS, SCALE, add_record, archive_info, encode, write_json


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def convert(job):
    item, root = job
    try:
        asset = next(iter(item["assets"].values()))
        identity = asset["checksum:multihash"][4:].lower()
        folder = item["id"] + "-" + identity[:12]
        target = root / folder
        if target.exists():
            meta = json.loads((target / "index.json").read_text())
            if meta["source"]["sha256"] != identity or any(
                    digest(target / t["file"]) != t["sha256"] for t in meta["tiles"]):
                raise ValueError("Lot existant incohérent : " + folder)
            return folder, None
        if shutil.disk_usage(root).free < 4_000_000_000:
            raise OSError("Moins de 4 Go disponibles")
        with TemporaryDirectory(dir=root) as tmp:
            tmp = Path(tmp)
            archive = tmp / "source.gdb.zip"
            download(asset["href"], archive)
            source = archive_info(item, archive)
            with ZipFile(archive) as zipped:
                roots = {name.split("/")[0] for name in zipped.namelist() if ".gdb/" in name}
            if len(roots) != 1:
                raise ValueError("FileGDB non identifiable")
            uri = "zip://" + str(archive.resolve()) + "!" + roots.pop()
            layers = set(fiona.listlayers(uri))
            if not layers.intersection(LAYERS) or layers.difference({*LAYERS,"Roof_solid","Building_solid"}):
                raise ValueError(f"Schéma inconnu : {layers}")
            objects = {}
            for layer in LAYERS:
                if layer not in layers:
                    continue
                with fiona.open(uri, layer=layer) as features:
                    if features.crs.to_epsg() != 2056:
                        raise ValueError("CRS inattendu")
                    for f in features:
                        uid = f.properties["UUID"]
                        try:
                            key = str(UUID(uid)) if uid else f"record:{layer}:{f.id}"
                        except ValueError:
                            key = "source:" + uid
                        add_record(objects, key, layer, f)
            cells = {}
            for key in sorted(tuple(objects)):
                obj = encode(objects.pop(key))
                w,s,e,n = obj["bbox"]
                for x in range(math.ceil(w/CELL)-1, math.floor(e/CELL)+1):
                    for y in range(math.ceil(s/CELL)-1, math.floor(n/CELL)+1):
                        cells.setdefault((x*CELL,y*CELL), []).append(obj)
            out = tmp / "lot"
            out.mkdir()
            tiles = []
            for (x,y), members in sorted(cells.items()):
                name = f"{x}_{y}.json.gz"
                tile = {"format":FORMAT,"credit":CREDIT,"sourceItem":item["id"],"sourceSha256":identity,
                        "unitsPerMeter":SCALE,"bounds":[x,y,x+CELL,y+CELL],"id":f"{x}_{y}","buildings":members}
                packed = gzip.compress(json.dumps(tile, separators=(",",":"),allow_nan=False).encode(),compresslevel=5,mtime=0)
                (out/name).write_bytes(packed)
                tiles.append({"id":tile["id"],"file":name,"sha256":hashlib.sha256(packed).hexdigest()})
            write_json(out/"index.json", {"source":source,"geometryWGS84":item["geometry"],"tiles":tiles})
            out.rename(target)
        return folder, None
    except Exception:
        return item["id"], traceback.format_exc()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalogue",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--jobs",type=int,default=2,choices=range(1,5))
    args=parser.parse_args()
    items=json.loads(args.catalogue.read_text())
    # Sion en premier pour contrôler le raccord avec le pilote.
    items.sort(key=lambda i:(not i["id"].endswith("1306-12"), i["id"]))
    root=args.output.resolve()
    root.mkdir(parents=True,exist_ok=True)
    def status(done, errors):
        tmp=root/"status.tmp"
        write_json(tmp,{"expected":len(items),"converted":done,"complete":done==len(items) and not errors,
                        "catalogueSha256":digest(args.catalogue),"errors":errors})
        os.replace(tmp,root/"status.json")
    errors={}
    done=0
    status(done,errors)
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        for folder,error in pool.map(convert, ((i,root) for i in items)):
            if error:
                errors[folder]=error.splitlines()[-1]
                print(folder,error,file=sys.stderr,flush=True)
            else:
                done+=1
            status(done,errors)
    indexer(args.catalogue, root)
    return bool(errors)


if __name__=="__main__":
    sys.exit(main())
