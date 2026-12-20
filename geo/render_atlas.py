"""Produce two orthographic projections of the same UTM terrain for Forest Lens.

The oblique view is ray-cast into the DEM once, not from the illustrated map.
The viewer projects each vector in the same coordinate frame.  No map tiles
or cloud credentials are needed at runtime.  Run after terrain.py.
"""
import json
from math import radians, sin, cos
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
WD = ROOT / "data" / "atlas"
OUT = ROOT / "web" / "resort"
LEFT, TOP = 400000, 4378192
X0, Y0, Z0 = 407000, 4370000, 3400
N, PIX = 4096, 4
ANGLE, TILT, VERTICAL = 17, 28, 1.35
cv2.setNumThreads(4)
cv2.ocl.setUseOpenCL(False)

PEAKS = {
    # UTM 13N. The geographic summits of 9 and 10 are not lift terminals.
    10: [405100,4366559], 9: [404895,4367500], 8: [405167,4369819],
    7: [404928,4370453], 6: [404441,4372168]
}


def blur(a, sigma):
    return cv2.GaussianBlur(a,(0,0),sigma)


def clip(a):
    return np.clip(a,0,1)


def u8(a):
    return np.clip(a,0,255).astype(np.uint8)


def atmos(h):
    # Multi-scale normals. Illuminate from the south (screen left) to reveal
    # the many side-by-side cirques along the crest of the Tenmile Range.
    ds, de = np.gradient(h,PIX)
    s2,e2 = np.gradient(blur(h,5),PIX)
    ds += .45*(ds-s2)
    de += .45*(de-e2)
    shade = (0.49 - .12*de - .86*ds)/np.sqrt(1+ds**2+de**2)
    # Soft relief shadow using the horizon angle along a southern sun ray.
    horizon = np.zeros_like(h)
    for j in np.unique(np.geomspace(1,420,42).astype(int)):
        off = max(1,round(j*.14))
        v = (h[j:,off:]-h[:-j,:-off])/(PIX*j)
        horizon[:-j,:-off] = np.maximum(horizon[:-j,:-off],v)
    lit=1-blur(clip((horizon-.41)*5),.7)
    ridge=clip((h-blur(h,10))*.055+.5)-.5
    light = clip(.17 + .98*shade + .32*ridge)
    return clip((.42+.58*lit)*light + .10*lit + .055)


def texture(h):
    light = atmos(h)
    print('Shade',np.percentile(light[::10,::10],[1,50,99]),flush=True)
    naip = np.load(WD/'naip.npy',mmap_mode='r')
    r,g,b = [ch.astype('float32') for ch in naip[:3]]
    lum = .34*r+.46*g+.2*b
    detail = (lum-blur(lum,1.35))*.65 + .25*(lum-blur(lum,4))
    snow = cv2.resize(np.mean(np.load(WD/'snow.npy'),axis=-1), (N,N),interpolation=cv2.INTER_CUBIC)
    # Winter signal from Sentinel-2; the high frequency detail is from NAIP.
    # Cool low-albedo forest tones and warm snow faces preserve slope contrast.
    forest = clip((.75-snow)*1.6)
    base = clip(np.maximum(0,(snow-.038)/.88)**.59 +
                (.12+forest*.88)*detail/160 + .04*(lum-110)/110)
    ice=[]
    for low,high,cold,bright in [(12,51,104,258),(39,70,141,256),(53,76,179,252)]:
        ice.append(u8((low+(high-low)*light)*(1-base) +
                      base*(cold+(bright-cold)*light) + .12*detail))
    winter = np.stack(ice,-1)
    del ice,base,forest,snow
    # Retain summer aerial colour while cooling the dry ground/soil cast.
    out = []
    for color,mult,fill in [(r,.89,4),(g,1.00,12),(b,1.04,20)]:
        out.append(u8((color*mult + detail*.48)*(.53 + .69*light) + fill))
    return winter,np.stack(out,-1)


