"""Peak 9: turn the local USGS returns and the county outlines into roof meshes.

Run from the repository root, after lidar_proc.py and export_lidar.py.
The coordinates in this script are metres east and SOUTH from the NW corner.
Heights are metres above the same 2922 m datum as web/data/terrain.bin.
The source outlines are deliberately not edited. The output is a visual
reconstruction across different survey years, not a cadastral or engineering map.
"""
from pathlib import Path
import json
import math

import cv2
import numpy as np
from scipy.spatial import cKDTree, Delaunay
from scipy import ndimage
from shapely import (box, contains_xy, constrained_delaunay_triangles,
                     get_parts, orient_polygons)
from shapely.geometry import Polygon, shape
from shapely.affinity import affine_transform, rotate, translate
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CACHE = ROOT / 'data'
OUTPUT = ROOT / 'web/data/site'
OUTPUT.mkdir(exist_ok=True)
TEX = ROOT / 'web/data/tex'
DEBUG = CACHE / 'buildings'
DEBUG.mkdir(exist_ok=True)
S = 700
PLOT = box(0, 0, S, S)
SKIP = {15616, 3238}  # lift terminal and operator cabin have their own models
FEATURES = json.loads((HERE / 'footprints.geojson').read_text())['features']
# Empirical correction from alignment.py. Preserve the adjoining/shared edges.
FOOTPRINTS = {p['id']: affine_transform(shape(p['geometry']),
              [1, 0, 0, -1, -409554 + .60, 4370386 + .60]) for p in FEATURES}
DTM = np.load(CACHE / 'dtm1m.npy') - 2922
RAW = np.load(CACHE / 'points_raw.npy', mmap_mode='r')
HAG = np.load(CACHE / 'hag.npy', mmap_mode='r')
KEEP = (RAW[:, 3] != 7) & (RAW[:, 4] == 1) & (HAG > -.8) & (HAG < 46)
X = RAW[KEEP, 0] - 409554
Y = 4370386 - RAW[KEEP, 1]
Z = RAW[KEEP, 2] - 2922
H = HAG[KEEP]
XY = np.column_stack((X, Y))
KD = cKDTree(XY)
TRIS, RECORDS, OCCUPIED, SURFACES = [], [], [], []


def polys(geom):
    """Yield valid parts, retaining gaps like the open lodging courtyards."""
    if geom.is_empty:
        return
    if geom.geom_type == 'Polygon':
        if geom.area > .03:
            yield geom
        return
    for piece in getattr(geom, 'geoms', ()):
        yield from polys(piece)


def terrain(xy):
    return ndimage.map_coordinates(DTM, (xy[:, 1]-.5, xy[:, 0]-.5),
                                   order=1, mode='nearest')


def returns(p, margin=0):
    x0, y0, x1, y1 = p.bounds
    ids = np.asarray(KD.query_ball_point([(x0+x1)/2, (y0+y1)/2],
        math.hypot(x1-x0, y1-y0)/2 + max(0, margin)), dtype=int)
    return ids[contains_xy(p.buffer(margin) if margin else p, X[ids], Y[ids])]


def frame(x, y, angle):
    """An orthogonal plan measured in the local axes of a particular complex."""
    def plan(*pts):
        p = box(*pts) if len(pts) == 4 and np.isscalar(pts[0]) else Polygon(pts)
        return translate(rotate(p, angle, origin=(0, 0)), x, y)
    return plan


def planes(p):
    f = get_parts(constrained_delaunay_triangles(p))
    return [np.asarray(t.exterior.coords)[:3, :2] for t in f if t.area > 1e-6]


def flat(p, height):
    return planes(p), lambda xy: np.full(len(xy), height)


def pitched(p, angle, low, peak, hip=0, run=None):
    """Intersect the roof with ridge, hip and valley lines before triangulating.
    The pitch runs across the short side; angle is the azimuth of the ridge
    measured clockwise from east. hip is the inset at either end in metres.
    A short run retains a flat central deck inside the sloped perimeter.
    """
    pivot = p.centroid.coords[0]
    a = np.radians(angle)
    rot = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    x0, y0, x1, y1 = rotate(translate(p, -pivot[0], -pivot[1]), -angle, origin=(0,0)).bounds
    hip = min(hip, (x1-x0)*.5)
    half = (y1-y0)*.5
    mid = (y0+y1)*.5
    run = half if run is None else min(half, run)
    def z(xy):
        u, v = ((xy-pivot) @ rot).T
        w = (half - np.abs(v-mid))/run
        if hip > .001:
            w = np.minimum(w, np.minimum(u-x0, x1-u)/hip)
        return low + np.clip(w, 0, 1)*(peak-low)
    A, B, C, D = (x0,y0), (x1,y0), (x1,y1), (x0,y1)
    near,far = (mid,mid) if run==half else (y0+run,y1-run)
    E, F = (x0+hip, near), (x1-hip, near)
    G, J = (x1-hip, far), (x0+hip, far)
    pieces = [[A,B,F,E], [D,C,G,J]]
    if hip:
        pieces += [[A,D,J,E], [B,C,G,F]]
    if run < half and x1-x0 > 2*hip:
        pieces.append([E,F,G,J])
    faces = []
    for piece in pieces:
        mask = Polygon(np.asarray(piece) @ rot.T + pivot)
        for poly in polys(mask.intersection(p)):
            faces.extend(planes(poly))
    return faces, z


