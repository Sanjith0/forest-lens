"""Build the full 3D resort surface. Run python -B geo/structures/range.py.

Inputs: geo/terrain.py's cached 3DEP, USDA NAIP and six Sentinel-2 snow
acquisitions plus the 1 m town crop from near_aerial(). No atlas
or plot data is rewritten. Coordinates are local east/south metres from
409904,4370036 in EPSG:32613. The renderer uses Y up.
"""
from pathlib import Path
import sys
import struct
import numpy as np
import cv2

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT/'data/atlas'
DEST = ROOT/'web/data/site'
DEST.mkdir(parents=True,exist_ok=True)
DEM = np.load(SRC/'dem.npy',mmap_mode='r')
cv2.setNumThreads(3)
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from render_atlas import texture

RINGS = np.geomspace(350.,6300.,121)[:37]
R = RINGS[-1]
M = 88
# Texture knots: 1.1 m within town, 2 m in its transition band, 3.75 m on
# the mountain (native 4 m NAIP mosaic), 10–11 m on the distant horizon.
# Every knot outside of town coincides exactly with a row of mesh vertices.
X = [-9900,-6153,-1353,-R,R,1353,6476]
Z = [-8152,-3553,-1353,-R,R,1353,3553,8224]
U = [0,352,1632,1888,3360,3616,4096]
V = [0,448,1024,1280,2816,3072,3648,4096]


def axis(knots, counts):
    out = []
    for a,b,n in zip(knots,knots[1:],counts):
        t = np.linspace(0,1,n+1)[:-1]
        # Outer context gradually coarsens from 20 m to ~150 m.
        if a == knots[0]:
            t = 1-(.22*(1-t)+.78*(1-t)**2)
        if b == knots[-1]:
            t = .22*t+.78*t*t
        out.extend(a+(b-a)*t)
    return np.array(out+[knots[-1]],dtype='<f4')


def altitude(x,z):
    dx,dz = np.broadcast_arrays((9904+x)/4-.5,(8156+z)/4-.5)
    a = cv2.remap(DEM,np.float32(dx),np.float32(dz),cv2.INTER_LINEAR)
    assert 2000 < a.min() < a.max() < 4600
    return np.rint(a*10).astype('<u2')


def mesh():
    xs = axis(X,[45,240,26,M,26,58])
    zs = axis(Z,[54,110,26,M,26,110,54])
    # Retain all original j=1..35 rings, including the buried wall bases
    # and conifer roots of neighbors.py. j=0 is provided live by groundAt.
    a = np.linspace(-1,1,176)
    r = RINGS[1:-1,None]
    x,z = np.broadcast_arrays(a*r,-r)
    close = []
    for _ in range(4):
        close.append(altitude(x,z))
        x,z = -z,x
    assert np.allclose(xs[311:400],np.linspace(-R,R,M+1))
    assert np.allclose(zs[190:279],np.linspace(-R,R,M+1))
    # Fixed header, then texture knots and original 32-bit grid coordinates.
    # Store the complete grid for O(1) cell lookup; its central opening isn't drawn.
    with (DEST/'ranges.bin').open('wb') as f:
        f.write(struct.pack('<4s7I',b'BRK2',len(xs),len(zs),311,190,M,len(X),len(Z)))
        for values in (X,U,Z,V,xs,zs,RINGS):
            np.asarray(values,dtype='<f4').tofile(f)
        np.stack(close).tofile(f)
        altitude(xs[None,:],zs[:,None]).tofile(f)
    print('Resort grid',len(xs),len(zs),'inner extent',R,'m',flush=True)


