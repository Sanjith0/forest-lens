"""Rebuild the small Summit County XY extract. No owner, parcel or address data.
Usage: python geo/structures/footprints.py [local raw FeatureCollection]
"""
import hashlib
import json
from pathlib import Path
from subprocess import check_output
import sys

from shapely import box
from shapely.geometry import shape

HERE = Path(__file__).resolve().parent
LAYER = ("https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/"
         "Building_Footprints_2026/FeatureServer/0")
URL = (LAYER + "/query?geometry=409554%2C4369686%2C410254%2C4370386"
       "&geometryType=esriGeometryEnvelope&inSR=32613&outFields=OBJECTID"
       "&outSR=32613&f=geojson")
CHECKSUM = '2f86345c7f9ff0dfc239e1bee4f832022e859c949aa69fb19bf04548c8ebdcb2'
SITE = box(409554, 4369686, 410254, 4370386)

# Reviewed feature associations, not tenant/occupant names. Public location and
# complex labels only. See README for evidence and limitations.
LABELS = {
    1362: ('The Maggie Kitchen & Tap House', 'base lodge', 'county+resort'),
    15747: ('Maggie Pumphouse', 'utility', 'county'),
    15616: ('QuickSilver SuperChair · base terminal', 'lift terminal', 'resort+imagery'),
    21211: ('Beaver Run', 'lodging', 'county'),
    21253: ('Hotel Alpenrock', 'hotel', 'county+venue'),
    2995: ('Valdoro Mountain Lodge', 'lodging', 'county+venue'),
    3520: ('Gravity Haus Breckenridge', 'hotel', 'county+venue'),
    20607: ("Marriott’s Mountain Valley Lodge", 'lodging', 'venue'),
    21473: ('The Residences at Main Street Station', 'lodging', 'venue'),
    21222: ('Main Street Station', 'mixed use', 'county'),
    18741: ('Der Steiermark', 'mixed use', 'venue'),
    8391: ('Breckenridge Brewery', 'commercial', 'county'),
    922: ('Village at Breckenridge', 'mixed use', 'county+venue'),
    5014: ('Village at Breckenridge', 'lodging', 'county+venue'),
    16108: ('Water House on Main Street · East', 'lodging', 'county+venue'),
    5147: ('Water House on Main Street · West', 'lodging', 'county+venue'),
}
COMPLEXES = {
    'Trails End': [11934], 'Powderhorn': [4779], 'Liftside': [5732],
    'Mountainwood': [4797], 'The Corral at Breckenridge': [8773],
    'Plaza Three': [7770], 'Columbine': [8351], 'Park Avenue Lofts': [6690],
    'Timbernest': [13861], 'Tannhauser': [21311, 6393], 'Tamarisk': [18566],
    'Tannenbaum by the River': [12540, 7590], 'The Lift': [203, 9146, 14582],
    'Woods Manor': [17942, 12066], 'Kings Ridge': [10001], 'Inner Circle': [54],
    'Snowspruce': [6433], 'Snodallion': [16786], 'Snowdrop': [6810],
    'Base 9': [18124], 'Los Pinos': [3100, 7851], 'Miners Candle': [12145],
    'Mother Lode': [6217, 19576, 3283], "Lance’s West": [10655, 1164, 19653],
    'Trappeur Villas': [11133], 'Mill Run': [16113, 17623, 21026, 17771],
    'Spruce Island': [4789], 'Mainridge': [4780],
}
for name, ids in COMPLEXES.items():
    for fid in ids:
        assert fid not in LABELS
        LABELS[fid] = (name, 'condominium', 'county')


def build(raw):
    raw['features'].sort(key=lambda f: f['id'])
    digest = hashlib.sha256(json.dumps(raw, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    if digest != CHECKSUM:
        raise ValueError("County layer changed. Recheck object IDs/associations before rebuilding.")
    assert raw['crs']['properties']['name'] == 'EPSG:32613'
    seen = {}
    for ft in raw['features']:
        fid = ft['id']
        assert ft['geometry']['type'] == 'Polygon'
        assert ft['properties'] == {'OBJECTID': fid} and fid not in seen
        rings = ft['geometry']['coordinates']
        ft['geometry']['coordinates'] = [[[round(x, 3), round(y, 3)] for x,y in ring] for ring in rings]
        geom = shape(ft['geometry'])
        assert geom.is_valid and geom.exterior.is_ccw and geom.intersects(SITE)
        assert not any(p.intersects(geom) and p.intersection(geom).area for p in seen.values())
        seen[fid] = geom
        name, kind, ref = LABELS.get(fid, (None, None, None))
        ft['properties'].update(name=name, kind=kind, label_source=ref,
                                area_m2=round(geom.area, 2), edge=not SITE.contains(geom))
    assert LABELS.keys() <= seen.keys()
    out = HERE / 'footprints.geojson'
    header = dict(type='FeatureCollection', name='Summit County Building Footprints 2026',
                  crs=raw['crs'], attribution='Summit County Government, Colorado', source=LAYER)
    compact = lambda data: json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    features = ',\n'.join(map(compact, raw['features']))
    out.write_text(compact(header)[:-1] + ',"features":[\n' + features + '\n]}\n', encoding='utf-8')
    print(f'{len(seen)} polygons, {len(LABELS)} public labels, {out}')


if __name__ == '__main__':
    if len(sys.argv) > 1:
        build(json.loads(Path(sys.argv[1]).read_text()))
    else:
        build(json.loads(check_output(['curl', '-fsSL', '--max-time', '60', URL])))
