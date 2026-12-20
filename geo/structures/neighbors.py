"""Render-only surroundings for Peak 9. Run after horizon.py and rebuild.py.

XY outlines: Summit County Government, Colorado, Building Footprints 2026.
No address or parcel data. Heights, roof pitch and wall tones are inferred,
not LiDAR measurements. Tree locations are a visual distribution over 2023
NAIP vegetation patches, not survey observations. Everything is clipped outside
the 700 m scan and is excluded from site analysis, picking and inventory counts.
"""
from pathlib import Path
import json
import math
import struct
from subprocess import check_output

import cv2
import matplotlib.tri as tri
import numpy as np
import shapely as sh
from shapely.affinity import affine_transform
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / 'web/data'
SITE = WEB / 'site'
ATLAS = ROOT / 'data/atlas'
URL = ('https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/'
       'Building_Footprints_2026/FeatureServer/0/query?geometry='
       '409104%2C4369236%2C410704%2C4370836&geometryType=esriGeometryEnvelope'
       '&inSR=32613&outFields=OBJECTID&outSR=32613&f=geojson')
RNG = np.random.default_rng(92026)
CLIP = sh.box(-800,-800,800,800) - sh.box(-350,-350,350,350)
AIR = np.load(ATLAS/'town_1m.npy',mmap_mode='r')
DEM = np.load(ATLAS/'dem.npy',mmap_mode='r')
PALETTE = [(151,112,82),(170,143,116),(135,109,89),(146,122,100),
           (152,102,81),(183,162,130),(152,139,115),(148,136,121)]


def terrain():
    # Use the very same 3DEP triangles as web/horizon.js, including the first
    # fan stitching the 2 m LiDAR edge to the progressively coarser 3DEP mesh.
    core = np.fromfile(WEB/'terrain.bin','<f4').reshape(351,351)
    xyz, faces, vi = [], [], {}
    for face,edge in enumerate((core[0],core[:,-1],core[-1,::-1],core[::-1,0])):
        for j,r in enumerate(np.geomspace(350,6300,121)):
            if r > 850:
                break
            a = np.linspace(-r,r,176 if j else 351)
            x,z = a,np.full_like(a,-r)
            for _ in range(face):
                x,z = -z,x
            if j:
                dx = np.float32((9904+x)/4-.5)[None,:]
                dz = np.float32((8156+z)/4-.5)[None,:]
                y = np.rint(cv2.remap(DEM,dx,dz,cv2.INTER_LINEAR)[0]*10)/10-2922
            else:
                y = edge
            curr = []
            for xx,yy,zz in zip(x,y,z):
                key = round(xx,7),round(zz,7)
                if key not in vi:
                    vi[key] = len(xyz)
                    xyz.append((xx,yy,zz))
                curr.append(vi[key])
            if j:
                for i in range(175):
                    l,h = curr[i:i+2]
                    if j == 1:
                        u,v,w = prev[2*i:2*i+3]
                        faces.extend(((u,l,v),(v,l,h),(v,h,w)))
                    else:
                        u,v = prev[i:i+2]
                        faces.extend(((u,l,v),(v,l,h)))
            prev = curr
    x,y,z = np.array(xyz).T
    return tri.LinearTriInterpolator(tri.Triangulation(x,z,faces),y)


def pieces(p):
    return [q for q in sh.get_parts(p) if q.geom_type=='Polygon' and q.area>0.005]


def roof_color(p):
    # Local NAIP roof imagery offset found by alignment.py (+2.2 east, .4 south).
    x0,z0,x1,z1 = p.bounds
    x,z = np.meshgrid(np.arange(x0,x1,1),np.arange(z0,z1,1))
    m = sh.contains_xy(p,x,z)
    if not m.any():
        x,z = np.array(p.representative_point().xy)
    else:
        x,z = x[m],z[m]
    a = AIR[:,(1536+z+.4).astype(int),(1536+x+2.2).astype(int)].astype(float)
    keep = a[3]-a[0] < 0.24*(a[3]+a[0])
    rgb = np.median(a[:3,keep] if keep.any() else a[:3],axis=1)
    # Keep real ochres, zinc and terracotta without baked-in aerial shadows.
    return .82*rgb.clip(42,205)+.18*np.array([76,81,89])


