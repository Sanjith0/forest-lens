import numpy as np, laspy, pystac_client, planetary_computer as pc
from pyproj import Transformer
from aoi import *
cat=pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1",modifier=pc.sign_inplace)
lb=ll_bounds()
items=list(cat.search(collections=["3dep-lidar-copc"],bbox=lb).items())
print([i.id for i in items])
to12=Transformer.from_crs(EPSG,26912,always_xy=True)
xs,ys=to12.transform([X0-20,X1+20,X0-20,X1+20],[Y0-20,Y0-20,Y1+20,Y1+20])
b=laspy.copc.Bounds(mins=np.array([min(xs),min(ys)]),maxs=np.array([max(xs),max(ys)]))
parts=[]
for it in items:
    with laspy.CopcReader.open(it.assets["data"].href) as r:
        p=r.query(b)
        print(it.id,len(p))
        parts.append(np.column_stack([p.x,p.y,p.z,p.classification,p.return_number,p.number_of_returns,p.intensity]).astype(np.float64))
a=np.vstack(parts)
fx,fy=Transformer.from_crs(26912,EPSG,always_xy=True).transform(a[:,0],a[:,1])
a[:,0]=fx;a[:,1]=fy
m=(a[:,0]>=X0-10)&(a[:,0]<X1+10)&(a[:,1]>=Y0-10)&(a[:,1]<Y1+10)
a=a[m]
# dedupe overlapping tile points
_,u=np.unique(np.round(a[:,:3],2),axis=0,return_index=True); a=a[np.sort(u)]
np.save("data/points_raw.npy",a)
print(a.shape, np.unique(a[:,3],return_counts=True))
