"""Prépare un secteur d'une tuile swissBUILDINGS3D 3.0 Beta (éléments séparés)."""

import argparse
import hashlib
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID
from zipfile import ZipFile

import fiona
from fiona.transform import transform
from shapely import constrained_delaunay_triangles
from shapely.geometry import Polygon, shape
from shapely.ops import unary_union

COLLECTION = "ch.swisstopo.swissbuildings3d_3_0"
LAYERS = {"Roof": "roof", "Wall": "wall", "Floor": "floor"}
CELL = 500  # mètres LV95
SCALE = 10_000  # unités entières par mètre, y compris pour les altitudes NF02
FORMAT = "siona-buildings-3d/1"
CREDIT = "©swisstopo"


def archive_info(item, archive):
    if item["collection"] != COLLECTION:
        raise ValueError("Collection STAC inattendue.")
    assets = [a for name, a in item["assets"].items()
              if name.endswith("_2056_5728.gdb.zip") and a.get("geoadmin:variant") == "tiled"]
    if len(assets) != 1:
        raise ValueError("Une archive tuilée FileGDB MN95/NF02 est nécessaire.")
    asset = assets[0]
    with archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if asset["checksum:multihash"].lower() != "1220" + digest:
        raise ValueError("L'archive ne correspond pas au SHA-256 de la fiche STAC.")
    return {"collection": COLLECTION, "item": item["id"], "datetime": item["properties"]["datetime"],
            "assetUpdated": asset["updated"], "url": asset["href"], "sha256": digest}


def check_extent(bounds, item):
    west, south, east, north = bounds
    if west >= east or south >= north or any(x % CELL for x in bounds):
        raise ValueError("Choisir des bornes croissantes alignées sur 500 m en MN95.")
    xs, ys = transform("EPSG:2056", "EPSG:4326", [west, east, east, west], [south, south, north, north])
    if not shape(item["geometry"]).covers(Polygon(zip(xs, ys))):
        raise ValueError("Le secteur demandé déborde de l'emprise de la tuile source.")


def triangle_points(geometry):
    if geometry is None or geometry.type not in {"MultiPolygon", "Polygon"}:
        raise ValueError("Géométrie 3D absente ou non polygonale.")
    polygons = geometry.coordinates if geometry.type == "MultiPolygon" else [geometry.coordinates]
    if not polygons:
        raise ValueError("Géométrie vide.")
    for polygon in polygons:
        rings = []
        for ring in polygon:
            if len(ring) < 4 or ring[0] != ring[-1]:
                raise ValueError("Anneau de face ouvert ou incomplet")
            if any(len(p) != 3 or not all(math.isfinite(v) for v in p) for p in ring):
                raise ValueError("Coordonnée XYZ absente ou invalide.")
            rings.append([tuple(round(v * SCALE) for v in p) for p in ring])
        if len(rings) == 1 and len(rings[0]) == 4:
            yield tuple(rings[0][:3])
            continue
        # Choisir le plan où la face a la plus grande aire projetée, y compris
        # pour les façades verticales. Conserver les trous et les XYZ d'origine.
        outer = rings[0]
        def signed_area(axes):
            i,j = axes
            return sum(a[i]*b[j]-a[j]*b[i] for a,b in zip(outer,outer[1:]))
        axes = max([(0,1),(1,2),(2,0)],key=lambda pair: abs(signed_area(pair)))
        i,j = axes
        vertices = {}
        for ring in rings:
            for p in ring:
                if vertices.setdefault((p[i],p[j]),p) != p:
                    raise ValueError("Projection non univoque de la face")
        flat = [[(p[i],p[j]) for p in ring] for ring in rings]
        face = Polygon(flat[0],flat[1:])
        if not face.is_valid or not face.area:
            raise ValueError("Face non triangulable")
        triangles = constrained_delaunay_triangles(face).geoms
        if not unary_union(triangles).equals(face):
            raise ValueError("La triangulation ne restitue pas la face")
        for tri in triangles:
            pts = [vertices[xy] for xy in list(tri.exterior.coords)[:3]]
            if tri.exterior.is_ccw != (signed_area(axes)>0):
                pts.reverse()
            yield tuple(pts)


def add_record(buildings, key, layer, feature):
    props = feature.properties
    obj = buildings.setdefault(key, {"id": key, "records": [], "surfaces": {}})
    obj["records"].append({"layer": layer, "fid": int(feature.id),
                           "sourceYear": props["HERKUNFT_JAHR"], "egid": props["EGID"]})
    obj["surfaces"].setdefault(LAYERS[layer], []).extend(triangle_points(feature.geometry))


def read_buildings(database, area):
    # Première passe spatiale toutes couches confondues, y compris les toits en débord.
    # La seconde relit toutes les faces des objets retenus, même hors de la sélection.
    candidates = set()
    buildings = {}
    for layer in LAYERS:
        with fiona.open(database, layer=layer) as dataset:
            if dataset.crs.to_epsg() != 2056:
                raise ValueError(f"Référentiel inattendu dans {layer}.")
            for feature in dataset.filter(bbox=area):
                key = feature.properties["UUID"]
                if key is None:
                    # Sans UUID, on conserve cette seule géométrie sans inventer de liaison.
                    add_record(buildings, f"record:{layer}:{feature.id}", layer, feature)
                else:
                    candidates.add(key)

    # Conserver les UUID littéraux pour le filtre FileGDB. La forme canonique est
    # utilisée ensuite dans les fichiers portables et ne dépend pas du FID local.
    keys = sorted(candidates)
    for start in range(0, len(keys), 100):
        batch = keys[start:start + 100]
        for key in batch:
            UUID(key)  # contrôler le format avant d'utiliser les valeurs dans le filtre
        where = "UUID IN (" + ",".join("'" + key + "'" for key in batch) + ")"
        for layer in LAYERS:
            with fiona.open(database, layer=layer) as dataset:
                for feature in dataset.filter(where=where):
                    add_record(buildings, str(UUID(feature.properties["UUID"])), layer, feature)
    if not {str(UUID(key)) for key in keys}.issubset(buildings):
        raise ValueError("Une géométrie sélectionnée n'a pas été relue.")
    return buildings