def beaver_wings(p):
    # Separate the two lodging bars, terrace, narrow bridge and pool rooms
    # visible on the 1 m NAIP mosaic, only within county polygon 21211.
    # Heights in local metres are inferred from the adjacent measured tower,
    # not a measurement of any outlying wing. Preserve narrow open gaps.
    c,s = math.cos(.364),math.sin(.364)
    for u0,u1,v0,v1,top in [
        (-10,34,-10,26,74.5),(34,64,-10,26,71.5),(64,90,-10,26,69.5),
        (-10,90,26,60,54.0),(90,132,-10,60,54.2),
        (132,180,-10,30,67.5),(132,180,30,63,69),(132,180,63,89,66.5),
        (105,180,89,115,55.2)
    ]:
        bounds = affine_transform(sh.box(u0,v0,u1,v1),[-c,s,s,c,-350,64])
        for part in pieces(p.intersection(bounds)):
            if part.area>4:
                yield sh.orient_polygons(part,exterior_cw=True),top


def building(p,ground,area,peak,beaver=None):
    # Encoded as independently shaded roof triangles and extruded wall edges.
    xz = sh.get_coordinates(sh.segmentize(p,2.5))
    g = ground(*xz.T)
    assert not np.ma.getmaskarray(g).any()
    g = np.asarray(g)
    base = g.min()-1.4
    center = p.centroid
    commercial = (-210<center.x<560 and center.y<-350 and area>550)
    size = np.interp(area,[12,65,140,330,800,2000,6000],[2.7,3.8,4.9,6.1,7.6,10.5,13.5])
    h = size*RNG.uniform(.82,1.13)*(.73 if commercial else 1)
    eave = max(g.max()+2.2,np.median(g)+h)
    if peak is not None: # Continue a clipped core volume without a second tall step.
        eave = max(g.max()+2,min(peak-2.0,eave+5))
    if beaver:
        eave = max(g.max()+2,beaver)
    wall = np.array(PALETTE[RNG.integers(len(PALETTE))],float)
    rgb = roof_color(p)
    wall = .91*wall+.09*rgb
    if beaver:
        wall = np.array([177,143,109])
    # Fold each house along its long oriented axis, not a north-up grid.
    # Break larger residential wings into parallel ridges; commercial and
    # resort complexes retain shallower pitches and flat roof terraces.
    box = np.array(p.minimum_rotated_rectangle.exterior.coords)
    edges = np.diff(box,axis=0)
    axis = edges[np.argmax(np.linalg.norm(edges,axis=1))]
    axis /= np.linalg.norm(axis)
    normal = np.array([-axis[1],axis[0]])
    lo,hi = min(box@normal),max(box@normal)
    width = hi-lo
    gable = not beaver and area<1650 and (not commercial or area<710) and width>2
    folds = max(1,round(width/16)) if gable else 1
    span = width/folds
    rise = min(4.1,span*RNG.uniform(.19,.32)) if gable else 0.
    ridges = np.linspace(lo,hi,2*folds+1)[1:-1] if gable else []
    def height(v):
        return eave + rise*(1.-abs(2*((v-lo)/span%1.)-1.))
    # Richer color contrast without inventing a specific historic finish.
    rgb = np.clip(rgb*RNG.uniform(.84,1.03),39,202)
    if gable:
        rgb *= .88
    style = 1 if beaver else 2 if area>800 else 0
    walls, roofs = bytearray(), bytearray()
    for ring in [p.exterior,*p.interiors]:
        coords = np.asarray(ring.coords)
        for a,b in zip(coords,coords[1:]):
            dx,dz = b-a
            norm = max(.01,math.hypot(dx,dz))
            lum = .83+.24*(dx*.72-dz*.69)/norm
            v0,v1 = a@normal,b@normal
            cuts = [0]+sorted((r-v0)/(v1-v0) for r in ridges if min(v0,v1)<r<max(v0,v1))+[1]
            for s,t in zip(cuts,cuts[1:]):
                l,r = a+s*(b-a),a+t*(b-a)
                vertices = np.array([*l,*r,base,height(l@normal),height(r@normal),eave])
                walls += struct.pack('<8h4B',*np.rint(vertices*32).astype(int),
                                     *np.rint(wall*lum).astype(int),style)
    faces = [p]
    if gable:
        faces = []
        for va,vb in zip([lo-1,*ridges],[*ridges,hi+1]):
            window = affine_transform(sh.box(-1500,va,1500,vb),[*axis[:1],normal[0],axis[1],normal[1],0,0])
            faces.extend(pieces(p.intersection(window)))
    for poly in faces:
        for t in sh.get_parts(sh.constrained_delaunay_triangles(poly)):
            xyz = np.array([(x,height(np.dot((x,z),normal)),z)
                            for x,z in list(t.exterior.coords)[:3]])
            n = np.cross(xyz[1]-xyz[0],xyz[2]-xyz[0])
            n *= np.sign(n[1])/max(.001,np.linalg.norm(n))
            lum = .43 + .76*max(0,n @ [.51,.72,.47])
            x,_,z = xyz.mean(axis=0)
            sample = AIR[:,int(1536+z+.4),int(1536+x+2.2)].astype(float)
            tint = rgb if sample[3]>sample[0]*1.6 else .84*rgb+.16*sample[:3]
            roofs += struct.pack('<9h4B',*np.rint(xyz.ravel()*32).astype(int),
                                 *np.rint((tint*lum).clip(25,245)).astype(int),round(180*lum))
    return walls,roofs


