"""Original, deterministic material atlas for the Peak 9 exterior model.

No hotel photos are distributed as textures. The palettes and motifs are visual
estimates, not paint measurements. See REFERENCES.md for the local photo guide.
"""
import math
from pathlib import Path
import random

import numpy as np
from PIL import Image, ImageDraw, ImageColor

DEST = Path(__file__).resolve().parents[2] / 'web/data/site'
DEST.mkdir(exist_ok=True)
random.seed(9003)
rng = np.random.default_rng(9003)
T, EDGE, COLS = 160, 4, 12
S = T-2*EDGE
R = 2
# Main wall, accent, window surround, cladding, window family.
FAMILIES = [
    ('inn',      '#d1b28d','#af604b','#57392c','panel','short'),
    ('village',  '#dcc09a','#b56550','#53362c','panel','paired'),
    ('valley',   '#cbb18c','#926249','#594235','stucco','wide'),
    ('trails',   '#ae735b','#835541','#453a34','brick','rail'),
    ('station',  '#c8af89','#956748','#efddbc','lap','split'),
    ('main',     '#bb7847','#984331','#f6e1c1','lap','split'),
    ('haus',     '#505054','#4c4543','#2e3235','boards','wide'),
    ('cedar',    '#b87e52','#85593e','#633b2e','lap','split'),
    ('chateaux', '#bcab90','#9b5d4b','#503728','stucco','wide'),
    ('beaver',   '#ae967a','#86725d','#403d3a','stucco','rail'),
    ('valdoro',  '#d4bc96','#93613f','#583929','stucco','split'),
    ('timber',   '#947964','#684b3f','#ebddc3','lap','split'),
    ('plaza',    '#ba936e','#85432c','#392e28','stucco','store'),
    ('maggie',   '#afb3ab','#a65f34','#333536','panel','strip'),
    ('shed',     '#a26e50','#846248','#402f2a','boards','short'),
    ('details',  '#ac6049','#764634','#52362b','panel','plain')
]


def col(hexcolor):
    return ImageColor.getrgb(hexcolor) if isinstance(hexcolor, str) else hexcolor


def shade(c, k):
    return tuple(max(0,min(255,round(v*k))) for v in col(c))


def rect(x0,y0,x1,y1,c):
    if x1<=x0 or y1<=y0: return
    draw.rectangle((round(x0*R),round(y0*R),round(x1*R),round(y1*R)),fill=col(c))


def edge(x0,y0,x1,y1,c,width=1):
    draw.line((round(x0*R),round(y0*R),round(x1*R),round(y1*R)),fill=col(c),width=int(width*R))


def texture(c, pattern, x0=0,y0=0,x1=S,y1=S):
    rect(x0,y0,x1,y1,c)
    if pattern=='lap':
        for y in range(y0,y1,9):
            rect(x0,y,x1,y+8,shade(c, random.uniform(.975,1.025)))
            edge(x0,y,x1,y,shade(c,.71),1.2)
            edge(x0,y+1,x1,y+1,shade(c,1.09),.6)
    if pattern=='panel':
        for x in range(x0,x1,38):
            edge(x,y0,x,y1,shade(c,.84),.75)
        for y in range(y0,y1,38):
            edge(x0,y,x1,y,shade(c,.83),1.0)
            edge(x0,y+1,x1,y+1,shade(c,1.06),.6)
    if pattern=='boards':
        for x in range(x0,x1,9):
            rect(x,y0,min(x1,x+9),y1,shade(c,random.uniform(.95,1.05)))
            edge(x,y0,x,y1,shade(c,.67),.7)
    if pattern=='brick':
        for y in range(y0,y1,5):
            edge(x0,y,x1,y,shade(c,1.18),.6)
            for x in range(x0+(y%2)*6,x1,12):
                rect(x,y+1,min(x1,x+11),y+4.3,shade(c,random.uniform(.89,1.06)))
    if pattern=='stone':
        rect(x0,y0,x1,y1,'#857460')
        y=y0
        while y<y1:
            h=random.choice([7,8,10,11,14])
            x=x0-random.randrange(0,16)
            while x<x1:
                w=random.randint(9,26)
                base=shade(random.choice(('#b49b7d','#c0ac8f','#8f7b67','#aa8465','#c2af99','#948578')),random.uniform(.87,1.12))
                rect(max(x,x0),y,min(x+w-1,x1),min(y1,y+h-1),base)
                edge(max(x,x0),y,min(x+w-1,x1),y,shade(base,1.18),.6)
                edge(max(x,x0),y+h-1,min(x+w-1,x1),y+h-1,shade(base,.7),.7)
                for j in range(6):
                    u=x+random.uniform(1,w-1)
                    v=y+random.uniform(1,h-2)
                    rect(u,v,u+2,v+.5,shade(base,.85+random.random()*.3))
                x+=w
            y+=h


