"""Build the static 3D directory. Requires pyproj and Shapely 2; no network."""

import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

from pyproj import Transformer
from shapely import LineString, Polygon, union_all

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent / "web/resort/routes.json"
UTM = Transformer.from_crs(4326, 32613, always_xy=True)

# Explicit aliases, not fuzzy matching. The resort map labels the adjacent
# Snowbird branches by 6-Chair collectively and lists Freeway Terrain Park.
ALIASES = {
    "Peak 8 SuperConnect Lower": "Peak 8 SuperConnect",
    "Peak 8 SuperConnect Upper": "Peak 8 SuperConnect",
    "Freeway Terrain Park & Pipe": "Freeway Terrain Park",
    **{f"{part} Snowbird": "Snowbirds" for part in ("East", "Middle", "West")},
}
HIKES = {"Breathless Bootpack": 6, "Peak 6 Hike-To-Terrain": 6,
         "Peak 8 Hike to Terrain": 8, "Peak 9 Hike to Terrain": 9}


def key(name):
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFD", name).lower())


def layer(name):
    return json.loads((ROOT / f"raw/{name}.geojson").read_text())


def project(point):
    x, y = UTM.transform(*point[:2])
    return [round(x, 2), round(y, 2), point[2]]


def build():
    directory = json.loads((ROOT / "official/breckenridge.json").read_text())
    records, lookup, geometry = [], {}, {}

    def register(kind, rec):
        uid = f"{kind}-{rec['id']}"
        index = kind, key(rec["name"])
        assert index not in lookup and uid not in geometry
        feat = {"difficulty": "Unknown", **rec, "id": uid, "kind": kind,
                "peak": int(rec["peak"]), "lines": [], "polygons": [],
                "length": 0, "low": None, "high": None, "extra": False}
        records.append(feat)
        lookup[index] = feat
        geometry[uid] = []

    for trail in directory["trails"]:
        register("gate" if re.search(r"\bGate\b", trail["name"]) else "trail", trail)
    for lift in directory["lifts"]:
        register("lift", lift)
    for name, peak in HIKES.items():
        register("hike", {"id": key(name), "name": name, "area": f"Peak {peak}",
                          "peak": peak, "type": "Hike"})

    data = layer("runs")
    lift_names = {}
    for src, kind in [("runs", "trail"), ("extra-runs", "trail"), ("areas", "trail"),
                      ("extra-areas", "trail"), ("lifts", "lift"), ("hikes", "hike")]:
        for feature in (data if src == "runs" else layer(src))["features"]:
            props = feature["properties"]
            name = props.get("name")
            if not name:
                continue
            matched = lookup.get((kind, key(ALIASES.get(name, name))))
            if matched is None:
                continue
            if kind == "lift":
                lift_names[props["id"]] = matched["name"]
            matched["extra"] |= bool(props.get("spatialMatchOnly"))
            shape = feature["geometry"]
            coords = shape["coordinates"]
            if shape["type"] == "Polygon":
                assert len(coords) == 1, "Schema only accepts single exterior rings"
                obj = Polygon(list(map(project, coords[0])))
            else:
                assert shape["type"] == "LineString"
                obj = LineString(list(map(project, coords)))
            assert obj.is_valid and obj.has_z
            geometry[matched["id"]].append(obj)

    for feat in records:
        lines, heights = [], []
        down = feat["kind"] == "trail"
        for obj in geometry[feat["id"]]:
            poly = isinstance(obj, Polygon)
            heights.extend(p[2] for p in (obj.exterior if poly else obj).coords)
            simple = obj.simplify(1.0, preserve_topology=True)
            if poly:
                feat["polygons"].append(list(simple.exterior.coords))
            else:
                lines.append(obj)
                points = list(simple.coords)
                if (points[0][2] < points[-1][2]) == down:
                    points.reverse()
                feat["lines"].append(points)
        if heights:
            feat["low"], feat["high"] = min(heights), max(heights)
        if lines:
            # Union in XY only measures unique edges, never bridging gaps or
            # discarding any original branch from the displayed line arrays.
            feat["length"] = round(union_all(lines).length, 1)
            feat["lines"].sort(key=lambda path: path[0][2], reverse=down)

    stations = []
    for station in layer("station-points")["features"]:
        props = station["properties"]
        lift = lift_names.get(props["liftId"])
        if lift:
            label = props.get("name") or f"{lift} ({props['position']})"
            stations.append({"name": label, "liftName": lift,
                             "point": project(station["geometry"]["coordinates"])})

    output = {"attribution": data["attribution"] + "; directory: Breckenridge Ski Resort",
              "license": data["license"], "features": records, "stations": stations}
    OUT.write_text(json.dumps(output, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
    print(len(records), "features,", len(stations), "stations,", OUT.stat().st_size, "bytes")
    print(Counter((r["kind"], "line" if r["lines"] else "polygon" if r["polygons"]
                   else "unmapped") for r in records))
    print("No match (excluding gates):", [r["name"] for r in records if
          r["kind"] != "gate" and r["low"] is None])


if __name__ == "__main__":
    build()