def near_aerial():
    """Resample only the close range of the 2023 ortho to 1 m pixels.

    The larger atlas mosaic was made at 4 m resolution for distant ranges.
    Re-using that at the survey boundary produces an abrupt detail change.
    """
    cache=SRC/'town_1m.npy'
    if not cache.exists():
        import os
        os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='2')
        import pystac_client
        import planetary_computer as pc
        import rasterio as rio
        from rasterio.warp import transform_bounds
        from rasterio.vrt import WarpedVRT
        from rasterio.transform import from_origin
        from rasterio.enums import Resampling
        box=(409904-1536,4370036-1536,409904+1536,4370036+1536)
        grid=from_origin(box[0],box[3],1,1)
        cat=pystac_client.Client.open('https://planetarycomputer.microsoft.com/api/stac/v1',
                                     modifier=pc.sign_inplace)
        geom=transform_bounds('EPSG:32613', 'EPSG:4326', *box)
        items=list(cat.search(collections=['naip'],bbox=geom,datetime='2023-01-01/2023-12-31').items())
        dest=np.zeros((4,3072,3072),np.uint8)
        for item in items:
            print('Town ortho:', item.id,flush=True)
            with rio.open(item.assets['image'].href) as src:
                with WarpedVRT(src,crs='EPSG:32613',transform=grid,width=3072,height=3072,
                               resampling=Resampling.bilinear) as vrt:
                    band=vrt.read([1,2,3,4])
                    np.copyto(dest,band,where=band[0:1]>0)
        assert np.mean(dest[0]>0)>.999
        np.save(cache,dest)
    return np.load(cache,mmap_mode='r')


def colors():
    # Use the same terrain-aware cast shadows, illumination, NAIP detail and
    # seasonal composite as the existing ski atlas, without its camera or haze.
    winter,summer = texture(DEM)
    near = near_aerial()
    pixel = np.arange(4096)+.5
    xs = np.interp(pixel,U,X).astype('float32')
    zs = np.interp(pixel,V,Z).astype('float32')
    # Prefilter the outer context only: avoid sparsely sampling a dense
    # mosaic while preserving native contrast throughout the ski runs.
    xx,zz = np.meshgrid((9904+xs)/4-.5,(8156+zs)/4-.5)
    i = np.flatnonzero(abs(xs)<1535)
    j = np.flatnonzero(abs(zs)<1535)
    win = np.s_[j[0]:j[-1]+1,i[0]:i[-1]+1]
    x,z = np.meshgrid(xs[i],zs[j])
    rad = np.maximum(abs(x),abs(z))
    t = np.clip((rad-905.)/595.,0,1)
    t = (t*t*(3-2*t))[:,:,None]
    # Preserve the original close-range tonality and high-frequency detail.
    town = cv2.remap(near.transpose(1,2,0),x+1535.5,z+1535.5,cv2.INTER_LINEAR)
    r,g,b,n = town.transpose(2,0,1).astype('float32')
    veg = np.clip(((n-r)/np.maximum(1,n+r)-.14)*3.3,0,1)
    lum = (r+g+b)/3
    detail = lum-cv2.GaussianBlur(lum,(0,0),1.35)
    dry = town[:,:,:3]*np.float32([.93,1.03,1.02])+np.float32([3,6,7])
    dry += veg[:,:,None]*[1,6,0]+detail[:,:,None]*.23
    snow = np.load(SRC/'snow.npy',mmap_mode='r')
    a = cv2.remap(snow,(x+9904)/16384*snow.shape[1]-.5,
                  (z+8156)/16384*snow.shape[0]-.5,cv2.INTER_LINEAR).mean(axis=2)
    amount = (np.maximum(0,a-.032)/.86)**.57
    amount = np.clip(amount+(1.02-amount)*detail/200,0,1)[:,:,None]
    ice = (dry*.48+np.float32([12,23,30]))*(1-amount)+amount*np.float32([236,240,245])
    for name,far,local in [('summer',summer,dry),('winter',winter,ice)]:
        img = cv2.remap(far,xx,zz,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        outer = cv2.remap(cv2.GaussianBlur(far,(0,0),.91),xx,zz,cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_REPLICATE)
        img[:V[1]] = outer[:V[1]]
        img[V[-2]:] = outer[V[-2]:]
        img[:,:U[1]] = outer[:,:U[1]]
        img[:,U[-2]:] = outer[:,U[-2]:]
        img[win] = np.clip(local*(1-t)+img[win]*t,0,255)
        # Fill the invisible area with terrain so far-view mipmaps do not
        # bleed a solid square into the edge of the measured LiDAR terrain.
        path = DEST/f'distance-{name}.webp'
        assert cv2.imwrite(str(path),img[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,86])
        print(name,round(path.stat().st_size/1e6,2),'MB',flush=True)


if __name__=='__main__':
    mesh()
    colors()
