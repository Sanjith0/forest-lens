import numpy as np, json, glob, datetime as dt
from PIL import Image
from scipy import ndimage as ndi
from skimage.transform import resize
from skimage.registration import phase_cross_correlation
from aoi import *
OUT="web/data/tex"; HR=2048; PX=SIZE/HR
def save_jpg(arr01,name,q=86):
    Image.fromarray((np.clip(arr01,0,1)*255).astype(np.uint8)).save(f"{OUT}/{name}.jpg",quality=q)
def tone(refl):  # reflectance -> display, shared across providers (Reinhard-style, keeps snow detail)
    v=np.clip(refl,0,None)
    return np.clip(1.2*v/(v+0.2),0,1)**0.95
# ---------- hi-res sources + co-registration to NAIP 2023
naip=json.load(open("data/naip.json"))
ref=np.load("data/img/naip_20230831.npy").astype(np.float32)/255
lum=lambda im:im[:3].mean(0)
reflum=lum(ref)
hires=[]
def coreg(im,name):
    sh,err,_=phase_cross_correlation(ndi.sobel(reflum),ndi.sobel(lum(im)),upsample_factor=10)
    if np.hypot(*sh)*PX>3.0:   # implausible peak: keep source geometry, flag it
        return im,None
    im2=np.stack([ndi.shift(b,sh,order=1,mode="nearest") for b in im])
    return im2,[round(float(sh[1]*PX),2),round(float(-sh[0]*PX),2)]
for d in naip:
    im=np.load(f"data/img/naip_{d['date'].replace('-','')}.npy").astype(np.float32)/255
    shift=[0,0]
    if d['date']!="2023-08-31": im,shift=coreg(im,d['date'])
    key="naip_"+d['date'][:4]
    save_jpg(im[:3].transpose(1,2,0),key)
    nd=(im[3]-im[0])/np.maximum(im[3]+im[0],1e-3)
    hires.append(dict(key=key,provider="USDA NAIP",sensor="NAIP aerial (Leica ADS)",date=d['date'],gsd=d['gsd'],bands="RGB+NIR",shift_m=shift,ndvi_canopy=None))
    d["_nd"]=nd
es=np.load("data/img/esri.npy").astype(np.float32)/255
es,sh=coreg(es,"esri")
save_jpg(es.transpose(1,2,0),"vantor_2025")
hires.append(dict(key="vantor_2025",provider="Vantor (Maxar) via Esri World Imagery",sensor="Vivid mosaic, WorldView-class",date="2025-07-27",gsd=0.34,bands="RGB",shift_m=sh,stated_accuracy_m=8.47))
print("coreg",[(h['key'],h['shift_m']) for h in hires])
# ---------- canopy mask
chm=np.load("data/chm05.npy"); chm_hr=resize(chm,(HR,HR),order=1)
nd23=naip[0]["_nd"] if naip[0]['date']=="2023-08-31" else None
canopy=(chm_hr>2.0)&(ndi.median_filter(nd23,3)>0.15)
canopy=ndi.binary_opening(canopy,iterations=1)
Image.fromarray((canopy*255).astype(np.uint8)).save(f"{OUT}/canopy_mask.png")
# CHM visual
c=np.clip(chm_hr/30,0,1)
import matplotlib; matplotlib.use("Agg"); import matplotlib.cm as cm
save_jpg(cm.viridis(c)[...,:3]*(chm_hr>0.5)[...,None]+ (chm_hr<=0.5)[...,None]*0.08,"chm")
save_jpg(cm.RdYlGn(np.clip((nd23+0.1)/0.7,0,1))[...,:3],"ndvi_2023")
# ---------- scenes: load, score
def season(m): return {12:"winter",1:"winter",2:"winter",3:"spring",4:"spring",5:"spring",6:"summer",7:"summer",8:"summer",9:"fall",10:"fall",11:"fall"}[m]
scenes=[]
for prov,fn,gsd in [("ESA Sentinel-2","s2",10),("USGS/NASA Landsat 8-9","ls",30)]:
    for s in json.load(open(f"data/{fn}.json")):
        s["provider"]=prov; s["src"]=fn; s["gsd"]=gsd; s["season"]=season(int(s["date"][5:7])); scenes.append(s)
TODAY=dt.date(2026,12,19)
def score(s):
    clar=1-s["cloud"]; res=float(np.clip(1-np.log10(s["gsd"]/0.3)/np.log10(100),0,1))
    ill=float(np.clip((s.get("sun_elev") or 40)-15,0,45)/45)
    age=(TODAY-dt.date.fromisoformat(s["date"])).days/365
    rec=float(np.exp(-age/3))
    ground=1-s.get("snow",0) if s.get("season")!="winter" else 1.0
    sc=100*(0.38*clar+0.22*res+0.15*ill+0.10*rec+0.15*ground)
    return round(sc,1),dict(clarity=round(clar,2),resolution=round(res,2),illumination=round(ill,2),recency=round(rec,2),ground=round(ground,2))
