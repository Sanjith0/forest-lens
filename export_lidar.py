import numpy as np, json
from skimage.transform import resize
from aoi import *
a=np.load("data/points_raw.npy"); c=np.load("data/cls.npy"); hag=np.load("data/hag.npy"); dtm=np.load("data/dtm1m.npy")
x,y,z=a[:,0],a[:,1],a[:,2]
ins=(x>=X0)&(x<X1)&(y>=Y0)&(y<Y1)
zmin=float(np.floor(dtm.min()))
rng=np.random.default_rng(1)
idx=np.nonzero(ins)[0]
# keep all veg/building, subsample ground
keep=[]
for k,p in [(0,0.30),(1,0.8),(2,0.8),(3,0.6),(4,0.35),(5,1.0)]:
    ii=idx[c[idx]==k]; keep.append(ii[rng.random(len(ii))<p])
keep=np.concatenate(keep); rng.shuffle(keep)
print("points",len(keep))
q=np.zeros((len(keep),4),np.uint16)
q[:,0]=np.round((x[keep]-X0)*90); q[:,1]=np.round((y[keep]-Y0)*90); q[:,2]=np.clip(np.round((z[keep]-zmin)*400),0,65535)
q[:,3]=(c[keep].astype(np.uint16))|(np.clip(hag[keep]*4,0,255).astype(np.uint16)<<8)
q.tofile("web/data/points.bin")
# terrain 2m 351x351
T=351
t=resize(dtm,(T,T),order=1,anti_aliasing=True)-zmin
t.astype(np.float32).tofile("web/data/terrain.bin")
f=json.load(open("data/forest.json"))
v=np.array(f["vox"],np.float32)
vb=np.zeros((len(v),4),np.uint16); vb[:,:3]=v[:,:3]; vb[:,3]=np.round(v[:,3]*100)
vb.tofile("web/data/voxels.bin")
# voxel base z needed: store ground at voxel center from dtm
meta=dict(size=SIZE,origin_utm=[X0,Y0],epsg=EPSG,zmin=zmin,zmax=float(dtm.max()),terrain_n=T,points=int(len(keep)),point_scale=[90,90,400],
  vox_size=f["vox_size"],vox_dz=f["vox_dz"],nvox=len(v),class_counts=f["class_counts"],bounds_ll=ll_bounds(),
  lidar=dict(project="USGS 3DEP CO Central Western 2016",tiles=["LD28441599","LD28441596"],density=round(int(ins.sum())/SIZE**2,2)))
json.dump(meta,open("web/data/meta.json","w"),indent=1)
# trees with crown classification by size
json.dump(f["trees"],open("web/data/trees.json","w"),separators=(",",":"))
print(meta)
