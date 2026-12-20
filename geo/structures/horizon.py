"""Generate a low-detail 3DEP/NAIP context ring around the 700 m local scene.

Run after geo/terrain.py. The four panels share the north-up grid used in
web/horizon.js. No satellite tiles or access tokens are needed in the app.
"""
from pathlib import Path
import numpy as np
import cv2

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'data/atlas'
DEST = ROOT / 'web/data/site'
DEST.mkdir(exist_ok=True)
DEM = np.load(SRC/'dem.npy', mmap_mode='r')
AIR = np.load(SRC/'naip.npy', mmap_mode='r')
X, Y = 409904-400000, 4378192-4370036
R = 6300
M = 490
N = 3072
cv2.setNumThreads(3)


def sample(a, e, s):
    dx, dy = np.broadcast_arrays((X+e)/16384 * a.shape[1]-.5,
                                 (Y+s)/16384 * a.shape[0]-.5)
    return cv2.remap(a, np.float32(dx), np.float32(dy), cv2.INTER_LINEAR)


def mesh():
    # Each of the 4 faces starts at 175 cells along the plot edge. The viewer
    # joins the first ring to 350 actual LiDAR intervals on each edge.
    axis = np.linspace(-1,1,176)
    radius = np.geomspace(350,R,121)[:,None]
    x, z = np.broadcast_arrays(radius*axis, -radius)
    panels = []
    for i in range(4):
        panels.append(sample(DEM,x,z))
        x,z = -z,x
    heights=np.array(panels)
    assert 2200 < heights.min() < heights.max() < 4600
    np.rint(heights*10).astype('<u2').tofile(DEST/'ranges.bin')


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
    # Keep detail near the plaza without shipping a second full-size map.
    # The edge of the 3DEP extract has ~13 m pixels, its centre ~1.0 m.
    dist=M*np.sinh((2*(np.arange(N)+.5)/N-1)*np.arcsinh(R/M))
    x,z=dist[None,:],dist[:,None]
    near=near_aerial()
    k=np.count_nonzero(dist<=-1536)
    ix=dist[k:-k].astype('float32')
    xx,yy=np.meshgrid(1535.5+ix,1535.5+ix)
    weight=np.clip((1534-np.maximum(abs(ix[:,None]),abs(ix[None,:])))/240,0,1)
    def band(index):
        a=sample(AIR[index],x,z).astype('float32')
        a[k:-k,k:-k]=weight*cv2.remap(near[index],xx,yy,cv2.INTER_LINEAR)+(1-weight)*a[k:-k,k:-k]
        return a
    rgb=np.stack([band(i) for i in range(3)],axis=-1)
    infrared=band(3)
    snow=sample(np.load(SRC/'snow.npy'),x,z).mean(axis=-1).clip(0,1)
    # Summer: retain aerial texture and temper sensor cast on soil and roads.
    ndvi=(infrared-rgb[:,:,0])/np.maximum(1,infrared+rgb[:,:,0])
    veg=((ndvi-.14)*3.3).clip(0,1)
    luma=rgb.mean(axis=-1)
    fine=luma-cv2.GaussianBlur(luma,(0,0),1.35)
    summer=rgb*np.float32([.93,1.03,1.02])+np.float32([3,6,7])+fine[:,:,None]*.23
    summer += veg[:,:,None]*[1,6,0]
    # Winter: high-frequency aerial + the same 6 Sentinel-2 medians as
    # the ski atlas. Neither seasonal layer implies current snow conditions.
    amount=(np.maximum(0,snow-.032)/.86)**.57
    amount=np.clip(amount+(1.02-amount)*fine/200.,0,1)[:,:,None]
    winter=(summer*.48+np.float32([12,23,30]))*(1-amount)+amount*np.float32([236,240,245])
    for layer,col in [('summer',summer),('winter',winter)]:
        # The local model supplies all pixels in the central square.
        col[np.maximum(abs(x),abs(z))<332]=[112,116,109]
        image=np.uint8(np.clip(col,0,255))
        assert cv2.imwrite(str(DEST/f'distance-{layer}.webp'),image[:,:,::-1],
                           [cv2.IMWRITE_WEBP_QUALITY,83])


if __name__=='__main__':
    mesh()
    colors()
