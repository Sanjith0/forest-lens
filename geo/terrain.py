"""Build a georeferenced, offline topographic backdrop for the resort atlas.

The imagery is a cartographic rendering, not a claim about present conditions.
Samples for all layers share one square metre grid, WGS84 / UTM zone 13N.
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import os
import json

os.environ.update(GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_RETRY_DELAY="1",
                  GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_CACHEMAX="128")
import numpy as np
import rasterio as rio
from rasterio import warp, windows
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
import cv2
from PIL import Image
import planetary_computer as pc
import pystac_client

ROOT = Path(__file__).resolve().parents[1]
WD = ROOT / "data" / "atlas"
OUT = ROOT / "web" / "resort"
WD.mkdir(exist_ok=True, parents=True)
OUT.mkdir(exist_ok=True, parents=True)
CRS = "EPSG:32613"
N = 4096
LEFT, TOP, SPAN = 400000, 4378192, 16384
SOUTH, RIGHT = TOP - SPAN, LEFT + SPAN
GRID = from_origin(LEFT, TOP, SPAN / N, SPAN / N)
EXTENT = (LEFT, SOUTH, RIGHT, TOP)
BBOX = warp.transform_bounds(CRS, 4326, *EXTENT)
cv2.setNumThreads(3)


def catalog():
    return pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1",modifier=pc.sign_inplace)


def getdem():
    if (WD/"dem.npy").exists():
        return
    h=np.zeros((N,N),np.float32)
    for itm in catalog().search(collections=["3dep-seamless"], bbox=BBOX).items():
        if itm.properties["gsd"]!=10: continue
        print(itm.id, itm.properties["gsd"], flush=True)
        with rio.open(itm.assets["data"].href) as src:
            with WarpedVRT(src, crs=CRS, transform=GRID, width=N, height=N, resampling=Resampling.cubic) as vrt:
                zz = vrt.read(1)
                np.copyto(h,zz,where=(zz>1800)&(zz<4500))
        print(np.mean(h>0),h.min(),h.max(),flush=True)
    assert h.min() > 1800 and h.max()<4500
    print("Relief", h.min(), h.max(), flush=True)
    np.save(WD/"dem.npy",h)


def photo(it):
    cache=WD/(it.id+".npz")
    if not cache.exists():
        with rio.open(it.assets["image"].href) as src:
            box=warp.transform_bounds(src.crs,CRS,*src.bounds)
            x1,y1 = max(LEFT,box[0]), max(SOUTH,box[1])
            x2,y2 = min(RIGHT,box[2]), min(TOP,box[3])
            if x2-x1<8 or y2-y1<8: return
            # Read the available overviews first. Resample once onto the map's grid.
            win=windows.from_bounds(*warp.transform_bounds(CRS,src.crs,x1,y1,x2,y2),src.transform)
            scale=3.0
            nx = int(np.ceil((x2-x1)/scale)); ny = int(np.ceil((y2-y1)/scale))
            img=src.read([1,2,3,4],window=win,out_shape=(4,ny,nx),resampling=Resampling.bilinear)
            srcGrid=src.window_transform(win)*rio.Affine.scale(win.width/nx,win.height/ny)
            np.savez(cache,img=img,geotransform=tuple(srcGrid)[:6],crs=str(src.crs))
        print("Aerial",it.id,flush=True)
    return cache


def getnaip():
    if (WD/"naip.npy").exists(): return
    items = list(catalog().search(collections=["naip"],bbox=BBOX,datetime="2023-01-01/2023-12-31").items())
    print(len(items),"aerial tiles",flush=True)
    with ThreadPoolExecutor(4) as pool:
        tiles=sorted([f for f in pool.map(photo,items) if f],key=lambda f: "20230831" in f.name)
    dst=np.zeros((4,N,N),np.uint8)
    for f in tiles:
        z=np.load(f)
        warp.reproject(z["img"],dst,src_crs=str(z["crs"]),src_transform=rio.Affine(*z["geotransform"]),
           src_nodata=0,dst_crs=CRS,dst_transform=GRID,init_dest_nodata=False,resampling=Resampling.bilinear)
    gaps=np.mean(dst[0]==0)
    print("NAIP gaps",gaps,flush=True)
    assert gaps < 0.001
    np.save(WD/"naip.npy",dst)
    (WD/"tiles.json").write_text(json.dumps([t.stem for t in tiles]))


def snowimage(it):
    f=WD/(it.id+".npz")
    if not f.exists():
        a=[]
        for band in ["B04","B03","B02","SCL"]:
            with rio.open(it.assets[band].href) as src:
                with WarpedVRT(src,crs=CRS,transform=from_origin(LEFT,TOP,SPAN/1638,SPAN/1638),width=1638,height=1638,
                              resampling=(Resampling.nearest if band=="SCL" else Resampling.bilinear)) as vrt:
                    a.append(vrt.read(1))
        rgb=(np.stack(a[:3],-1).astype("float32")-1000)/10000
        mask=np.isin(a[3],[0,1,3,8,9,10])
        rgb[mask]=np.nan
        print("Winter",it.id,"excluded",round(100*mask.mean(),2),"%",flush=True)
        np.savez(f,rgb=rgb)
    return np.load(f)["rgb"]


def getwinter():
    if (WD/"snow.npy").exists(): return
    dates = ["2023-02-10","2024-02-05","2024-12-06","2025-02-19","2026-01-15","2026-02-04"]
    ids=[s["id"] for s in json.loads((ROOT/"data"/"s2.json").read_text()) if s["date"] in dates]
    items=list(catalog().search(collections=["sentinel-2-l2a"],ids=ids).items())
    assert len(items)==6
    with ThreadPoolExecutor(3) as pool:
        x=np.stack(list(pool.map(snowimage,items)))
    comp=np.nanmedian(x,axis=0)
    print("Winter valid",np.isfinite(comp).mean(),np.nanmin(comp),np.nanmax(comp),flush=True)
    assert np.isfinite(comp).mean()>0.999
    for k in range(3):
        r=comp[:,:,k].copy()
        if not np.isfinite(r).all():
            invalid=~np.isfinite(r)
            r[invalid]=0
            comp[:,:,k]=cv2.inpaint(r,invalid.astype(np.uint8),5,cv2.INPAINT_NS)
    np.save(WD/"snow.npy",comp)
    (WD/"winter.json").write_text(json.dumps(ids))


def prepare():
    with ThreadPoolExecutor(3) as ex:
        r=[ex.submit(fn) for fn in [getdem,getnaip,getwinter]]
        for job in r: job.result()


if __name__=="__main__":
    prepare()
