"""Draw-only conifer stands for the ski routes, not a tree inventory.

Run python geo/structures/alpine.py after terrain.py (cached 4 m atlas
and winter composite), routes.json and neighbors.py. No network requests.
USDA NAIP 2023 RGB + NIR, USGS 3DEP, modified Copernicus Sentinel-2 data.
The limited near-field exclusion uses the existing Summit County envelopes.

Clearance on mapped lines: OpenSkiData (https://www.openskidata.org/),
© OpenStreetMap contributors (https://www.openstreetmap.org/copyright);
see geo/raw/README.md and web/resort/routes.json for full credit. Share
alpine.bin under ODbL 1.0: https://opendatacommons.org/licenses/odbl/1-0/
"""
from pathlib import Path
import json
import struct

import cv2
import numpy as np
from scipy.spatial import cKDTree


ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / 'web/data/site'
ATLAS = ROOT / 'data/atlas'
TILE = 640
WEST, NORTH, EAST, SOUTH = -5760, -3968, 1280, 4096


def canopy():
    # Pixel corners in the original 4 m EPSG:32613 atlas, not the compressed
    # web texture. Limit work to the resort and its surrounding tree line.
    region = np.s_[(8156+NORTH)//4:(8156+SOUTH)//4,
                   (9904+WEST)//4:(9904+EAST)//4]
    dem = np.load(ATLAS/'dem.npy', mmap_mode='r')[region]
    air = np.load(ATLAS/'naip.npy', mmap_mode='r')
    r, g, b, n = air[(slice(None),) + region].astype('f4')
    winter = np.load(ATLAS/'snow.npy', mmap_mode='r').mean(axis=-1)
    snow = cv2.resize(winter, (4096, 4096))[region]
    # Dark vegetation with neighbourhood support. Exclude snow-bright open
    # areas, bare rock, roads, roofs, water and most high alpine scrub.
    ndvi = (n-r)/(n+r+1)
    green = (ndvi > .195) & (r < 104) & (g > r+3) & (g > b+5) & (n > 67)
    trees = green & (snow < .415) & (dem < 3620)
    patch = cv2.blur(trees.astype('f4'), (5, 5))
    j, i = np.nonzero(trees & (patch >= .24))
    strength = np.interp(patch[j, i], [.24, .60, 1], [.41, .90, 1])
    strength *= np.interp(snow[j, i], [.18, .32, .415], [1, .82, .29])
    return i, j, dem[j, i], strength


def clear_corridors(x, z):
    # Keep space for cables, terminals and trail lines even under partial
    # canopy. Imagery determines actual open piste widths. A glade/bowl
    # polygon is NOT assumed clearcut. Coordinates in routes.json are UTM.
    blocked = np.zeros((SOUTH-NORTH+1, EAST-WEST+1), 'u1')
    routes = json.loads((ROOT/'web/resort/routes.json').read_text())
    for f in routes['features']:
        lift = f['kind'] == 'lift'
        width = 16 if lift else 10 if f['difficulty'] in ('Green', 'Blue') else 6
        for line in f['lines']:
            pts = np.asarray(line)[:, :2] * [1, -1] + [-409904-WEST, 4370036-NORTH]
            pts = np.rint(pts).astype('i4')
            cv2.polylines(blocked, [pts], False, 1, width)
            if lift:
                for stop in (pts[0], pts[-1]):
                    cv2.circle(blocked, stop, 14, 1, -1)
    return blocked[np.rint(z-NORTH).astype(int), np.rint(x-WEST).astype(int)] == 0


def clear_perimeter(x, z):
    # Reject roof triangles (+3 m clearance) and collisions with the higher
    # resolution context stand, including its density transition at ~800 m.
    src = (SITE/'outskirts.bin').read_bytes()
    magic, _, walls, roofs, count = struct.unpack_from('<4s4I', src)
    assert magic == b'P9N2' and len(src) == 20+20*walls+22*roofs+10*count
    roof = np.frombuffer(src, '<i2', roofs*11, 20+20*walls).reshape(-1, 11)
    blocked = np.zeros((1640, 1640), 'u1')
    for tri in np.rint(roof[:, :9].reshape(-1, 3, 3)[:, :, ::2]/32+820).astype('i4'):
        cv2.fillConvexPoly(blocked, tri, 1)
    blocked = cv2.dilate(blocked, np.ones((7, 7), 'u1'))
    near = np.frombuffer(src, '<i2', count*5, 20+20*walls+22*roofs).reshape(-1, 5)
    xy = np.c_[x, z]
    distance, _ = cKDTree(near[:, [0, 2]]/32).query(xy, distance_upper_bound=3)
    i, j = np.rint(xy+820).astype(int).T
    return (distance >= 3) & (blocked[j, i] == 0)


def stands(rng):
    i, j, height, p = canopy()
    # Jitter inside accepted atlas pixels, then resolve close neighbours by
    # random priority. No repeated stand/stamp or visible lattice at altitude.
    x = WEST + 4*i + rng.integers(1, 20, len(i))/5
    z = NORTH + 4*j + rng.integers(1, 20, len(j))/5
    d = np.maximum(abs(x), abs(z))
    p *= np.interp(d, [590, 680, 760, 800], [0, .10, .79, 1])
    p *= np.interp(height, [3440, 3535, 3620], [1, .65, 0])
    p *= np.interp(x, [WEST, -4450, 150, EAST], [0, 1, 1, 0])
    p *= np.interp(z, [NORTH, -2840, 2950, SOUTH], [0, 1, 1, 0])
    mask = (rng.random(len(i)) < p*.57) & clear_corridors(x, z)
    near = mask & (d < 810)
    mask[near] = clear_perimeter(x[near], z[near])
    x, z, height = x[mask], z[mask], height[mask]
    pairs = cKDTree(np.c_[x, z]).query_pairs(3.1, output_type='ndarray')
    priority = rng.random(len(x))
    keep = np.ones(len(x), bool)
    a, b = pairs.T
    keep[np.where(priority[a] > priority[b], b, a)] = False
    x, z, height = x[keep], z[keep], height[keep]
    # Illustrative sizes; shorten and open out approaching timberline.
    h = rng.triangular(5.5, 12.5, 21, len(x))
    h *= np.interp(height, [3250, 3430, 3550, 3620], [1, .94, .69, .42])
    return x, z, h


def main():
    rng = np.random.default_rng(6162026)
    x, z, h = stands(rng)
    # Random prefixes per tile keep reduced LODs spatially unbiased. Six
    # bytes per stem: signed x,z in fifths of a metre, dm height, tone seed.
    # Batch a sparse 5% of stems into broader tiles; that layer reaches
    # farther, so a long sightline needn't draw hundreds of tiny batches.
    wide = rng.random(len(x)) < .05
    size = np.where(wide, 3*TILE, TILE)
    ids = (x//size)*100 + z//size + np.where(wide, -10000, 0)
    order = np.lexsort((rng.random(len(x)), ids))
    data = np.empty(len(x), dtype=[('x', '<i2'), ('z', '<i2'), ('h', 'u1'), ('seed', 'u1')])
    data['x'] = np.rint(x*5)
    data['z'] = np.rint(z*5)
    data['h'] = np.rint(h*10)
    data['seed'] = rng.integers(256, size=len(x))
    counts = np.unique(ids, return_counts=True)[1].astype('<u4')
    raw = (struct.pack('<4sIII', b'ALP1', len(counts), len(x), len(np.unique(ids[wide]))) +
           counts.tobytes() + data[order].tobytes())
    assert len(raw) < 3_500_000 and np.all(counts > 0)
    (SITE/'alpine.bin').write_bytes(raw)
    print(len(x), 'illustrative crowns,', len(counts), 'tiles,', len(raw), 'bytes')


if __name__ == '__main__':
    main()
