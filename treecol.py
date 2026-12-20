import json,numpy as np
from PIL import Image
from aoi import SIZE
T=json.load(open("web/data/trees.json"))
F={s:np.asarray(Image.open(f"web/data/tex/fused_{s}.jpg").resize((1024,1024))).astype(np.float32).transpose(2,0,1) for s in ["winter","spring","summer","fall"]}
n=1024
for t in T:
    cx=t["x"]/SIZE*n; cy=(SIZE-t["y"])/SIZE*n; r=max(1.5,t["cd"]/2/SIZE*n*0.6)
    y0,y1=int(max(0,cy-r)),int(min(n,cy+r+1)); x0,x1=int(max(0,cx-r)),int(min(n,cx+r+1))
    t["col"]={}
    for s,a in F.items():
        patch=a[:,y0:y1,x0:x1].reshape(3,-1); lum=patch.mean(0)
        lo,hi=np.percentile(lum,[40,85]); m=(lum>=lo)&(lum<=hi)
        if s=="winter": lo,hi=np.percentile(lum,[20,60]); m=(lum>=lo)&(lum<=hi)
        t["col"][s]=[int(v) for v in np.median(patch[:,m],1)]
json.dump(T,open("web/data/trees.json","w"),separators=(",",":"))
print(T[0]["col"],T[500]["col"])