def glazing(x,y,w,h,frame,n,transom=False,glass=None,blinds=True):
    """Deep reveal, sill, mullions, cool sky and soft evergreen reflections."""
    rect(x-3,y-3,x+w+4,y+h+4,'#5b4436')
    rect(x-1,y-1,x+w+2,y+h+1,frame)
    rect(x+2,y+2,x+w-2,y+h-2,'#293031')
    glass=glass or random.choice(('#637482','#435b63','#5a6e78','#819398','#6a828a','#514e48','#697570','#52626b'))
    for i in range(n):
        x0=x+4+(w-6)*i/n
        x1=x+1+(w-6)*(i+1)/n
        c=shade(glass,random.uniform(.84,1.12))
        for t in range(int(h-8)):
            f=t/(h-8)
            k=(1.15-.6*f)*(1-.32*math.exp(-f*16))
            rect(x0,y+4+t,x1,y+5+t,shade(c,k))
        for j in range(int(x1-x0)):
            t=math.sin(j*.2+x0*.1)*.055+math.sin(j*.8)*.036
            edge(x0+j,y+h*(.66+t),x0+j,y+h-4,shade(c,.62+j%2*.04))
        if blinds and random.random() < .32:
            curtain=shade(random.choice(('#a1a29c','#cec1a9','#9e8d78','#95a1a0')),random.uniform(.82,1.06))
            end=y+4+random.choice([.25,.37,.56,.72,.9])*(h-8)
            rect(x0,y+4,x1,end,curtain)
            for j in np.arange(y+5,end,2.3):
                edge(x0,j,x1,j,shade(curtain,.83),.55)
        edge(x0,y+4,x0,y+h-4,shade(c,1.4),.55)
        edge(x1+1,y+3,x1+1,y+h-3,shade(frame,1.15),1)
    if transom:
        rect(x+2,y+h*.27,x+w-2,y+h*.27+2,shade(frame,.82))
    edge(x-1,y,x+w+1,y,shade(frame,1.35),1)
    rect(x-3,y+h,x+w+3,y+h+2,shade(frame,1.48))
    rect(x-3,y+h+2,x+w+3,y+h+3,'#322b27')


def details(i):
    if i==0:
        texture('#ac5b45','panel')
        # White clock face, heavy metal sash, hour index batons and hands.
        for rad,color in [(54,'#653e33'),(52,'#3f3b38'),(48,'#ddd2bc'),(46,'#f9f5e6')]:
            draw.ellipse(((76-rad)*R,(76-rad)*R,(76+rad)*R,(76+rad)*R),fill=color)
        def hand(a,r):
            return 76+math.sin(a)*r,76-math.cos(a)*r
        for j in range(60):
            a=j*math.pi/30
            edge(*hand(a,35 if j%5==0 else 41),*hand(a,44),'#2c2f32',2 if j%5==0 else .55)
        for j,r in [(51,25),(9,37)]:
            edge(76,76,*hand(math.pi*j/30,r),'#252123',5)
        draw.ellipse((71*R,71*R,81*R,81*R),fill='#332e2e')
    elif i==1:
        texture('#ad604a','panel')
        glazing(47,51,58,46,'#644332',2,False,'#516269',False)
        rect(40,100,112,105,'#71392b')
    elif i==2:
        texture('#897860','stone')
    elif i==3:
        texture('#b49c7a','boards')
        rect(19,52,133,116,'#3c4141')
        for y in range(56,115,5):edge(22,y,130,y,'#919696',1.3)
    elif i==4:
        texture('#be8b65','boards')
    elif i==5:
        texture('#b8b8ac','boards')
        for x in range(3,150,24):
            edge(x,0,x,152,'#76766d',1.8)
            edge(x+2,0,x+2,152,'#e4e3db',1)
    elif i==6:
        texture('#dfded5','stucco')
    elif i==7:
        texture('#a85e4c','panel')
    elif i==8:
        texture('#7e6d5d','brick')
    elif i==9:
        texture('#506065','boards')
    elif i==10:
        # The raised monitor at The Maggie is not a glazed retail entrance.
        texture('#919990','panel')
        glazing(1,39,150,77,'#354441',4,False,'#516265',False)
        rect(0,13,152,28,'#606c65')
        rect(0,122,152,130,'#616b60')
    else:
        texture('#ac5b45','boards')
        for x in [4,52,100,148]:
            edge(x,0,x,152,'#7a4736',3)