def survey_field(p, idx):
    """Interpolate a roof from its local first-return neighbourhood, rejecting
    canopy tips, large voids and wall/grade returns. Never drape roof elevation
    over sloping ground: fit in the absolute vertical datum.
    """
    tree = cKDTree(XY[idx])
    lo, hi = np.percentile(Z[idx], [4, 96])
    def heights(xy):
        _, n = tree.query(xy, k=min(len(idx), 12))
        z = Z[idx[n]]
        return np.clip(np.median(z, axis=1), lo-.2, hi+.2)
    return heights


def samples(p, step):
    if p.is_empty:
        return np.empty((0, 2))
    x0, y0, x1, y1 = p.bounds
    xx, yy = np.meshgrid(np.arange(x0, x1, step), np.arange(y0, y1, step))
    ok = contains_xy(p, xx, yy)
    return np.column_stack((xx[ok], yy[ok]))


def fitted(p, idx):
    """Sparse, error-refined TIN. Add returns where the residual is high,
    not a uniform field of triangles over every flat roof."""
    height = survey_field(p, idx)
    q = samples(p.buffer(-.35), 1.05)
    if len(q) < 5:
        return flat(p, np.median(Z[idx]))
    h = height(q)
    low, high = np.percentile(h, [8, 93])
    if high-low < .55:
        return flat(p, np.median(h))
    verts = np.vstack([np.asarray(r.coords)[:-1] for r in
                       [p.exterior, *p.interiors]])
    pts = np.unique(np.round(np.vstack((verts, samples(p.buffer(-.6), 5.5))), 5), axis=0)
    if len(pts) < 3:
        return flat(p, np.median(h))
    # Median the eave samples along long walls. Add a sparse set of ridge
    # points rather than retaining individual measurement jitter.
    for _ in range(3):
        tri = Delaunay(pts)
        where = tri.find_simplex(q)
        mat = tri.transform[where]
        weights = np.einsum('ijk,ik->ij', mat[:, :2], q - mat[:, 2])
        weight = np.column_stack([weights, 1 - weights.sum(axis=1)])
        interp = (height(pts)[tri.simplices[where]]*weight).sum(axis=1)
        error = np.abs(interp-h)
        take = (error > .48) & (where >= 0) & (cKDTree(pts).query(q)[0] > 1.05)
        if not np.any(take):
            break
        cand = np.flatnonzero(take)
        order = cand[np.argsort(error[take])[::-1]]
        cells = np.floor(q[order]/3.25)
        add = np.unique(cells, return_index=True, axis=0)[1]
        pts = np.vstack([pts, q[order[add]]])
    faces = []
    for t in Delaunay(pts).simplices:
        piece = Polygon(pts[t])
        if piece.area < .0001:
            continue
        if p.covers(piece):
            faces.append(pts[t])
        else:
            for poly in polys(piece.intersection(p)):
                faces.extend(planes(poly))
    return faces, height


def segment(p, idx, threshold, radius=.5):
    """Closed contours delineate setbacks, stairs and uncovered parking
    within large multipart county shells. Coordinates remain sub-metre."""
    x0, y0, x1, y1 = p.bounds
    grid = .45
    xx, yy = np.meshgrid(np.arange(x0-3, x1+3, grid), np.arange(y0-3, y1+3, grid))
    xy = np.column_stack((xx.ravel(), yy.ravel()))
    distance, ii = cKDTree(XY[idx]).query(xy, k=min(len(idx), 7))
    t = np.median(Z[idx[ii]], axis=1)
    field = ((t > threshold) & (distance[:, 0] < 2.55)).reshape(xx.shape)
    mask = cv2.morphologyEx(field.astype('uint8'), cv2.MORPH_CLOSE, np.ones((5,5), 'uint8'))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5,5), 'uint8'))
    contours = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]
    result = []
    for a in contours:
        if cv2.contourArea(a)*grid**2 < 9:
            continue
        region = Polygon(a[:,0]*grid + [x0-3, y0-3]).buffer(0)
        region = region.simplify(1.05).buffer(radius, join_style='mitre')
        result.extend(q.simplify(.7) for q in polys(p.intersection(region)) if q.area > 10)
    return unary_union(result)


NAMES = {
    5732: 'Peak 9 Inn', 922: 'Shavano', 7770: 'Wetterhorn', 5014: 'Antero',
    18228: 'Ten Mile Room', 16827: 'Chateaux', 1362: 'The Maggie',
    4357: 'Marriott’s Mountain Valley Lodge', 20607: 'Marriott’s Mountain Valley Lodge',
    4098: 'Mountain Valley Lodge · pond wing', 4611: 'Mountain Valley Lodge · pond wing',
    6428: 'Mountain Valley Lodge · pond wing', 3520: 'Gravity Haus Breckenridge',
    21211: 'Beaver Run Resort',
}
FAMILY = {
    5732:'inn', 922:'village', 7770:'village', 5014:'village', 18228:'plaza',
    16827:'chateaux', 1362:'maggie', 3520:'haus', 4357:'valley', 20607:'valley',
    4098:'valley', 4611:'valley', 6428:'valley', 15747:'shed', 21211:'beaver',
    11934:'trails', 21253:'haus', 2995:'valdoro', 21473:'main', 21222:'station',
    16108:'station', 5147:'station', 4779:'cedar', 6690:'station', 18741:'main',
}


