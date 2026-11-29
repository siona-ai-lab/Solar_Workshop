"""Compare le lot tuilé à une lecture indépendante de l'archive swisstopo."""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
from uuid import UUID

import fiona
from shapely.geometry import MultiPoint, Polygon, box


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_batch(root, index):
    objects = {}
    membership = defaultdict(set)
    cells = {}
    for tile in index["tiles"]:
        raw = (root / tile["file"]).read_bytes()
        require(hashlib.sha256(raw).hexdigest() == tile["sha256"] and len(raw) == tile["bytes"],
                f"Fichier altéré : {tile['file']}")
        data = json.loads(raw)
        key = tile["id"]
        require(data["id"] == key and data["bounds"] == tile["bounds"] and key not in cells and
                data["format"] == index["format"] and data["sourceSha256"] == index["source"]["sha256"] and
                data["sourceItem"] == index["source"]["item"] and data["unitsPerMeter"] == index["unitsPerMeter"]
                and len(data["buildings"]) == tile["objects"], f"En-tête incohérent : {key}")
        cells[key] = box(*tile["bounds"])
        for obj in data["buildings"]:
            uid = obj["id"]
            require(objects.setdefault(uid, obj) == obj and key not in membership[uid],
                    f"Copies divergentes ou répétées : {uid}")
            membership[uid].add(key)
    west, south, east, north = index["bounds"]
    step = index["tileSizeM"]
    require({(e, n, e + step, n + step) for e in range(west, east, step) for n in range(south, north, step)}
            == {c.bounds for c in cells.values()}, "Grille incomplète.")
    for uid, obj in objects.items():
        bounds = box(*obj["bbox"])
        require(membership[uid] == {k for k, cell in cells.items() if bounds.intersects(cell)},
                f"Objet manquant ou inattendu à la frontière : {uid}")
        for poly in obj["outlineXY"]:
            require(Polygon(poly[0], poly[1:]).is_valid, f"Contour invalide : {uid}")
    require(len(objects) == index["uniqueObjects"], "Nombre d'objets incohérent.")
    return objects


def compare(index_path, archive):
    index = json.loads(index_path.read_text(encoding="utf-8"))
    with archive.open("rb") as stream:
        require(hashlib.file_digest(stream, "sha256").hexdigest() == index["source"]["sha256"],
                "Archive différente de celle du manifeste.")
    objects = read_batch(index_path.parent, index)
    selected = set()
    totals = Counter()
    expected_counts = Counter()
    offset = Counter()
    area = box(*index["bounds"])
    max_error = 0
    scale = index["unitsPerMeter"]
    for uid, obj in objects.items():
        for kind, faces in obj["faces"].items():
            expected_counts[uid, kind] = len(faces)
    for layer in ["Floor", "Wall", "Roof"]:
        kind = layer.lower()
        # Balayage de la source entière. Le contrôle de sélection utilise la projection
        # de chaque triangle (qui peut être une ligne pour une façade verticale).
        with fiona.open("zip://" + str(archive.resolve()), layer=layer) as dataset:
            for feat in dataset:
                raw_id = feat.properties["UUID"]
                uid = str(UUID(raw_id)) if raw_id else f"record:{layer}:{feat.id}"
                near = box(*fiona.bounds(feat)).intersects(area)
                if not near and uid not in objects:
                    continue
                geom = feat.geometry
                polygons = geom.coordinates if geom.type == "MultiPolygon" else [geom.coordinates]
                obj = objects.get(uid)
                for polygon in polygons:
                    ring = polygon[0]
                    require(len(polygon) == 1 and len(ring) == 4 and ring[0] == ring[-1],
                            f"Face source inattendue : {uid}")
                    if near and uid not in selected and MultiPoint([p[:2] for p in ring]).convex_hull.intersects(area):
                        selected.add(uid)
                    if obj is None:
                        continue
                    tri = obj["faces"][kind][offset[uid, kind]]
                    require(len(tri) == 3, f"Face exportée invalide : {uid}")
                    for source, i in zip(ring, tri):
                        require(0 <= i < len(obj["vertices"]), f"Indice invalide : {uid}")
                        decoded = [v / scale + o for v, o in zip(obj["vertices"][i], obj["origin"])]
                        max_error = max(max_error, *(abs(s - d) for s, d in zip(source, decoded)))
                    offset[uid, kind] += 1
                    totals[kind] += 1
    require(selected == set(objects), f"Sélection différente : {selected.symmetric_difference(objects)}")
    require(offset == expected_counts and totals == index["triangleCounts"], "Faces manquantes ou en trop.")
    require(max_error <= 0.5 / scale + 1e-8, f"Écart de coordonnées trop grand : {max_error} m.")
    print(f"{len(objects)} objets, {sum(totals.values())} triangles, écart XYZ maximal par axe {max_error:.9f} m.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index", type=Path)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    compare(args.index, args.archive)
