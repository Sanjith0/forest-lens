"""Check footprint registration against first-return heights and 2023 NAIP.
Run python geo/structures/alignment.py [input.geojson]. Outputs stay in data/.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from shapely import box
from shapely.geometry import shape

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TMP = ROOT / "data/buildings/footprints"
TMP.mkdir(parents=True, exist_ok=True)
X, Y, S = 409554, 4370386, 700
SITE = box(X, Y-S, X+S, Y)
C = 5  # pixels/m
R = 4*C
N = S*C


def pixels(ring, px=C, margin=0):
    xy = np.array(ring.coords)
    return np.rint((xy - [X, Y]) * [px, -px] + margin - .5).astype('int32')


def first_returns():
    a = np.load(ROOT / "data/points_raw.npy", mmap_mode='r')
    h = np.load(ROOT / "data/hag.npy")
    keep = (a[:, 4] == 1) & (a[:, 3] != 7) & (h < 50)
    x, y = a[keep, :2].T
    # Positive above 2 m; negative below. Direct signed counts, no image labels.
    i = np.floor((Y-y)*C+R).astype(int)
    j = np.floor((x-X)*C+R).astype(int)
    ok = (i >= 0) & (j >= 0) & (i < N+2*R) & (j < N+2*R)
    score = np.zeros((N+2*R,)*2, 'float32')
    np.add.at(score, (i[ok], j[ok]), np.where(h[keep][ok] >= 2, 1., -1.))
    return cv2.GaussianBlur(score, (0,0), 0.32*C)


def check(path):
    data = json.loads(path.read_text())
    polygons = {f['id']: shape(f['geometry']) for f in data['features']}
    score = first_returns()
    image = cv2.imread(str(ROOT / 'web/data/tex/naip_2023.jpg'))
    im = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    edges = cv2.resize(cv2.Canny(im, 40, 100), (N,N)).astype('float32')/255.
    edges = cv2.copyMakeBorder(edges,R,R,R,R,cv2.BORDER_CONSTANT,value=0)
    edges = cv2.GaussianBlur(edges,(0,0), .32*C)
    hmap = np.zeros((2*R+1,)*2)
    emap = np.zeros_like(hmap)
    shifts = {}
    for bid, p in polygons.items():
        rings = [p.exterior, *p.interiors]
        ij = [pixels(r) for r in rings]
        for r in rings:
            cv2.polylines(image, [pixels(r, image.shape[0]/S)], True, (0,255,255), 1, cv2.LINE_AA)
        center = p.intersection(SITE).representative_point()
        loc = (int((center.x-X)*image.shape[0]/S)-13, int((Y-center.y)*image.shape[0]/S)+3)
        for width, col in [(2,0),(1,255)]:
            cv2.putText(image,str(bid),loc,cv2.FONT_HERSHEY_PLAIN,.66,(col,)*3,width,cv2.LINE_AA)
        x,y,w,h = cv2.boundingRect(ij[0])
        x0,y0,x1,y1 = max(0,x),max(0,y),min(N,x+w),min(N,y+h)
        if x1<=x0 or y1<=y0:
            continue
        mask = np.zeros((y1-y0, x1-x0),'float32')
        local = [q-[x0,y0] for q in ij]
        cv2.fillPoly(mask, local, 1.)
        outline = cv2.polylines(np.zeros_like(mask), local, True, 1., 1)
        crop = np.s_[y0:y1+2*R, x0:x1+2*R]
        hfit = cv2.matchTemplate(score[crop],mask,cv2.TM_CCORR)
        efit = cv2.matchTemplate(edges[crop],outline,cv2.TM_CCORR)
        if SITE.contains(p) and p.area > 100:
            hmap += hfit
            emap += efit
        shifts[bid] = dict(area=round(p.area,1), inside=SITE.contains(p),
                           lidar=best(hfit),naip=best(efit))
    cv2.imwrite(str(TMP/'overlay.jpg'),image,[cv2.IMWRITE_JPEG_QUALITY,95])
    subset = [v for v in shifts.values() if v['inside'] and v['area']>100]
    aggregate = dict(total=len(polygons),n_fit=len(subset),
                     inside=sum(SITE.contains(p) for p in polygons.values()),
                     covered_m2=round(sum(p.intersection(SITE).area for p in polygons.values()),1),
                     lidar_best=best(hmap),naip_best=best(emap))
    for src in ['lidar','naip']:
        offsets = np.array([v[src] for v in subset])
        aggregate[src+'_median_xy'] = np.median(offsets,axis=0).tolist()
        aggregate[src+'_radial_p50_p90'] = np.percentile(np.linalg.norm(offsets,axis=1),[50,90]).round(2).tolist()
    (TMP/'shifts.json').write_text(json.dumps(dict(aggregate=aggregate,by_id=shifts),indent=2))
    print(aggregate)


def best(fit):
    i,j = np.unravel_index(fit.argmax(),fit.shape)
    return [float(j-R)/C, float(R-i)/C]


if __name__ == '__main__':
    check(Path(sys.argv[1]) if len(sys.argv)>1 else HERE/'footprints.geojson')