def family(k, p):
    if k in FAMILY:
        return FAMILY[k]
    x, y = p.centroid.coords[0]
    if p.area < 47:
        return 'shed'
    if 145 < x < 260 and 234 < y < 380:
        return 'cedar'
    if 175 < x < 293 and y < 98:
        return 'chateaux'
    if k in (4797, 16786, 8773, 12540, 7590):
        return 'valdoro'
    if k in (203, 9146, 14582, 13861):
        return 'chateaux'
    if x > 510 and y < 220:
        return ('main','station','chateaux','cedar')[k%4]
    return ('timber','cedar','chateaux','timber','valdoro','station')[k%6]


def shell(p, surf, *, base=None, style=None, floors=0, trim='eave', material=None,
          slope=None, smooth=False):
    """Write an upward-facing roof as a packed triangle list. Keep continuous
    perimeter runs for the separate, textured vertical surfaces in the viewer.
    UVs are computed in the corrected roof mosaic, not the original ground drape.
    """
    global current
    if p.is_empty or p.area < 1:
        return
    p = orient_polygons(p)
    faces, height = surf
    if not faces:
        return
    xy = np.asarray(faces)
    a, b = xy[:, 1]-xy[:, 0], xy[:, 2]-xy[:, 0]
    swap = a[:, 0]*b[:, 1]-a[:, 1]*b[:, 0] > 0
    xy[swap] = xy[swap][:, ::-1]
    xy = xy.reshape(-1, 2)
    hs = height(xy)
    tris = np.stack([xy[:,0], hs, xy[:,1]], axis=1)
    assert np.isfinite(tris).all()
    rings = []
    for r in [p.exterior, *p.interiors]:
        arc = np.array(r.coords)
        coordinates = []
        for u, v in zip(arc, arc[1:]):
            if np.linalg.norm(u-v) < .006:
                continue
            # Add break points at the eave and only at actual changes of pitch.
            pts = vertices_on_edge(xy, u, v)
            heights = height(pts)
            keep = [0]
            for i in range(1, len(pts)-1):
                j = keep[-1]
                dt = np.linalg.norm(pts[i]-pts[j])/max(.0001, np.linalg.norm(pts[i+1]-pts[j]))
                if abs(heights[i]-((1-dt)*heights[j]+dt*heights[i+1])) > .055:
                    keep.append(i)
            coordinates.extend([(int(round((x-350)*100)), int(round(z*100)), int(round((y-350)*100)))
                                for (x,y),z in zip(pts[keep],heights[keep])])
        if len(coordinates)>=3:
            rings.append(coordinates)
    if not rings:
        return
    part = dict(n=len(tris), loops=rings, trim=trim)
    if base is not None: part['base'] = round(float(base),2)
    if style: part['style'] = style
    if floors: part['floors'] = floors
    if material: part['material'] = material
    if slope: part['slope'] = slope
    if smooth: part['smooth'] = True
    current['parts'].append(part)
    current['peak'] = max(current['peak'], round(float(hs.max()), 2))
    TRIS.append(tris)
    OCCUPIED.append(p)
    SURFACES.append((current['id'], style or current['family']))


def vertices_on_edge(xy, a, b):
    """Split the eaves at the same vertices as the roof to avoid daylight cracks."""
    u, v = b-a
    l = u*u+v*v
    delta = xy-a
    along = (delta[:,0]*u+delta[:,1]*v)/l
    d = np.abs(delta[:,0]*v-delta[:,1]*u)/math.sqrt(l)
    interior = along[(d < .001) & (along>.001) & (along<.999)]
    t = np.unique(np.r_[0, interior.round(5), 1])
    return a + t[:, None]*(b-a)


def level(p, h, *args, **kw):
    for q in polys(p):
        shell(q, flat(q,h), *args, **kw)


def ridge(p, az, low, high, hip=0, run=None, **kw):
    for q in polys(p):
        shell(q, pitched(q, az, low, high, hip, run), **kw)


def cap(p, b, h, tint='metal'):
    level(p, h, base=b, style='core', trim='cap', material=tint)


