import numpy as np, json
from scipy import ndimage as ndi
from scipy.interpolate import griddata
from skimage.feature import peak_local_max
from skimage.segmentation import watershed
from aoi import *
a=np.load("data/points_raw.npy")
x,y,z,cls,rn,nr,inten=a.T
# DTM 1m from ground
R=1.0; N=int(SIZE/R)
g=cls==2
gx=((x[g]-X0)/R).astype(int); gy=((Y1-y[g])/R).astype(int)
ok=(gx>=0)&(gx<N)&(gy>=0)&(gy<N)
dtm=np.full((N,N),np.nan)
# min ground z per cell
idx=gy[ok]*N+gx[ok]; zz=z[g][ok]
o=np.lexsort((zz,idx)); idx_s=idx[o]; zz_s=zz[o]
first=np.r_[True,idx_s[1:]!=idx_s[:-1]]
dtm.flat[idx_s[first]]=zz_s[first]
# fill gaps
ii,jj=np.mgrid[0:N,0:N]; v=~np.isnan(dtm)
dtm=griddata((ii[v],jj[v]),dtm[v],(ii,jj),method="linear")
nn=np.isnan(dtm)
if nn.any(): dtm[nn]=griddata((ii[~nn],jj[~nn]),dtm[~nn],(ii[nn],jj[nn]),method="nearest")
dtm=ndi.gaussian_filter(dtm,0.7)
# HAG
fx=np.clip((x-X0)/R-0.5,0,N-1.001); fy=np.clip((Y1-y)/R-0.5,0,N-1.001)
ground_z=ndi.map_coordinates(dtm,[fy,fx],order=1)
hag=z-ground_z
np.save("data/dtm1m.npy",dtm.astype(np.float32)); np.save("data/hag.npy",hag.astype(np.float32))
print("dtm",dtm.min(),dtm.max(),"hag pct",np.percentile(hag[cls==1],[1,50,99,99.9]))
