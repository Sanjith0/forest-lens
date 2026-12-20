import numpy as np, json
from scipy import ndimage as ndi
from skimage.feature import peak_local_max
from skimage.segmentation import watershed
from skimage.transform import resize
from aoi import *
a=np.load("data/points_raw.npy"); hag=np.load("data/hag.npy").astype(np.float64); dtm=np.load("data/dtm1m.npy")
x,y,z,cls,rn,nr,inten=a.T
inside=(x>=X0)&(x<X1)&(y>=Y0)&(y<Y1)
# NAIP 2017 NDVI (closest to 2016 flight) at 2048
n17=np.load("data/img/naip_20170903.npy").astype(np.float32)
ndvi=(n17[3]-n17[0])/np.maximum(n17[3]+n17[0],1)
ndvi=ndi.median_filter(ndvi,5)
M=ndvi.shape[0]; px=np.clip(((x-X0)/SIZE*M).astype(int),0,M-1); py=np.clip(((Y1-y)/SIZE*M).astype(int),0,M-1)
pnd=ndvi[py,px]
# classes: 0 ground,1 low veg,2 med veg,3 high veg,4 building,5 noise
c=np.full(len(x),1,np.uint8)
c[cls==2]=0
ng=cls!=2
c[ng&(hag<0.3)]=0
c[ng&(hag>=0.3)&(hag<2)]=1
c[ng&(hag>=2)&(hag<5)]=2
c[ng&(hag>=5)]=3
bld=ng&(hag>=2)&(pnd<0.08)
c[bld]=4
c[(cls==7)|(hag<-1.5)|(hag>45)]=5
# isolated high points noise
print("class counts",np.bincount(c[inside],minlength=6))
# CHM 0.5m (veg only) 
R=0.5;N=int(SIZE/R)
veg=inside&np.isin(c,[1,2,3])
gx=((x[veg]-X0)/R).astype(int);gy=((Y1-y[veg])/R).astype(int)
chm=np.zeros((N,N),np.float32)
np.maximum.at(chm,(gy,gx),hag[veg].astype(np.float32))
# pit fill
chm=np.maximum(chm,ndi.grey_closing(chm,size=3)*(ndi.maximum_filter(chm,3)>2))
chm_s=ndi.gaussian_filter(chm,1.0)
# variable window local maxima: approximate via fixed min_distance 3px (1.5m) then prune by height-dependent radius
pk=peak_local_max(chm_s,min_distance=3,threshold_abs=3.0,exclude_border=False)
h=chm_s[pk[:,0],pk[:,1]]
o=np.argsort(-h); pk=pk[o]; h=h[o]
keep=np.ones(len(pk),bool)
from scipy.spatial import cKDTree
kd=cKDTree(pk)
for i in range(len(pk)):
    if not keep[i]: continue
    r=(0.6+0.06*h[i])/R   # crown-radius rule for subalpine conifers
    for j in kd.query_ball_point(pk[i],r):
        if j>i: keep[j]=False
pk=pk[keep]; h=h[keep]
markers=np.zeros((N,N),np.int32); markers[pk[:,0],pk[:,1]]=np.arange(1,len(pk)+1)
mask=chm_s>2
lab=watershed(-chm_s,markers,mask=mask)
areas=ndi.sum(np.ones_like(lab),lab,index=np.arange(1,len(pk)+1))*R*R
# per tree point stats
dtm05=resize(dtm,(N,N),order=1)
trees=[]
for k,(r_,c_) in enumerate(pk):
    A=areas[k]
    if A<1.0: continue
    xx=X0+(c_+0.5)*R; yy=Y1-(r_+0.5)*R
    trees.append(dict(id=len(trees)+1,x=round(xx-X0,2),y=round(yy-Y0,2),h=round(float(h[k]),2),cd=round(float(2*np.sqrt(A/np.pi)),2),area=round(float(A),1),gz=round(float(dtm05[r_,c_]),2)))
print("trees",len(trees), "mean h",np.mean([t['h'] for t in trees]))
np.save("data/chm05.npy",chm_s); np.save("data/crowns.npy",lab.astype(np.int32)); np.save("data/cls.npy",c)
# ---- voxel PAD (Beer-Lambert, 2m voxels, layers 1m->max)
V=2.0; NV=int(SIZE/V); dz=2.0; NZ=20
first_last=inside & (c!=5) & (c!=4)
vx=((x[first_last]-X0)/V).astype(int); vy=((Y1-y[first_last])/V).astype(int)
vz=np.where(c[first_last]==0,-1,(hag[first_last]/dz).astype(int))
vz=np.clip(vz,-1,NZ-1)
cnt=np.zeros((NV,NV,NZ+1),np.int32)
np.add.at(cnt,(vy,vx,vz+1),1)   # index 0 = ground/below
tot=cnt.sum(2)
# pulses entering layer k from above = points at or below layer k
cum_below=np.cumsum(cnt,axis=2)  # count with layer<=k
enter=cum_below[:,:,1:]   # points in layers <= k (k>=0) -> entering layer k from above
inlay=cnt[:,:,1:]
with np.errstate(divide="ignore",invalid="ignore"):
    frac=np.where(enter>0,inlay/enter,0)
pad=-np.log(np.clip(1-frac,0.01,1))/(0.5*dz)
pad[enter<3]=0
vox=[]
for (i,j,k) in np.argwhere(pad>0.15):
    if k==0: continue
    vox.append([int(j),int(i),int(k),round(float(pad[i,j,k]),2)])
print("voxels",len(vox), "pad pct",np.percentile([v[3] for v in vox],[5,50,95,99]))
json.dump(dict(trees=trees,vox=vox,vox_size=V,vox_dz=dz,class_counts=np.bincount(c[inside],minlength=6).tolist()),open("data/forest.json","w"))