def main_street(k, p):
    """The lodges east of the plaza have a broad, almost level centre deck
    behind much steeper eaves. Cross sections in the local axes separate
    these changes in pitch from the real three-metre steps between wings.
    The repeated street-facing dormers are exterior detail, not observations
    of individual rooms. Leave the open courts between wings empty.
    """
    if k == 21473:
        f = frame(506,180,32)
        # South Park Avenue entrance and the two covered galleries.
        level(p.intersection(f(-14,-40,28,-34.6)),18.68,style='main',floors=2,trim='ledge')
        level(p.intersection(f(6.25,-35,8.2,13.7)),18.25,style='main',floors=2,trim='ledge')
        # Long redwood wing: lower at the street than along Blue River.
        ridge(f(-13.25,-36.5,6.3,-4.4),122,22.6,26.74,5,4.1,
              style='main',floors=4,slope='bark')
        ridge(f(-13.6,-5.3,6.35,17.3),122,25.64,29.98,4.9,4.25,
              style='main',floors=4,slope='bark')
        for v,z in [(-28,22.6),(-19,22.6),(-10.4,22.6),(2.2,25.64),(11.7,25.64)]:
            ridge(f(-14.1,v-2.68,-8,v+2.68),32,z+1.48,z+4.4,base=z-1.44,
                  style='main',floors=1,material='bark')
        g=frame(494,205,.5)
        ridge(g(-11.4,-12,9.2,7.9),90.5,25.68,29.9,4.55,4.2,
              style='main',floors=4,slope='bark')
        ridge(g(-11.25,1.4,-.8,12.8),90.5,23,28.26,style='main',floors=4,material='bark')
        # East wing and lower shops face Main Street, at a different angle.
        f = frame(550,180,-11.5)
        level(p.intersection(f(-10,-25.8,16,19.9)),18.52,style='station',floors=2,trim='ledge')
        ridge(f(-10.5,-15.45,8.9,18.7),78.5,22.76,26.72,4.3,4.2,
              style='station',floors=4,slope='shingle')
        for v in (-11,1,12):
            ridge(f(-11.1,v-2.65,-5.25,v+2.65),-11.5,24,27.05,base=21.42,
                  style='station',floors=1,material='shingle')
    elif k == 21222:
        f = frame(540,230,-11.5)
        # Shops and overhanging gables wrap the edge of the pond.
        level(p.intersection(f(-35,-18,36.5,20.6)),18.45,style='station',floors=1,trim='ledge')
        g = frame(522,235,7.4)
        ridge(g(-21.6,-11.3,25,8.08),7.4,22.8,26.65,4.1,4.24,
              style='station',floors=3,slope='shingle')
        ridge(f(.4,-14.7,21.7,1.6),-11.5,22.65,26.72,4.6,4.03,
              style='station',floors=3,slope='shingle')
        ridge(f(1,-6.75,30.1,1.45),-11.5,23.55,26.70,2.1,
              style='station',floors=3,material='shingle')
        for u in [-16,-7,2,11.5,20]:
            ridge(g(u-2.6,2.25,u+2.6,8.89),97.4,24.35,27.25,base=21.18,
                  style='station',floors=1,material='shingle')
        # Distinct higher block to the south, avoiding a continuous ramp
        # across the low passage between the two sets of shops.
        level(p.intersection(f(-23,19.8,53,66)),18.48,style='station',floors=1,trim='ledge')
        ridge(f(-15,35,5.6,59.75),78.5,25.83,29.98,3.95,4.13,
              style='station',floors=4,slope='shingle')
        ridge(f(-3.9,43.7,32.8,64.2),-11.5,25.94,30.05,4.5,4.0,
              style='station',floors=4,slope='shingle')
        for u in [2.4,11.,19.6,28.2]:
            ridge(f(u-2.8,58.8,u+2.8,64.92),78.5,27.52,30.29,base=24.5,
                  style='station',floors=1,material='shingle')
        ridge(p.intersection(f(32.6,42,60,78)),51.5,22.67,26.51,4.1,4.3,
              style='station',floors=3,slope='shingle')
    elif k == 18741:
        f = frame(460,76,15.9)
        # Der Steiermark: four roof strips around the actual open well.
        level(p,10.95,style='main',floors=1,trim='ledge')
        level(p.intersection(f(-25.8,-8.,28.1,11.6)),16.78,
              base=10.85,style='main',floors=2,trim='ledge')
        for x0,y0,x1,y1,az,h in [
                (-25.7,-8.65,-15.95,16.2,105.9,19.62),
                (-16.0,-16.46,8.45,-2.,15.9,20.5),
                (-15.96,8.08,11.18,21.47,15.9,20.53),
                (10.83,-6.88,28.1,11.59,15.9,20.14)]:
            ridge(f(x0,y0,x1,y1),az,17.23,h,1.47,5.6,base=10.82,
                  style='main',floors=2,slope='taupe')
    elif k == 16995:
        f = frame(535,60,-13)
        level(p,10.46,style='plaza',floors=1,trim='parapet')
        ridge(f(-11.3,-35.9,-4.7,-21),77,11.4,14.26,2.4,
              base=10.35,style='core',material='silver')
        for y in (-13.2,3.72,34.6):
            ridge(f(-18.65,y-2.75,4.8 if y!=3.72 else -2.4,y+2.75),-13,11.2,13.88,
                  base=10.36,style='core',material='teal')
        ridge(f(-15.4,-13,-5.16,17.38),77,10.86,13.93,2.75,
              base=10.31,style='core',material='teal')
        level(p.intersection(f(-17.8,38,5,52.45)),13.22,base=10.38,
              style='station',floors=1,trim='parapet')
    elif k in (2085,17039):
        f = frame(594,115,-13) if k==2085 else frame(624,173,-10)
        h = 13.44 if k==2085 else 16.48
        level(p,h,style='plaza',floors=1,trim='parapet')
        top = f(-3.2,-6,19.1,23) if k==2085 else f(-6,-25.75,14.18,.27)
        level(p.intersection(top),17.54 if k==2085 else 19.54,base=h-.09,
              style='trails' if k==2085 else 'station',floors=1,trim='parapet')
    elif k == 19582:
        f = frame(457,7,-37)
        level(p,5.86,style='timber',floors=1,trim='ledge')
        ridge(p.intersection(f(-5.25,-14.7,5,6.32)),53,8.55,11.77,2.66,3.31,
              base=5.75,style='station',floors=1,slope='teal')
    else:
        return False
    return True