def conifers(ground,blocked):
    # More density along the scan boundary. Patch support suppresses isolated
    # shadow pixels, while radiometric and local-contrast tests reject lawns.
    x,z = np.meshgrid(np.arange(-794,795,4),np.arange(-794,795,4))
    x,z = [v.ravel()+RNG.uniform(-1.65,1.65,v.size) for v in (x,z)]
    r,g,b,n = AIR[:,736:2336,736:2336].astype('float32')
    ndvi = (n-r)/(n+r+1)
    canopy = (ndvi>.255)&(r<83)&(g>r+5)&(g>b+3)&(n>65)
    support = cv2.blur(canopy.astype('float32'),(13,13))
    j,i = (z+800).astype(int),(x+800).astype(int)
    d = np.maximum(abs(x),abs(z))
    density = np.interp(d,[350,422,540,700,800],[1.,.93,.63,.48,.04])
    mask = ((d>354)&canopy[j,i]&(support[j,i]>.17)&
            (RNG.random(len(i))<density)&
            (blocked[(z+800).astype(int),(x+800).astype(int)]==0))
    x,z = x[mask],z[mask]
    y = ground(x,z)
    assert not np.ma.getmaskarray(y).any()
    out = bytearray()
    for xx,yy,zz in zip(x,y,z):
        h = RNG.triangular(5,12.5,21)
        radius = min(3.25,h*RNG.uniform(.155,.255))
        out += struct.pack('<3h4B',round(xx*32),round(yy*32),round(zz*32),
                           round(h*10),round(radius*50),RNG.integers(256),RNG.integers(256))
    return out


def main():
    raw = json.loads(check_output(['curl','-fsSL','--max-time','60',URL]))
    assert raw['crs']['properties']['name']=='EPSG:32613' and not raw.get('exceededTransferLimit')
    heights = {b['id']:b['peak'] for b in json.loads((SITE/'blocks.json').read_text())['buildings']}
    ground = terrain()
    blocked = np.zeros((1600,1600),'uint8')
    walls,roofs,count = bytearray(),bytearray(),0
    for f in sorted(raw['features'],key=lambda f:f['id']):
        assert f['properties']=={'OBJECTID':f['id']}
        # Match exactly the shared empirical offset used by rebuild.py.
        footprint = affine_transform(shape(f['geometry']),[1,0,0,-1,-409904+.6,4370036+.6])
        for p in pieces(footprint.intersection(CLIP)):
            if p.area < 9:
                continue
            cv2.fillPoly(blocked,[np.rint(np.array(p.exterior.coords)+800).astype('int32')],1)
            # Simplify first, then reclip to avoid a shortcut across a plot corner.
            for q in pieces(p.simplify(.68).intersection(CLIP)):
                if q.area < 9:
                    continue
                q = sh.orient_polygons(q,exterior_cw=True)
                volumes = beaver_wings(q) if f['id']==21211 else [(q,None)]
                for mass,top in volumes:
                    w,r = building(mass,ground,footprint.area,heights.get(f['id']),top)
                    walls.extend(w)
                    roofs.extend(r)
                    count += 1
    trees = conifers(ground,cv2.dilate(blocked,np.ones((7,7),'uint8')))
    # Bit 0: envelope-inferred heights. Bit 1: vegetation is illustrative.
    counts = len(walls)//20,len(roofs)//22,len(trees)//10
    content = struct.pack('<4s4I',b'P9N2',3,*counts) + walls + roofs + trees
    print(count,'volumes, walls/roofs/trees',counts,len(content),'bytes')
    assert len(content)<1350000
    (SITE/'outskirts.bin').write_bytes(content)


if __name__=='__main__':
    main()
