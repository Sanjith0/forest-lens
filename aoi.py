from pyproj import Transformer
LON,LAT=-106.0475,39.4752
SIZE=700.0
EPSG=32613
t=Transformer.from_crs(4326,EPSG,always_xy=True)
cx,cy=t.transform(LON,LAT)
X0=round(cx-SIZE/2); Y0=round(cy-SIZE/2); X1=X0+SIZE; Y1=Y0+SIZE
inv=Transformer.from_crs(EPSG,4326,always_xy=True)
def ll_bounds():
    xs=[X0,X1,X0,X1]; ys=[Y0,Y0,Y1,Y1]
    lo,la=inv.transform(xs,ys); return min(lo),min(la),max(lo),max(la)
if __name__=="__main__": print(X0,Y0,X1,Y1,ll_bounds())