def measured_complex(k, p):
    """Planar fits to the main resort. Coordinates are local rooftop transects
    and heights are absolute first-return plateaus, rounded to decimetres.
    Architectural infill (siding, dormers, parapets) is illustrative."""
    if k == 5732:
        # Peak 9 Inn: single-storey podium, terraced north wing and hip cap.
        f = frame(373,144,-6.5)
        level(p,17.55,style='plaza',floors=1,trim='parapet')
        contour = [(-17.3,-29.6),(23.4,-29.6),(23.4,-22.7),(26.7,-22.7),
                   (26.7,-13.7),(1,-13.7),(1,3.9),(15.2,3.9),(15.2,30.8),
                   (-.8,30.8),(-.8,18.7),(-17.3,18.7)]
        body = f(*contour)
        level(body,24.05,base=17.5,floors=2,trim='parapet')
        for offset, top in [(-22.6,27.08),(-14.5,30.08),(-8.4,33.08),(-2.5,36.08)]:
            tier = body.intersection(f(-19,offset,28,25 if top>36 else 32))
            level(tier,top,base=top-3.08,floors=1,trim='parapet')
        cap(f(-11.5,2.9,-.9,13.4),36,40.9,'slate')
        ridge(f(-11.8,2.6,-.6,13.7),-6.5,40.85,44.3,5.6,base=40.65,style='core',material='slate',trim='cap')
        cap(f(5.0,11.6,12.9,19.1),35.9,39.3)
        for y, z in [(-29.3,26.9),(-22.4,30),(-14.4,33),(-8.3,35.9)]:
            cap(f(-10.65,y,-9,y+(6 if y!=-22.4 else 8)),z-3.3,z,'slate')
    elif k in {922,7770,5014}:
        if k == 922:
            f = frame(377,204,-6.5)
            body = f((-14,-15.4),(3,-15.4),(3,-16.6),(14.4,-16.6),
                     (14.4,-6.2),(17.4,-6.2),(17.4,-1.2),(14.3,-1.2),
                     (14.3,8.2),(6.8,8.2),(6.8,17.7),(-14,17.7))
            h, b = 34.56,16.9
            top = [(-2,-4.6,2.7,2.1,40), (12.6,-5.8,17.6,-1.1,38.35), (6.2,-16.8,10.8,-12.3,37.6)]
        elif k == 7770:
            f = frame(440,168,14)
            body = f((-18.6,-11.4),(18.3,-11.4),(18.3,16.8),(-2.6,16.8),
                     (-2.6,9),(-18.6,9))
            h, b = 34.65,16.65
            top = [(12.6,.3,18.4,5.8,37.2)]
            # The dial and the upper rooms share the same red shaft. Its
            # plaza face stands proud of the continuous balcony parapet.
            clock = f(-7.55,3.35,-1.8,11.12)
            level(clock,41.35,base=16.55,style='clock',trim='cap',material='slate')
            ridge(f(-7.88,3.03,-1.47,11.44),104,41.23,43.7,2.45,
                  base=41.13,trim='cap',style='clockCap',material='slate')
        else:
            f = frame(428,222,-6.5)
            body = f((-9.4,-13.1),(-3,-13.1),(-3,-12.2),(16.8,-12.2),(16.8,13.4),
                     (-18,13.4),(-18,-4.6),(-9.4,-4.6))
            h, b = 29.1,17.4
            top = [(-1.25,-3.9,4.2,1,34.55),(-.35,-14.4,4.1,-8.4,33.6),
                   (-8.7,-7.4,-4.9,-3.7,31.6)]
        # Keep the two actual open wells instead of texturing over them.
        for hole in p.interiors:
            body = body.difference(Polygon(hole))
        level(p,b,style='plaza',floors=1,trim='ledge')
        level(body,h,base=b-.12,floors=4 if k==5014 else 6,trim='parapet')
        for i,(x0,y0,x1,y1,alt) in enumerate(top):
            landing=f(x0,y0,x1,y1)
            if k == 922 and i==1:
                # Exterior access riser north of the eastern balcony stack.
                landing=f(x0,y0,x1+.18,y1)
                level(landing,alt-.71,base=b-.1,style='stair',trim='cap',material='slate')
                ridge(f(x0-.23,y0-.24,x1+.39,y1+.24),-6.5,alt-.75,alt+.16,
                      base=alt-.87,style='stairCap',trim='cap',material='slate')
            else:
                cap(landing,h-.15,alt,'metal' if i==0 else 'slate')
    elif k == 1362:
        f = frame(370,255,38)
        level(p,17.52,floors=1,trim='parapet')
        for a,b,c,d,z in [(-1,-11.8,20.6,-.6,20.9),(-3.2,5,20.9,9.5,19.75)]:
            ridge(f(a,b,c,d),38,18.55,z,base=17.45,style='clerestory',material='silver')
        cap(f(-.5,-15.7,5,-12.1),17.5,20,'silver')
        cap(f(12.8,-18.2,16.3,-15.5),17.5,18.95)
        cap(f(-12,4,-9.5,7),17.5,18.65)
    elif k == 3520:
        f = frame(446,134,14)
        level(p,16.58,style='plaza',floors=1,trim='ledge')
        ridge(f(-33,-10.3,34,1.7),14,22.05,26.78,4.6,base=16.45,floors=2,material='slate')
        for u in (-16.05,16.5):
            # The gable wings stand on the lower podium, intersect the cross roof.
            ridge(f(u-5.6,-5,u+5.6,14.45),104,25.35,29.85,4.8,base=16.45,floors=3,material='slate')
            ridge(f(u-6.6,-13.2,u+6.6,-6.8),14,20.7,24.65,base=16.4,floors=2,material='slate')
    elif k in {4357,20607}:
        # Twin pond towers have broad clipped hips and a recessed centre well.
        x,y = (433,374) if k == 4357 else (462,338)
        f = frame(x,y,37.5)
        dv = 0 if k == 4357 else 2
        u = 0 if k == 4357 else -1.4
        def a(*pts): return f(*[(px+u,py+dv) for px,py in pts])
        if k == 20607:
            p = p.intersection(f(-25,-27.1,26,18))
        level(p,19.06,style='valley',floors=2,trim='ledge')
        tower=a((-13,-14.3),(12.25,-14.3),(12.25,-7.5),(15.2,-7.5),
                (15.2,5.8),(12.25,5.8),(12.25,12.6),(-13,12.6),
                (-13,5.8),(-16.1,5.8),(-16.1,-7.5),(-13,-7.5))
        level(tower,32.9,base=18.9,floors=5,trim='ledge',material='slate')
        ridge(f(u-13.5,dv-14.7,u+12.75,dv+13),127.5,32.8,38.47,8.0,
              base=32.7,style='core',material='slate')
        ridge(f(u-16.4,dv-7.7,u+15.6,dv+6.15),37.5,33.12,38.5,
              base=32.7,style='core',material='slate')
        cap(f(u-6.7,dv-6.5,u+6.2,dv+4.7),34.5,38.59,'slate')
        cap(f(u-4,dv-5.3,u-.5,dv+2.9),38.4,39.07,'metal')
        if k==20607:
            ridge(f(-8,-27,5.2,-16.4),37.5,19.7,22.85,5,base=18.99,style='core',material='slate')
    elif k in {4098,4611,6428}:
        level(p,20,trim='ledge',floors=3)
        ridge(p,127.5,20.08,22.8,4.1,base=19.95,style='core',material='slate')
    elif k == 18228:
        level(p,18.94,style='plaza',floors=1,trim='eave')
    elif k == 15747:
        level(p,15.65,style='shed',trim='parapet')
        cap(frame(344.6,296.7,38)(-2.8,-2.6,1.6,1.4),15.5,17.2)
    elif k == 11934:
        # Six-storey through-balconies and raised service block.
        level(p,37.4,trim='parapet',floors=6)
        f = frame(224,199,16.2)
        cap(f(-5.3,-22,6,19),37.3,38.4,'silver')
        cap(f(-3.5,-2,11,5.5),37.4,39.1,'silver')
    elif k == 16827:
        f = frame(300,148,-36)
        level(p,22.85,floors=3,trim='ledge')
        for j, (v0,v1,low,high) in enumerate([(-20,-8,26.8,30.2),(-8,2,29.8,32.5),
                                    (2,14.7,30.3,33.6),(14.7,25.4,26.8,30.5)]):
            ridge(f(-15.1,v0,4.2,v1),-36,low,high,2,base=22.75,
                  floors=2 if j in (1,2) else 1,material='metal')
        for side in [p.intersection(f(4,-32,28,-6)),p.intersection(f(4,13,21,28))]:
            ridge(side,54,23.4,26.45,4,base=22.7,style='core',material='metal')
        level(f(2.6,-4,6.5,2.8),31.1,base=13,style='stair',trim='parapet')
    else:
        return main_street(k,p)
    return True