def relief(h):
    """Return 2D texture coordinates (float32) for a Z-buffered oblique view."""
    a,t = radians(ANGLE),radians(TILT)
    extent = [-6250,-4100,6250,4100]
    west,top,right,bottom = extent
    width,height = 4200,2755
    u = np.linspace(west,right,width,dtype=np.float32)
    v = np.linspace(top,bottom,height,dtype=np.float32)
    depth = np.arange(-10400,10500,3,dtype=np.float32)
    def coords(d):
        xx = (X0-LEFT + d*cos(a) - u*sin(a))/PIX-.5
        yy = (TOP-Y0 - u*cos(a) - d*sin(a))/PIX-.5
        return xx,yy
    xx,yy = coords(depth[:,None])
    ht = cv2.remap(h,xx,yy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    del xx,yy
    proj = depth[:,None]*sin(t) - VERTICAL*cos(t)*(ht-Z0)
    del ht
    # For each column only the nearest face of the mountain is visible.
    np.minimum.accumulate(proj[::-1],axis=0,out=proj[::-1])
    cols = np.array([np.interp(v,p,depth) for p in proj.T],np.float32).T
    xx,yy = coords(cols)
    # Aerial perspective, only behind the skyline. Image ends dissolve into
    # sky instead of reflecting invented terrain into the view.
    mist = clip((-cols-2850)/3400)
    haze = np.maximum(clip((71-np.minimum.reduce([xx,yy,N-1-xx,N-1-yy]))/71),
                      mist**.85*.88)
    return extent,(xx,yy,haze)


def render():
    h=np.load(WD/'dem.npy')
    winter,summer=texture(h)
    oblique,(xx,yy,mist)=relief(h)
    rect = [-6000,-5600,6000,5600]
    for name,img in [('winter',winter),('summer',summer)]:
        px = cv2.remap(img,xx,yy,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
        for j,sky in enumerate([187,210,228] if name=='winter' else [191,212,217]):
            px[:,:,j]=u8(px[:,:,j]*(1-mist)+sky*mist)
        elev=Image.fromarray(px)
        thumb=elev.resize((1400,918),Image.Resampling.LANCZOS)
        thumb.save(WD/(name+'-scene.jpg'),quality=93)
        thumb.save(OUT/(name+'-preview.webp'),quality=84,method=4)
        elev.save(OUT/(name+'.webp'),quality=92,method=4)
        # North-up view, exactly 4 m per pixel.
        c0=round((X0+rect[0]-LEFT)/PIX)
        r0=round((TOP-Y0+rect[1])/PIX)
        ih,iw=round((rect[3]-rect[1])/PIX),round((rect[2]-rect[0])/PIX)
        flat = Image.fromarray(img[r0:r0+ih,c0:c0+iw])
        flat.save(OUT/(name+'-top.webp'),quality=89,method=4)
        print(name, 'images complete',flush=True)
    # Lookup table at 12 m spacing for terrain-conforming projected paths.
    # 16-bit fixed-point elevations in decimetres, little-endian.
    grid = h[930:3031:3,930:2731:3]
    (np.rint(grid*10).astype('<u2')).tofile(OUT/'height.bin')
    proj = dict(center=[X0,Y0,Z0],angle=ANGLE,tilt=TILT,vertical=VERTICAL,
                oblique=oblique,flat=rect,peaks=PEAKS,
                height=dict(left=LEFT+930*PIX+2,top=TOP-930*PIX-2,
                            step=PIX*3,n=grid.shape[1],m=grid.shape[0]),
                dem=['n40w107-13','n40w106-13'],
                s2=json.loads((WD/'winter.json').read_text()),
                naip=json.loads((WD/'tiles.json').read_text()))
    (OUT/'projection.json').write_text(json.dumps(proj,indent=1))


if __name__=='__main__':
    render()