def outline(triangles):
    # Union en projection XY uniquement pour la carte. Les faces XYZ restent intactes.
    faces = [Polygon([(p[0], p[1]) for p in tri]) for tri in triangles]
    merged = unary_union([face for face in faces if face.area > 0])
    if merged.is_empty:
        return []
    polygons = merged.geoms if merged.geom_type == "MultiPolygon" else [merged]
    if any(p.geom_type != "Polygon" for p in polygons):
        raise ValueError("Le contour projeté n'est pas polygonal.")
    return [[[list(p) for p in ring.coords] for ring in [poly.exterior, *poly.interiors]]
            for poly in polygons]


def encode(obj):
    surfaces = obj["surfaces"]
    # Origine propre à l'objet : ses copies dans deux tuiles sont identiques.
    points = sorted({p for triangles in surfaces.values() for tri in triangles for p in tri})
    origin = [min(p[i] for p in points) // SCALE for i in range(3)]
    vertices = [[p[i] - origin[i] * SCALE for i in range(3)] for p in points]
    indices = {p: i for i, p in enumerate(points)}
    faces = {k: [[indices[p] for p in tri] for tri in triangles] for k, triangles in surfaces.items()}
    # Le sol modélisé donne l'emprise. À défaut, la projection du toit est
    # identifiée comme telle et ne constitue pas une emprise porteuse confirmée.
    contour_source = next((k for k in ("floor", "roof") if k in surfaces), None)
    contour = outline([[vertices[i] for i in tri] for tri in faces[contour_source]]) if contour_source else []
    bbox = [min(p[0] for p in points) / SCALE, min(p[1] for p in points) / SCALE,
            max(p[0] for p in points) / SCALE, max(p[1] for p in points) / SCALE]
    return {"id": obj["id"], "records": obj["records"], "bbox": bbox, "origin": origin,
            "vertices": vertices, "faces": faces, "outlineFrom": contour_source, "outlineXY": contour}


def intersects(a, b):
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


def write_json(path, obj, pretty=False):
    with path.open("w", encoding="utf-8", newline="\n") as stream:
        json.dump(obj, stream, ensure_ascii=False, allow_nan=False, indent=2 if pretty else None,
                  separators=None if pretty else (",", ":"))
        stream.write("\n")


def publish(directory, area, source, buildings):
    tiles = []
    for west in range(area[0], area[2], CELL):
        for south in range(area[1], area[3], CELL):
            bounds = [west, south, west + CELL, south + CELL]
            members = [obj for obj in buildings if intersects(obj["bbox"], bounds)]
            key = f"{west}_{south}"
            filename = key + ".json"
            write_json(directory / filename, {"format": FORMAT, "id": key, "sourceItem": source["item"],
                       "sourceSha256": source["sha256"], "credit": CREDIT, "bounds": bounds,
                       "unitsPerMeter": SCALE, "buildings": members})
            with (directory / filename).open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            tiles.append({"id": key, "file": filename, "bounds": bounds, "objects": len(members),
                          "bytes": (directory / filename).stat().st_size, "sha256": digest})
    counts = {kind: sum(len(obj["faces"].get(kind, [])) for obj in buildings) for kind in LAYERS.values()}
    manifest = {"format": FORMAT, "credit": CREDIT, "source": source, "horizontalCRS": "EPSG:2056",
                "verticalCRS": "EPSG:5728", "unitsPerMeter": SCALE, "tileSizeM": CELL, "bounds": area,
                "uniqueObjects": len(buildings), "triangleCounts": counts, "tiles": tiles}
    write_json(directory / "index.json", manifest, pretty=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stac", required=True, type=Path, help="Fiche Item STAC de la tuile.")
    parser.add_argument("--archive", required=True, type=Path, help="Archive .gdb.zip de cette fiche.")
    parser.add_argument("--bounds", required=True, nargs=4, type=int, metavar=("E0", "N0", "E1", "N1"))
    parser.add_argument("--output", required=True, type=Path, help="Nouveau dossier pour le lot.")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Le dossier de sortie existe déjà. Choisir un nouveau dossier.")
    item = json.loads(args.stac.read_text(encoding="utf-8"))
    source = archive_info(item, args.archive)
    check_extent(args.bounds, item)
    with TemporaryDirectory() as temp:
        # Seuls les fichiers de la GDB vérifiée sont extraits, sans chemins externes.
        with ZipFile(args.archive) as archive:
            entries = [p for p in map(Path, archive.namelist())
                       if len(p.parts) == 2 and p.parts[0].endswith(".gdb") and p.suffix]
            roots = {p.parts[0] for p in entries}
            if len(roots) != 1:
                raise ValueError("L'archive doit contenir une seule FileGDB.")
            for entry in entries:
                archive.extract(entry.as_posix(), temp)
        objects = read_buildings(Path(temp) / roots.pop(), tuple(args.bounds))
    buildings = [encode(objects[key]) for key in sorted(objects)]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as staging:
        batch = Path(staging) / "lot"
        batch.mkdir()
        publish(batch, args.bounds, source, buildings)
        batch.rename(args.output)
    print(f"{len(buildings)} objets préparés dans {args.output}")


if __name__ == "__main__":
    main()