def ordinary(k, p):
    ids = returns(p)
    on_roof = ids[(H[ids]>1.7) & (H[ids]<40)]
    if len(on_roof) < 8 or len(on_roof) < .23*len(ids):
        return
    # Several county shells include exposed parking and lower connecting
    # galleries. Extract their occupied wings from the returns first.
    if k in {4779, 21253, 21211, 5119}:
        for low, high in {
            4779: [(25,45)], 5119: [(18.8,30)],
            21253: [(37,62)], 21211: [(43.8,90)],
        }[k]:
            outline = segment(p, ids, low)
            for wing in polys(outline):
                w = wing.simplify(.7)
                if w.area < 20:
                    continue
                # Separate the high hotel, garage and commercial tiers along
                # vertical breaks; do not turn height steps into roof pitches.
                cut = {21211: 64., 21253: 44.}.get(k)
                if cut:
                    upper = segment(w, ids, cut, .15)
                    for a in polys(upper):
                        if a.area < 25: continue
                        if k == 21211:
                            level(a.simplify(.85), 74.95, floors=9, trim='parapet')
                        elif k == 21253:
                            ax = frame(100,316,3)
                            # The terraced pair of wings steps down towards Park Ave.
                            for r0, r1, z in [(-65,-25.8,55),(-25.8,-13,52.1),
                                             (-13,-1.3,49.1),(-1.3,33,46.3)]:
                                level(a.intersection(ax(r0,-88,r1,88)),z,trim='parapet')
                    w = w.difference(upper)
                for g in polys(w):
                    if g.area > 28:
                        variable(g.simplify(.7), low, cut or high, FAMILY.get(k,'station'))
        return
    if k == 20492:
        ridge(p,127,35.6,38.85,style='tent',material='silver',floors=1)
        return
    variable(p, 0, 94, current['family'])