for s in scenes: s["score"],s["parts"]=score(s)
for h in hires:
    h.update(src="hr",cloud=0.0,snow=0.0,season=season(int(h["date"][5:7])),sun_elev=50 if h["date"][5:7] in("07","08") else 42)
    h["score"],h["parts"]=score(h)
# ---------- atlases (thumbnails of each scene)
def atlas(src,px):
    ss=[s for s in scenes if s["src"]==src]
    cols=24; rows=(len(ss)+cols-1)//cols
    A=np.zeros((rows*px,cols*px,3),np.float32)
    for i,s in enumerate(ss):
        z=np.load(f"data/img/{s['file']}.npz"); rgb=tone(z["rgb"].astype(np.float32)).transpose(1,2,0)
        r,cc=divmod(i,cols); A[r*px:(r+1)*px,cc*px:(cc+1)*px]=rgb[:px,:px]
        s["atlas"]=[cc,r]
    Image.fromarray((A*255).astype(np.uint8)).save(f"{OUT}/atlas_{src}.png",optimize=True)
    return dict(cols=cols,rows=rows,px=px)
atl={"s2":atlas("s2",70),"ls":atlas("ls",23)}
# ---------- seasonal S2 composites (median of clear pixels)
S={}
for se in ["winter","spring","summer","fall"]:
    ss=[s for s in scenes if s["src"]=="s2" and s["season"]==se and s["cloud"]<0.2]
    stack=[];
    for s in ss:
        z=np.load(f"data/img/{s['file']}.npz"); r=z["rgb"].astype(np.float32); r[:,z["cloud"]]=np.nan; stack.append(r)
    comp=np.nanmedian(np.stack(stack),0)
    comp=np.where(np.isnan(comp),np.nanmedian(comp),comp)
    S[se]=comp; save_jpg(resize(tone(comp).transpose(1,2,0),(512,512),order=0),f"s2_{se}_median")
    print(se,len(ss))
# ---------- fusion: local multi-regressor model (guided-filter style)
# S2_season(10m) ~ a + b*NAIPcal + c*canopy  solved per 50 m window, applied at 0.34 m
base=ref[:3]
soft=ndi.gaussian_filter(canopy.astype(np.float32),1.0)
down=lambda X:resize(X,(70,70),order=1,anti_aliasing=True)
up=lambda X:resize(X,(HR,HR),order=3)
Fd=down(soft)
fused_meta={}
def box(a,w=5): return ndi.uniform_filter(a,w,mode="nearest")
for se,comp in S.items():
    out=np.zeros_like(base)
    for ch in range(3):
        Nd=down(base[ch]); Y=comp[ch]
        X=[np.ones_like(Nd),Nd,Fd]
        A=np.zeros((70,70,3,3)); B=np.zeros((70,70,3))
        for p in range(3):
            B[...,p]=box(X[p]*Y)
            for q in range(3): A[...,p,q]=box(X[p]*X[q])
        lam=np.diag([0,0.02,0.02])
        # global solution as prior
        Ag=A.mean((0,1)); Bg=B.mean((0,1)); g=np.linalg.solve(Ag+np.eye(3)*1e-4,Bg)
        coef=np.linalg.solve(A+lam,(B+(lam@g))[...,None])[...,0]
        coef=ndi.uniform_filter(coef,(3,3,1),mode="nearest")
        cu=[up(coef[...,k]) for k in range(3)]
        model=cu[0]+cu[1]*base[ch]+cu[2]*soft
        # canopy keeps its own crown texture: NAIP crown pixel scaled by the seasonal dense-forest ratio
        dense=Fd>0.7
        ratio=np.clip(np.median(Y[dense])/max(np.median(S["summer"][ch][dense]),1e-3),0.6,2.2)
        canopy_px=base[ch]*np.median(S["summer"][ch][dense])/max(np.median(down(base[ch])[dense]),1e-3)*ratio
        w=np.clip(soft,0,1)**1.5
        out[ch]=model*(1-w)+canopy_px*w
    out=np.clip(out,0,1.2)
    save_jpg(tone(out).transpose(1,2,0),f"fused_{se}")
    can=soft>0.6; gnd=soft<0.2
    fused_meta[se]=dict(canopy_rgb=[round(float(np.median(out[i][can])),3) for i in range(3)],ground_rgb=[round(float(np.median(out[i][gnd])),3) for i in range(3)],n_scenes=len([s for s in scenes if s["src"]=="s2" and s["season"]==se and s["cloud"]<0.2]))
    np.save(f"data/fused_{se}.npy",out[:, ::4, ::4].astype(np.float16))
for s in scenes: s.pop("file",None)
json.dump(dict(hires=hires,scenes=scenes,atlas=atl,fused=fused_meta,canopy_frac=round(float(canopy.mean()),3)),open("web/data/imagery.json","w"),separators=(",",":"))
print("done",len(scenes),fused_meta)