def bay(row, col):
    name,main,accent,frame,clad,kind=FAMILIES[row]
    if name=='details':
        details(col)
        return
    c = accent if col in [2,3,5,7,11] else main
    if col==8:
        texture(c,'stone')
        return
    texture(c,clad)
    if col in [6,7]:
        return
    if col in [9,10] or kind=='store':
        texture(c,'stone')
        rect(0,0,152,25,'#6c4230')
        rect(0,2,152,18,shade(accent,.94))
        rect(0,22,152,27,'#392a22')
        if col==10:
            glazing(29,25,94,126,'#4b3429',2,True,blinds=False)
            for x in [70,82]:rect(x,93,x+1.5,107,'#dad1be')
        else:
            glazing(7,27,138,84,'#402e23',3,True,blinds=False)
        return
    if col in (4,5):
        # Recessed balcony doors. The deck and railings are independent geometry.
        texture(shade(c,.78),clad)
        glazing(9,14,134,131,frame,3,True,'#667c84' if col==4 else '#779198')
        if col==5:
            for xx in (16,115):
                rect(xx,56,xx+21,137,'#b7ae9d')
                for u in range(4): edge(xx+u*5,56,xx+u*5,136,'#d7c8b6',1.2)
    elif kind=='strip':
        texture('#abaea6','panel')
        rect(0,79,152,152,'#98613c')
        glazing(3,33,146,62,'#323e3c',3,False,'#506467',False)
        rect(0,12,152,20,'#5a5b51')
        rect(0,132,152,152,'#655b4b')
    elif kind=='rail':
        glazing(3,16,146,116,frame,3,True,'#466266')
        rect(2,129,151,152,'#6b6356')
    elif kind=='wide':
        glazing(12,26,128,86,frame,3,False)
    elif kind=='short':
        if col in [0,2]:
            glazing(19,31,114,71,frame,3)
        else:
            glazing(27,31,98,71,frame,2)
        rect(12,110,140,115,shade(c,.74))
        rect(12,114,140,117,shade(c,1.13))
    elif kind=='paired':
        if col%2==0:
            glazing(14,37,57,68,frame,2)
            glazing(82,37,57,68,frame,2)
        else:
            glazing(39,37,75,68,frame,2)
    else:
        if col in [3,11]:
            glazing(38,24,76,89,frame,2,True)
        else:
            glazing(19,25,114,84,frame,2,True)
        rect(13,18,139,23,shade(accent,.81))
        rect(15,111,137,116,shade(accent,.8))
    if name=='haus':
        edge(0,146,152,146,'#d59435',4)


atlas=np.zeros((len(FAMILIES)*T,COLS*T,3),dtype='uint8')
for i in range(len(FAMILIES)):
    for j in range(COLS):
        image = Image.new('RGB',(S*R,S*R))
        draw = ImageDraw.Draw(image)
        bay(i,j)
        array = np.asarray(image.resize((S,S),Image.Resampling.LANCZOS)).astype('float32')
        grain = rng.normal(0,2.8,(S,S,1))
        array = np.clip(array+grain,0,255).astype('uint8')
        atlas[i*T:(i+1)*T,j*T:(j+1)*T,:] = np.pad(array,((EDGE,EDGE),(EDGE,EDGE),(0,0)),mode='edge')
Image.fromarray(atlas).save(DEST/'walls.webp',quality=95,method=5)