def variable(p, low, high, style):
    ids = returns(p, -.34)
    ids = ids[(H[ids]>1.65)&(Z[ids]>low)&(Z[ids]<high)]
    if len(ids)<7:
        return
    if p.area < 33 or len(ids)<22:
        level(p,float(np.median(Z[ids])),style=style,trim='eave')
        return
    # A high plateau plus one dominant ridge is common on small townhouses.
    # Preserve a clean crease there. Else use the residual-refined TIN.
    a,b,c = np.asarray(p.minimum_rotated_rectangle.exterior.coords)[:3]
    ab,bc = np.linalg.norm(a-b),np.linalg.norm(b-c)
    v = b-a if ab > bc else c-b
    direction = np.degrees(math.atan2(v[1],v[0]))
    lo,hi = np.percentile(Z[ids],[13,93])
    occupancy = p.area/(ab*bc)
    if occupancy > .64 and 1.15 < hi-lo < 7 and min(ab,bc)<22 and p.area < 820:
        perp = np.array([-v[1],v[0]])/np.linalg.norm(v)
        offset = np.abs((XY[ids] - (a+c)/2) @ perp)
        rmse = np.median(abs(Z[ids] - hi + (hi-lo)*offset/(min(ab,bc)*.49)))
        if rmse < 1.15:
            m = min(ab,bc)
            ridge(p,direction,lo-.25,hi+.25,.32*m if p.area>250 else 0,style=style)
            return
    if hi-lo < 1.08:
        level(p,np.median(Z[ids]),trim='parapet',style=style)
        return
    if p.area<4 or p.minimum_clearance<.005:
        p=p.buffer(.03,join_style='mitre').buffer(-.03,join_style='mitre').simplify(.15)
    for g in polys(p):
        q = g.segmentize(6.0)
        shell(q, fitted(q,ids), style=style, smooth=True)


def mesh():
    global current
    for f in sorted(FEATURES, key=lambda f: f['id']):
        k, props = f['id'], f['properties']
        if k in SKIP:
            continue
        p = PLOT.intersection(FOOTPRINTS[k])
        if p.area < 7:
            continue
        ids = returns(p)
        if not len(ids):
            continue
        current = dict(id=k, area=int(round(p.area)), family=family(k,p), peak=0,
                       name=NAMES.get(k, props['name']), kind=props['kind'],
                       floor=round(float(np.median(Z[ids]-H[ids])),2),
                       partial=props['edge'], parts=[])
        if current['family']=='cedar' and 145<p.centroid.x<260 and 234<p.centroid.y<380:
            current['name']='The Cedars'
            current['kind']='townhouse'
        if k==20492:
            current.update(name='Beaver Run · canopy',kind='canopy')
        if k in (922,7770,5014,5732,16827): current['kind']='Village at Breckenridge'
        for q in polys(p):
            if q.area<6: continue
            outline = orient_polygons(q.simplify(.43 if q.area > 100 else .18))
            if not measured_complex(k,outline):
                ordinary(k,outline)
            else:
                current['fitted'] = True
        if not current['parts']:
            continue
        idx = ids[H[ids]>1.9]
        current['height'] = round(float(np.percentile(H[idx],96)),1) if len(idx) else None
        current['returns'] = len(idx)
        RECORDS.append(current)
    data=np.vstack(TRIS)
    assert data[:,(0,2)].min()>=-.01 and data[:,(0,2)].max()<=700.01
    assert data[:,1].min()>0 and data[:,1].max()<100
    packed = np.rint(data * [90,400,90]).astype('<u2')
    packed.tofile(OUTPUT/'roofs.bin')
    assert len(packed)==sum(part['n'] for b in RECORDS for part in b['parts'])
    print(f"{len(RECORDS)} county features · {len(TRIS)} roof groups · {len(data)//3:,} faces")


