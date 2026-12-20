import numpy as np, rasterio, json, sys, datetime as dt
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from concurrent.futures import ThreadPoolExecutor
import pystac_client, planetary_computer as pc
from aoi import *
import os
os.environ.setdefault("GDAL_HTTP_MAX_RETRY","4"); os.environ.setdefault("GDAL_HTTP_RETRY_DELAY","1")
os.environ["GDAL_DISABLE_READDIR_ON_OPEN"]="EMPTY_DIR"; os.environ["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"]=".tif,.TIF"
cat=pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1",modifier=pc.sign_inplace)
lb=ll_bounds()
def read(href,res,bands=None,resamp=Resampling.bilinear):
    n=int(round(SIZE/res)); tr=from_origin(X0,Y1,res,res)
    with rasterio.open(href) as src:
        with WarpedVRT(src,crs=f"EPSG:{EPSG}",transform=tr,width=n,height=n,resampling=resamp) as v:
            return v.read(bands) if bands else v.read()
os.makedirs("data/img",exist_ok=True)
which=sys.argv[1]
if which=="naip":
    items=list(cat.search(collections=["naip"],bbox=lb).items())
    out=[]
    for it in items:
        try:
            a=read(it.assets["image"].href,SIZE/2048,resamp=Resampling.cubic)
        except Exception as e: print("fail",it.id,e); continue
        np.save(f"data/img/naip_{it.datetime:%Y%m%d}.npy",a.astype(np.uint8))
        out.append(dict(id=it.id,date=f"{it.datetime:%Y-%m-%d}",gsd=it.properties.get("gsd"),bands=a.shape[0]))
        print(out[-1],flush=True)
    json.dump(out,open("data/naip.json","w"),indent=1)
if which in("s2","ls"):
    col="sentinel-2-l2a" if which=="s2" else "landsat-c2-l2"
    q=dict(collections=[col],bbox=lb,datetime="2023-01-01/2026-12-19")
    if which=="ls": q["query"]={"platform":{"in":["landsat-8","landsat-9"]}}
    items=list(cat.search(**q).items())
    print(len(items),flush=True)
    def proc(it):
        try:
            if which=="s2":
                pb=float(it.properties.get("s2:processing_baseline","0"))
                off=1000 if pb>=4 else 0
                bands={k:read(it.assets[k].href,10)[0].astype(np.float32) for k in ["B02","B03","B04","B08","B11"]}
                scl=read(it.assets["SCL"].href,10,resamp=Resampling.nearest)[0]
                if (bands["B04"]==0).mean()>0.05: return None
                refl={k:(v-off)/10000 for k,v in bands.items()}
                cloud=np.isin(scl,[3,8,9,10]); snowm=scl==11; nod=np.isin(scl,[0,1])
                rgb=np.stack([refl["B04"],refl["B03"],refl["B02"]]); nir=refl["B08"]; sw=refl["B11"]
                sun=90-float(it.properties.get("s2:mean_solar_zenith",it.properties.get("view:sun_elevation",0)))
                cc=float(it.properties.get("eo:cloud_cover",0))
            else:
                g=lambda k:read(it.assets[k].href,30)[0].astype(np.float32)
                qa=read(it.assets["qa_pixel"].href,30,resamp=Resampling.nearest)[0].astype(np.uint16)
                d={k:g(k)*0.0000275-0.2 for k in ["red","green","blue","nir08","swir16"]}
                if (qa==1).mean()>0.05 or (qa==0).mean()>0.05: return None
                cloud=((qa>>3)&1).astype(bool)|((qa>>1)&1).astype(bool)|((qa>>4)&1).astype(bool)
                snowm=((qa>>5)&1).astype(bool); nod=qa==1
                rgb=np.stack([d["red"],d["green"],d["blue"]]); nir=d["nir08"]; sw=d["swir16"]
                sun=float(it.properties.get("view:sun_elevation",0)); cc=float(it.properties.get("eo:cloud_cover",0))
            red,green=rgb[0],rgb[1]
            ndvi=(nir-red)/np.maximum(nir+red,1e-4); ndsi=(green-sw)/np.maximum(green+sw,1e-4)
            # snow from NDSI too (L2A SCL misses forest snow)
            snow2=(ndsi>0.4)&(green>0.1)
            date=it.datetime
            res=dict(id=it.id,date=f"{date:%Y-%m-%d}",time=f"{date:%H:%M}",platform=it.properties.get("platform"),
                cloud=float(cloud.mean()),snow=float((snowm|snow2).mean()),sun_elev=round(sun,1),scene_cloud=cc,
                ndvi=float(np.nanmedian(ndvi[~cloud])) if (~cloud).any() else None,
                ndsi=float(np.nanmedian(ndsi[~cloud])) if (~cloud).any() else None)
            np.savez_compressed(f"data/img/{which}_{date:%Y%m%d}_{it.id[-6:]}.npz",rgb=rgb.astype(np.float16),nir=nir.astype(np.float16),sw=sw.astype(np.float16),cloud=cloud,snow=snowm|snow2)
            res["file"]=f"{which}_{date:%Y%m%d}_{it.id[-6:]}"
            return res
        except Exception as e:
            print("fail",it.id,str(e)[:120],flush=True); return None
    with ThreadPoolExecutor(12) as ex: out=[r for r in ex.map(proc,items) if r]
    # dedupe by date keep lowest cloud
    best={}
    for r in out:
        k=r["date"]
        if k not in best or r["cloud"]<best[k]["cloud"]: best[k]=r
    out=sorted(best.values(),key=lambda r:r["date"])
    json.dump(out,open(f"data/{which}.json","w"),indent=1); print(which,len(out))