def cover_and_color():
    # Project the roof onto an orthorectified, building-only mosaic. Aircraft
    # parallax grows with height: the August 2023 flight looks from the west.
    # Estimate the local lean from clear roof edges using the recorded heights.
    n = 2048
    raw = np.load(CACHE/'img/naip_20230831.npy').astype('float32')
    ortho = raw[:3].transpose(1,2,0)
    ndvi = (raw[3]-raw[0])/np.maximum(1, raw[3]+raw[0])
    height = np.zeros((n,n),'float32')
    ids = np.zeros((n,n),'int32')
    crowns = json.loads((OUTPUT.parent/'trees.json').read_text())
    xy = np.asarray([[t['x'], S-t['y']] for t in crowns])
    fp = unary_union(OCCUPIED+[FOOTPRINTS[k] for k in SKIP]).buffer(1.15)
    # Also exclude any crown whose trunk is in a roof's immediate overhang;
    # a shadow in NIR had made a number of roof peaks resemble vegetation.
    # Pools postdate some returns. Unlike a roof, these should not turn
    # vegetation returns into building points in the optional class view.
    pools = [frame(336.4,158.8,-6.316)((1.25,0),(12.47,0),(12.47,24),
                                      (4.85,24),(1.25,20.35)),
             frame(487.75,276.68,8.93)(0,0,9.92,21.08)]
    clashing = contains_xy(fp.union(unary_union(pools)), xy[:,0], xy[:,1])
    rejected = [t['id'] for i,t in enumerate(crowns) if clashing[i]]
    print(f"Tree candidates within structures, overhangs or pools: {len(rejected)}")
    masks = np.zeros((1400,1400),'uint8')
    def mask_ring(r, size):
        return np.int32(np.rint(np.asarray(r.coords)*size/S-.5))
    for p in polys(fp.buffer(-.8)):
        cv2.fillPoly(masks, [mask_ring(r,1400) for r in [p.exterior,*p.interiors]],1)
    # Byte mask is also used to reject density voxels and refine the optional
    # point-class overlay. Raw USGS data and the comparison imagery are unchanged.
    np.packbits(masks,bitorder='little').tofile(OUTPUT/'cover.bin')
    manifest = {'buildings':RECORDS, 'rejected':rejected, 'candidates':len(crowns)}
    (OUTPUT/'blocks.json').write_text(json.dumps(manifest, ensure_ascii=False,separators=(',',':')))
    for i in np.argsort([np.median(t[:,1]) for t in TRIS]):
        region = OCCUPIED[i]
        v = np.int32(np.rint(TRIS[i][:,(0,2)].reshape(-1,3,2)*(n/S)-.5))
        alt = TRIS[i][:,1].reshape(-1,3).mean(axis=1)
        for tri, z in zip(v,alt):
            cv2.fillConvexPoly(height,tri,float(z))
        cv2.fillPoly(ids,[mask_ring(r,n) for r in [region.exterior,*region.interiors]],int(i+1))
    mask = ids>0
    z = np.clip(height-cv2.resize(DTM,(n,n)),0,40)
    v,u = np.indices((n,n),dtype='float32')
    # Fit eastward lean from the sampled roof offsets at 5/10/20/30 m.
    dx = (.264 + .00022*(350-u*S/n)) * z * (n/S)
    dy = (.037 + .000025*(v*S/n-350)) * z * (n/S)
    uv=np.stack([u+dx,v+dy],axis=2).astype('float32')
    rgb=cv2.remap(ortho,uv,None,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
    vegetation=cv2.remap(ndvi,uv,None,cv2.INTER_LINEAR)> .20
    # Restrict foliage and road bleed at uncertain perimeter pixels by
    # extending nearby interior colours out to the edge, including mip gutters.
    good = cv2.erode(mask.astype('uint8'),np.ones((6,6),'uint8'))>0
    good &= ~vegetation & (rgb.max(axis=2)>45)
    ym,xm = ndimage.distance_transform_edt(~good,return_distances=False,return_indices=True)
    rgb = rgb[ym,xm]
    # The source ortho has cast shadows from a different solar angle.
    # Fill only the darkest cast-shadow pixels from sunlit roof returns in
    # the same terrace. Keep weathering and variations in material colour.
    # An open-air light well is not part of the surface being corrected.
    surfaces = ids[ym,xm]
    for i, window in enumerate(ndimage.find_objects(surfaces)):
        if window is None:
            continue
        k, kind = SURFACES[i]
        valid = surfaces[window]==i+1
        px = rgb[window][valid]
        m = px.mean(axis=1)
        if px.shape[0] < 20:
            continue
        neutral_village = k in {5732,922,5014,7770,1362,3520} and kind not in ('clock','core')
        med = np.percentile(m,72)
        palette = np.median(px[m>=med*.78],axis=0)
        if neutral_village:
            # A lower roof can lie entirely in the building's shadow.
            # Use the measured grey membrane of the next exposed tier.
            if k==1362:
                palette=np.clip(palette,198,227)
            elif med<105:
                palette=np.array([135,135,130])
        t = np.clip((med*.67-m)/max(15,med*.34),0,1)
        if neutral_village:
            t = np.maximum(t,np.clip((108-m)/53,0,1))
            # Muted seams remain visible in the gravel and membrane finishes.
            t = .28+.72*t
        rgb[window][valid] = px + t[:,None]*(palette-px)
    # Mild contrast correction only; preserve the measured material palette.
    sharpen = rgb - cv2.GaussianBlur(rgb,(0,0),1.15)
    rgb = np.clip((rgb+sharpen*.44)*[.987,1,1.036],0,250)
    rgb[cv2.dilate(mask.astype('uint8'),np.ones((29,29),'uint8'))==0] = [114,112,107]
    cv2.imwrite(str(OUTPUT/'roof-rgb.webp'),rgb.astype('uint8')[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,95])
    # Remove the displaced facades and double roof images only from the
    # rendered fusion when massing is visible. Raw layers are not inpainted.
    shadow = mask.astype('uint8')
    for k in SKIP:
        cv2.fillPoly(shadow, [mask_ring(FOOTPRINTS[k].exterior,n)], 1)
    xshift = np.clip(np.rint(uv[:,:,0][mask]),0,n-1).astype(int)
    yshift = np.clip(np.rint(uv[:,:,1][mask]),0,n-1).astype(int)
    shadow[yshift,xshift]=1
    shadow = cv2.dilate(shadow,np.ones((5,5),'uint8'))
    keep = cv2.erode(mask.astype('uint8'),np.ones((10,10),'uint8'))
    edge = (shadow>0)&(keep==0)
    # Fill from actual adjacent ground, not from the pixels under a roof.
    rec = np.uint8(shadow)
    outside = ndimage.distance_transform_edt(rec,return_distances=False,return_indices=True)
    # Local contact shading at the foot of solid walls. This is a render
    # detail, never an input to a measured product or the swipe comparison.
    dist = cv2.distanceTransform(np.uint8(~mask),cv2.DIST_L2,5)*(S/n)
    contact = (1-.20*np.exp(-dist/.9)-.05*np.exp(-dist/3.0))[:,:,None]
    for season in ['summer','winter','spring','fall']:
        img = cv2.imread(str(TEX/f'fused_{season}.jpg'))[:,:,::-1].astype('float32')
        if season != 'winter':
            # Use more of the ortho's high-frequency detail for the 3D
            # rendering. The original fusion still controls the seasonal hue.
            detail = ortho - cv2.GaussianBlur(ortho,(0,0),3)
            img = img + .32*detail
        sample = img[tuple(outside)]
        sample = .55*cv2.GaussianBlur(sample,(0,0),3)+.45*sample
        mix = cv2.GaussianBlur(edge.astype('float32'),(0,0),1.3)[:,:,None]
        img = np.clip((img*(1-mix) + sample*mix)*contact,0,255).astype('uint8')
        cv2.imwrite(str(OUTPUT/f'ground-{season}.webp'),img[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,91])


if __name__ == '__main__':
    mesh()
    cover_and_color()
