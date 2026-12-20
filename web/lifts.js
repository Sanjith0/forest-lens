import * as THREE from 'three';

// Breckenridge, with extra detail in the Peak 9 survey. Units are metres.
// Local +X follows the mapped uphill line; +Z points across it toward the
// operator's booth. Tower chainages and cable elevations below are estimates
// from projecting 2016 USGS 3DEP returns onto that line, cross-checked against
// the 2023 NAIP and Esri summer images. Carriers, sheave trains, roof panels
// and loading hardware are illustrative, not a mechanical survey.
// Profiles and finishes: https://liftblog.com/quicksilver-super6-breckenridge-co/
// https://mtntownmagazine.com/peak-9-breckenridge-apres-ski-trail/

const V = THREE.Vector3, M = THREE.Matrix4, Q = THREE.Quaternion;
const sides = [-1, 1], up = new V(0, 1, 0);
const steel = 0x9da6a7, zinc = 0xc0c7c6, iron = 0x626b6e, rubber = 0x24282b;
const trim = 0xdfe3e5, glass = 0x263945, fascia = 0x9b9da0, bronze = 0x897b67;
const pad = 0xeeb825, scarlet = 0xa52c3b, snow = 0xf0f3f4;
const footings = [-11.5,-3.25,5.9,14.65,18.4];
const ridge = x => .75 + Math.max(0,-3.6-x)*.264;
const cube = new THREE.BoxGeometry();
const tubes = new Map();

// Bake the transforms into a single indexed mesh per lift rather than adding
// thousands of little objects to the scene. Keep a few color ranges for snow.
function batch() {
  const pos = [], norm = [], col = [], idx = [], changes = [];
  const v = new V(), n = new V(), m = new M(), normal = new THREE.Matrix3();
  const color = new THREE.Color(), rot = new Q(), scale = new V();
  function tint(start, paint, winter) {
    color.set(paint);
    for (let i = start; i < pos.length; i += 3) col.push(color.r, color.g, color.b);
    if (winter != null) changes.push([start, pos.length, paint, winter]);
  }
  function stamp(g, paint, winter) {
    const base = pos.length / 3;
    const {position, normal: normals} = g.attributes;
    normal.getNormalMatrix(m);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(m);
      n.fromBufferAttribute(normals, i).applyNormalMatrix(normal);
      pos.push(v.x,v.y,v.z); norm.push(n.x,n.y,n.z);
    }
    for (const i of g.index.array) idx.push(base + i);
    tint(base * 3, paint, winter);
  }
  function box(x,y,z, dx,dy,dz, paint, winter, yaw=0) {
    m.makeRotationY(yaw).scale(scale.set(dx,dy,dz)).setPosition(x,y,z);
    stamp(cube, paint, winter);
  }
  // Round stock between arbitrary points. A square section makes a short beam.
  function bar(a,b,r,paint,segments=6) {
    const start = new V(...a), end = new V(...b), dir = end.clone().sub(start);
    const h = dir.length();
    if (h < 1e-5) return;
    if (!tubes.has(segments)) tubes.set(segments, new THREE.CylinderGeometry(1,1,1,segments));
    rot.setFromUnitVectors(up,dir.normalize());
    m.compose(start.lerp(end,.5),rot,scale.set(r,h,r));
    stamp(tubes.get(segments), paint);
  }
  function quad(a,b,c,d,paint,winter) {
    const base = pos.length / 3;
    n.fromArray(b).sub(v.fromArray(a)).cross(new V(...c).sub(v)).normalize();
    for (const p of [a,b,c,d]) { pos.push(...p); norm.push(n.x,n.y,n.z); }
    idx.push(base,base+1,base+2,base,base+2,base+3);
    tint(base * 3, paint, winter);
  }
  // Three shared vertices per rope section, with radial normals. Keep both
  // cables continuous through every support instead of capping each segment.
  function rope(path, radius) {
    color.setHex(0x353c42);
    for (let i=0;i<path.length;i++) {
      const {x,y,z,u,v}=path[i], k=pos.length/3;
      for (let j=0;j<3;j++) {
        const ny=j===0?1:-.5, w=j===0?0:j===1?.866:-.866;
        pos.push(x-v*w*radius,y+ny*radius,z+u*w*radius);
        norm.push(-v*w,ny,u*w);
        col.push(color.r,color.g,color.b);
        const a=k+j,d=k+(j+1)%3;
        if (i) idx.push(a-3,d-3,a,d-3,d,a);
      }
    }
  }
  function finish(material) {
    const g = new THREE.BufferGeometry();
    for (const [name, values] of [['position', pos],['normal',norm],['color',col]])
      g.setAttribute(name, new THREE.Float32BufferAttribute(values,3));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return {mesh, update(winter) {
      if (!changes.length) return;
      const attr = g.attributes.color;
      for (const [from,to,dry,wet] of changes) {
        color.set(winter ? wet : dry);
        for (let i=from; i<to; i+=3) color.toArray(attr.array,i);
      }
      attr.needsUpdate = true;
    }};
  }
  return {box,bar,quad,rope,finish};
}

function nameboards(parent, y) {
  // A painted sign on the metal, not a label floating over the building.
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 96;
  const c = canvas.getContext('2d');
  c.fillStyle = '#ebe8df'; c.fillRect(0,0,1024,96);
  c.fillStyle = '#9e2735'; c.fillRect(5,5,1014,86);
  c.fillStyle = '#27435a'; c.fillRect(5,5,95,86);
  c.fillStyle = '#fffaf0'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = 'bold 65px Arial, sans-serif';
  c.fillText('QuickSilver SuperChair',531,51,806);
  c.fillText('9',970,51);
  c.font = 'bold 21px Arial, sans-serif'; c.fillText('BRECK',52,50);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const panel = new THREE.PlaneGeometry(9.65,.91);
  const material = new THREE.MeshLambertMaterial({map});
  for (const side of sides) {
    const sign = new THREE.Mesh(panel, material);
    sign.position.set(5.35,y,.75 + side*4.10);
    if (side < 0) sign.rotation.y = Math.PI;
    sign.userData.facility = parent.userData.facility;
    parent.add(sign);
  }
}

function chair(b, x,y,z, direction) {
  const {box,bar} = b;
  const seat = y - 2.93, rear = x - direction*.29;
  box(x,y,z,.55,.18,.23,iron);
  bar([x,y,z],[x,y-.28,z+.31],.082,steel);
  bar([x,y-.28,z+.31],[x,y-.95,z+.31],.075,steel);
  bar([x,y-.95,z+.31],[rear,y-1.12,z],.075,zinc);
  box(rear,y-1.13,z,.095,.115,3.13,zinc);
  for (const side of sides) {
    const end = z+side*1.79;
    bar([rear,y-1.13,z+side*1.54],[rear,y-1.38,end],.058,zinc);
    bar([rear,y-1.38,end],[rear,seat-.04,end],.054,zinc);
    bar([rear,seat-.04,end],[x+direction*.33,seat-.04,end],.055,steel);
    bar([rear,seat+.94,end],[x+direction*.40,seat+.44,end],.035,zinc);
  }
  box(x,seat-.10,z,.68,.093,3.62,steel);
  box(rear-direction*.085,seat+.57,z,.07,.086,3.59,steel);
  for (const s of sides)
    bar([rear,seat-.08,z+s*.65],[rear-direction*.08,seat+.58,z+s*.65],.042,iron);
  for (let i=0;i<6;i++) {
    box(x,seat,z+(i-2.5)*.58,.63,.137,.555,rubber);
    box(rear,seat+.53,z+(i-2.5)*.58,.13,.43,.556,0x303538);
  }
  box(x+direction*.40,seat+.44,z,.069,.07,3.62,zinc);
}

function ladder(b,x,lo,hi,z) {
  for (const k of sides) b.box(x,(lo+hi)/2,z+k*.22,.065,hi-lo,.052,zinc);
  for (let y=lo+.15;y<hi;y+=.39) b.box(x,y,z,.044,.047,.47,steel);
}

// Replace the old roof parallax and baked dark rectangle visible in the
// summer drape with fine aggregate and compact loading pads. This is a
// representative finish, not an extra footprint inferred from the imagery.
// Use the terrain's grid and diagonal exactly, so the apron follows the grade
// without hovering, including when the whole world is scaled vertically.
function loadingApron(parent, groundAt, meta, u, v) {
  const width=520, height=320, pixels=new Uint8Array(width*height*4);
  let seed=7919;
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-.5;
  const clamp=x=>Math.max(0,Math.min(1,x));
  for (let j=0,k=0;j<height;j++) for (let i=0;i<width;i++,k+=4) {
    const x=(i+.5)/10-22, z=(j+.5)/10-11;
    const w=z-ridge(x);
    // Ease the edges into the native gravel, outside the displaced dark pixels.
    const gravel=Math.min(24-x,x+19,z+8,14-z);
    const booth=Math.min(5-Math.abs(x+3),19-z,z-6);
    const bleed=clamp((Math.max(gravel,booth)+noise()*.64)/3.4);
    if (!bleed) continue;
    const grain=noise()*34+noise()*12;
    let value=153+grain+4*Math.sin(i*.07+j*.13)+3*Math.cos(i*.16-j*.1);
    let warmth=1;
    const underLift=x>=-15.6 && x<15.6 && Math.abs(w)<4.05;
    const byHut=Math.abs(x+3)<2.65 && Math.abs(z-10.25)<2.55;
    const board=(Math.abs(x+12.8)<2.08 || Math.abs(x+2.4)<2.08) && w>1.8 && w<5.65;
    if (underLift || byHut || board) {
      warmth=.38;
      const a=byHut ? x+3 : x, b=byHut ? z-10.25 : w;
      const joint=Math.abs(a-2.6*Math.round(a/2.6))<.054 ||
        Math.abs(b-2.03*Math.round(b/2.03))<.053;
      value=165+grain*.41+(joint ? -22 : 0)+3*Math.sin(Math.floor(a/2.6)*17+Math.floor(b/2.03)*31);
      if (board) value=105+grain*.5+(i%3===0 ? 8 : 0);
    }
    // Mild contact darkening at the foundations; actual sun shadows are live.
    if (Math.abs(w)<1.7) for (const s of footings)
      value-=39*clamp(1.4-Math.hypot(x-s,w));
    value-=32*clamp(2.4-Math.max(Math.abs(x+3),Math.abs(z-10.25)*1.18));
    pixels[k]=value+10*warmth; pixels[k+1]=value; pixels[k+2]=value-16*warmth;
    pixels[k+3]=Math.round(255*bleed*bleed*(3-2*bleed));
  }
  const map=new THREE.DataTexture(pixels,width,height);
  map.colorSpace=THREE.SRGBColorSpace; map.generateMipmaps=true; map.anisotropy=4;
  map.magFilter=THREE.LinearFilter; map.minFilter=THREE.LinearMipmapLinearFilter;
  map.needsUpdate=true;
  const {x,z}=parent.position, step=meta.size/(meta.terrain_n-1);
  const a=step*Math.floor((x-40)/step), b=step*Math.floor((z-40)/step);
  const n=Math.ceil(82/step), points=[], uv=[], index=[];
  for (let r=0;r<=n;r++) for (let c=0;c<=n;c++) {
    const X=a+c*step, Z=b+r*step, s=(X-x)*u+(Z-z)*v, w=(Z-z)*u-(X-x)*v;
    points.push(s,groundAt(X,Z)+.018,w);
    uv.push((s+22)/52,(w+11)/32);
    if (r<n && c<n && s>=-26 && s<=34 && w>=-15 && w<=25) {
      const i=r*(n+1)+c;
      index.push(i,i+n+1,i+1,i+n+1,i+n+2,i+1);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({
    map, transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1
  }));
  mesh.name='Quicksilver • loading apron'; mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}

// The tail of the return station bends slightly to make room for the second
// loading position. Its ridge is level, ~20.8 m above the plot's height datum.
function terminal(b, ground, offset) {
  const {box,bar,quad} = b;
  const y = 17.56 + offset;
  const center = ridge;
  const point = (x,h,w) => [x,y+h,center(x)+w];
  const arch = (x,t) => point(x,1.57+1.68*Math.pow(Math.max(0,1-t*t),.8),4.06*t);
  for (const [a,d] of [[-15.3,-3.6],[-3.6,14.55]]) {
    quad(point(a,0,-4),point(d,0,-4),point(d,0,4),point(a,0,4),0x827d72);
    for (const side of sides) {
      const w=side*4;
      quad(point(a,0,w),point(d,0,w),point(d,1.57,w),point(a,1.57,w),fascia);
      for (let x=a+.15,j=0;x<d;x+=.30,j++)
        box(x,y+.79,center(x)+w,.034,1.48,.05,j%5 ? 0xafb2b5 : 0x898d90);
      bar(point(a,.07,w),point(d,.07,w),.124,trim);
      bar(point(a,1.55,w),point(d,1.55,w),.098,iron);
      bar(point(a,-.12,side*2.62),point(d,-.12,side*2.62),.14,iron);
    }
    for (let i=-8;i<8;i++) {
      const u=i/8, v=(i+1)/8;
      const edge = Math.abs(u+v)>.99;
      if (edge) {
        const tint=[0x435a76,0x38526e,0x2d425e,0x1d3047][Math.floor(Math.abs(u+v)*4)-4];
        quad(arch(a,u),arch(a,v),arch(d,v),arch(d,u),tint);
      } else {
        // Narrow alternately toned sheet-metal panels on the barrel vault.
        const sheets = Math.round((d-a)/1.04);
        for (let j=0;j<sheets;j++) {
          const p=a+(d-a)*j/sheets, q=a+(d-a)*(j+1)/sheets;
          const paint=[0xa4a29a,0x9c9c95,0xa6a49e,0x9d9e98,0xa19f9a][j%5];
          quad(arch(p,u),arch(p,v),arch(q,v),arch(q,u),paint,snow);
        }
      }
      for (let x=a;x<d-.1;x+=1.29) {
        if (x!==a && !edge) continue;
        bar(arch(x,u),arch(x,v),x===a ? .072 : .032,x===a ? trim : 0x172332);
      }
    }
    for (const side of sides)
      bar(arch(a,side*.5),arch(d,side*.5),.057,0x4d5053);
  }
  for (const x of [-15.3,14.55]) {
    for (let i=-8;i<8;i++) {
      const l=arch(x,i/8), r=arch(x,(i+1)/8);
      if (x<0 || Math.abs(i+.5)<4)
        quad(point(x,.14,i*.5075),l,r,point(x,.14,(i+1)*.5075),glass);
      else
        quad(point(x,1.34,i*.5075),l,r,point(x,1.34,(i+1)*.5075),glass);
      if (!(i%2)) bar(point(x,.10,i*.5075),l,.048,trim);
      bar(l,r,.094,trim);
    }
    bar(point(x,1.45,-4),point(x,1.45,4),.075,trim);
    bar(point(x,.08,4),point(x,1.55,4),.065,trim);
  }
  for (const x of footings) {
    const w = center(x), g=ground(x,w);
    bar([x,g-.36,w],[x,y-.12,w],.435,0xa7977b,14);
    box(x,g-.082,w,1.54,.46,1.54,0xaba699,0xdbe3e6);
    bar([x,g+.14,w],[x,g+.28,w],.608,0x8b887e,16);
    bar([x,g+.28,w],[x,g+.36,w],.565,iron,16);
    for (let j=0;j<8;j++) {
      const a=j*Math.PI/4;
      box(x+.51*Math.cos(a),g+.388,w+.51*Math.sin(a),.078,.07,.078,zinc);
    }
    bar([x,y-.79,w],[x,y-.68,w],.479,bronze,14);
    box(x,y-.23,w,1,.44,5.28,bronze);
    box(x,y-.55,w,1,.25,1.28,0x9e9381);
    for (const side of sides)
      bar([x,y-1.03,w],[x,y-.24,w+side*1.13],.136,bronze,4);
  }
  // Entry/exit rails and transfer wheels outside the open uphill end.
  for (const side of sides) {
    const z=.75+side*2.55;
    box(16.8,y+.06,z,4.7,.26,.33,steel);
    for (let j=0;j<7;j++) {
      const x=14.98+j*.64;
      bar([x,y+.39,z-.15],[x,y+.39,z+.15],.282,iron,10);
      bar([x,y+.39,z-.163],[x,y+.39,z+.163],.174,zinc,10);
      bar([x,y+.39,z-.20],[x,y+.39,z+.20],.065,iron,8);
    }
    for (let j=0;j<4;j++) box(14.8+j*1.38,y+.89,z+side*.25,.05,1.22,.055,steel);
    box(16.87,y+1.48,z+side*.25,4.22,.053,.055,steel);
  }
  ladder(b,14.12,ground(14.12,.75),y,.75);
  chair(b,10.25,y+.02,-1.86,1);
  chair(b,-7,y+.33,center(-7)+2.57,-1);
  // Two separate loading tracks and six narrow swing gates on the first.
  for (const x of [-12.8,-2.4]) {
    const w = center(x);
    for (let j=0;j<10;j++) {
      const a=Math.PI*(.5+j/10), d=a+Math.PI/10;
      bar([x+2.45*Math.cos(a),y-.10,w+2.56*Math.sin(a)],
          [x+2.45*Math.cos(d),y-.10,w+2.56*Math.sin(d)],.105,steel);
    }
    for (const sign of sides) {
      const u=x+sign*2, g=ground(u,w+5.5);
      bar([u,g-.12,w+5.5],[u,g+2.55,w+5.5],.073,steel);
    }
    box(x,ground(x,w+5.5)+2.41,w+5.5,4.2,.37,.17,scarlet);
    if (x===-2.4) for (let j=-3;j<=3;j++) {
      const u=x+j*.61, g=ground(u,w+5.5);
      box(u,g+.49,w+5.5,.13,1.12,.18,iron);
      if (j<3) box(u+.26,g+.94,w+5.5,.44,.075,.08,pad);
    }
  }
  // Small attendant booth, ~4 x 3.5 m in the return cloud.
  const g=ground(-3,10.25);
  box(-3,g-.17,10.25,4.23,.76,3.68,0x8f887a);
  box(-3,g+.237,10.25,4.11,.094,3.55,0xb6ada1,snow);
  box(-3,g+.73,10.25,3.88,1.22,3.27,0x824f39);
  for (const side of sides) {
    for (let i=-10;i<=10;i++) box(-3+i*.185,g+.82,10.25+side*1.64,.033,1.09,.025,0x6e4632);
    for (let i=-8;i<=8;i++) box(-3+side*1.94,g+.82,10.25+i*.187,.025,1.09,.034,0x6e4632);
  }
  box(-3,g+2.24,10.25,3.78,1.86,3.17,glass);
  box(-3,g+1.35,10.25,4.02,.106,3.43,bronze);
  for (const side of sides) {
    for (let i=-2;i<=2;i++) box(-3+i*.937,g+2.24,10.25+side*1.60,.10,1.96,.105,bronze);
    for (let i=-1;i<=1;i++) box(-3+side*1.90,g+2.24,10.25+i*.81,.1,1.96,.11,bronze);
  }
  box(-3.47,g+1.31,11.985,1.02,2.43,.11,0x654534);
  box(-3.47,g+1.88,12.048,.78,.95,.043,glass);
  box(-3.13,g+1.16,12.097,.16,.055,.082,zinc);
  box(-3.47,g+.045,12.36,1.32,.35,.74,0x8f887a);
  // Low gable on the timber operator hut. The roofline and ladder are
  // particularly clear in the view looking downhill from the timber fence.
  box(-3,g+3.04,10.25,4.05,.26,3.5,0x603d30);
  for (const side of sides) {
    const end=-3+side*1.95, edge=10.25+side*1.94;
    const roof=(x,z)=>[x,g+3.97-.43*Math.abs(z-10.25),z];
    quad([end,g+3.10,8.48],[end,g+3.89,10.22],[end,g+3.89,10.28],[end,g+3.10,12.02],0x714837);
    quad(roof(-5.18,edge),roof(-5.18,10.25),roof(-.82,10.25),roof(-.82,edge),0x49474a,snow);
    bar(roof(-5.18,edge),roof(-.82,edge),.11,0x453b36,4);
    for (const x of [-5.18,-.82]) bar(roof(x,edge),roof(x,10.25),.113,0x55453c,4);
    for (let i=1;i<=9;i++) {
      const x=-5.18+i*.435;
      bar(roof(x,edge),roof(x,10.25),.023,0x353538,4);
    }
  }
  ladder(b,-.96,g,g+3.38,9.02);
  // Timber edge fence curves away from the lift below tower 2.
  let previous;
  for (let i=0;i<22;i++) {
    const x=13+i*2.18, z=-9.1+Math.pow(Math.max(0,x-32),2)*.011;
    const h=ground(x,z);
    box(x,h+.80,z,.18,2.1,.18,0x684633);
    if (previous) for (const level of [.49,.96,1.43])
      bar([previous[0],previous[1]+level,previous[2]],[x,h+level,z],.116,0x845539,4);
    previous=[x,h,z];
  }
}

function tower(b,x,y,z,g,angle,compression) {
  const {bar,box} = b;
  const head=y+(compression ? .88 : -.54);
  bar([x,g-.62,z],[x,g+.56,z],.71,0xa6a398,12);
  bar([x,g+.18,z],[x,head,z],.439,steel,12);
  ladder(b,x+.48,g+.62,head+.47,z);
  if (!compression) bar([x,g-.20,z],[x,g+2.15,z],.733,pad,12);
  box(x,head,z,.62,.39,6.64,steel);
  box(x,head+.26,z,.95,.145,5.13,iron);
  for (const sign of sides) {
    const w=z+sign*2.65, dz=sign*1.78;
    bar([x,head-1.75,z],[x,head,z+dz],.123,steel);
    bar([x,head+.08,z+sign*2.88],[x,head+1.48,z+sign*3.15],.105,steel);
    for (const j of [-2,0,2]) box(x+sign*.43,head+.88,z+j,.05,1.23,.05,steel);
    box(x+sign*.43,head+1.47,z,.055,.068,4.17,zinc);
    const height=y+(compression ? .28 : -.28);
    for (const j of [-1,1]) {
      const edge=x+j*1.86;
      bar([x,head,z+sign*2.36],[edge,height+j*1.86*angle,w],.113,iron,4);
    }
    bar([x-2.42,height-2.42*angle,w],[x+2.42,height+2.42*angle,w],.144,steel);
    for (let i=-3.5;i<=3.5;i++) {
      const a=x+i*.606, h=height+i*.606*angle;
      bar([a,h,w-.138],[a,h,w+.138],.267,rubber,10);
      bar([a,h,w-.163],[a,h,w+.163],.185,zinc,10);
    }
  }
}

function catenary(b, supports, width, radius, spacing, carrier) {
  for (const side of sides) {
    let next = supports[0][0]+spacing*(side===1 ? .65 : .26);
    for (let i=1;i<supports.length;i++) {
      const [a,h,w]=supports[i-1], [d,y,z,sag]=supports[i];
      const at = t => [a+(d-a)*t, h+(y-h)*t-4*sag*t*(1-t), w+(z-w)*t+side*width];
      const n=Math.max(3,Math.ceil((d-a)/4));
      for (let j=0;j<n;j++) b.bar(at(j/n),at((j+1)/n),radius,0x363c40,5);
      for (;next<d;next+=spacing) carrier(b,...at((next-a)/(d-a)),-side);
    }
  }
}

function quicksilver(b, ground) {
  const dy=ground(0,.75)-14.05;
  terminal(b,ground,dy);
  // [along, elevation, cross, estimated unloaded sag in preceding span]
  const spans = [[14.2,17.96,.75,0],[25.3,18.52,.77,.08],[64.8,28.14,.73,.39],
    [108,33.34,.68,.44],[191.8,40.65,.56,1.16],[320,53.96,.36,2.53],
    [454.6,71.43,.10,2.74]];
  for (const p of spans) p[1]+=dy;
  for (let i=1;i<spans.length;i++) {
    const [x,y,z]=spans[i], a=spans[i-1], d=spans[i+1] || [484,73+dy];
    tower(b,x,y,z,ground(x,z),(d[1]-a[1])/(d[0]-a[0]),i===1);
  }
  catenary(b,spans,2.65,.071,34.45,chair);
  return {anchor:18.38+dy, last:spans.at(-1)};
}

function platter(b,ground,length) {
  // Small isolated returns at the ends extend slightly past the route points.
  const spans = [-4.2,34.8,83.7,132.2,length+5.7].map((x,i) => {
    const w=-.44-.003*x, g=ground(x,w), h=g+(i===0 || i===4 ? 3.38 : 3.98);
    b.bar([x,g-.28,w],[x,h+.27,w],.182,steel,9);
    b.bar([x,g-.14,w],[x,g+1.15,w],.27,pad,9);
    b.box(x,h+.22,w,.32,.19,2.35,iron);
    if (i===0 || i===4) {
      b.bar([x,h-.13,w],[x,h+.10,w],.97,iron,16);
      b.box(x,h+.54,w,1.68,.53,1.48,0x858c88);
      b.box(x,h+.85,w,1.76,.11,1.57,zinc,snow);
    } else for (const sign of sides) {
      b.box(x,h-.16,w+sign*.96,1.42,.28,.26,steel);
      b.bar([x,h-1,w],[x,h+.22,w+sign*.9],.07,steel);
    }
    return [x,h,w,.44];
  });
  catenary(b,spans,.96,.046,12.5,({bar,box},x,y,w,dir)=>{
    box(x,y,w,.32,.22,.21,iron);
    bar([x,y,w],[x-dir*.38,y-.5,w],.054,steel);
    bar([x-dir*.38,y-.5,w],[x-dir*.38,y-1.83,w],.048,0xc7a342);
    bar([x-dir*.38,y-1.83,w],[x-dir*.38,y-1.96,w],.23,rubber,9);
  });
  return spans[0];
}

function carpet(b, ground, length) {
  // A continuous metal apron down to ground level, with removable pale
  // summer panels (visible on the aerials) over a dark ribbed winter belt.
  const {bar,box,quad}=b;
  const n=Math.ceil(length/.70), step=length/n;
  const at=x=>Math.max(ground(x,-.62),ground(x,0),ground(x,.62))+.37;
  for (let i=0;i<n;i++) {
    const a=i*step,d=(i+1)*step,h=at(a),y=at(d);
    quad([a,h,-.64],[a,h,.64],[d,y,.64],[d,y,-.64],i%2?0xc3c6bf:0xc9cdc7,0x30383a);
    bar([a,h+.008,-.59],[a,h+.008,.59],.021,iron,4);
    for (const side of sides) {
      const w=side*.64;
      quad([a,h,w],[a,h-.95,w],[d,y-.95,w],[d,y,w],iron);
      bar([a,h+.03,w],[d,y+.03,w],.087,zinc);
    }
  }
  for (const x of [0,length]) {
    const y=at(x);
    box(x,y-.27,0,1.08,.56,1.48,steel);
    box(x,y+.04,0,1.11,.074,1.48,0xd8b04f);
    bar([x,y-.5,.87],[x,y+.81,.87],.071,iron);
    box(x,y+.76,.87,.36,.33,.31,scarlet);
  }
}

// 2019, 2021 and 2023 snow-free NAIP show two pale strips *between* cars.
// Keep that visible trace but not the elevated belt, control pedestals and
// bright boarding plates from the winter model. No operating dates inferred.
function villageCover(b, ground, length) {
  const n=Math.ceil(length/.52);
  const p=(i,w)=>{
    const s=i*length/n;
    return [s,ground(s,w)+.085,w];
  };
  for(let i=0;i<n;i++) {
    const a=p(i,-.45), d=p(i,.45), c=p(i+1,.45), e=p(i+1,-.45);
    b.quad(a,d,c,e,Math.floor(i/4)%2 ? 0xbcbcb4 : 0xc3c3bb);
    for (const [l,r] of [[a,e],[d,c]]) {
      b.quad(l,r,[r[0],r[1]-.27,r[2]],[l[0],l[1]-.27,l[2]],0x898982);
      b.bar(l,r,.026,0x92948d,4);
    }
    if (!(i%4)) b.bar(a,d,.018,0x969792,4);
  }
}

// --- Resort network ------------------------------------------------------
// Preserve the vertices in the route extract, including switch points. The
// SuperConnect has two mapped sections meeting at the same loading station.
// A disconnected part is never joined to the previous one by a new line.
// https://liftblog.com/peak-8-superconnect-breckenridge-co/
// https://liftblog.com/breckconnect-gondola-breckenridge-co/
// https://liftblog.com/snowflake-breckenridge-co/
// https://liftblog.com/a-breckenridge-co/
// https://liftblog.com/beaver-run-superchair-breckenridge-co/
function pathsFor(feature, x0, z0) {
  const paths=[];
  for (const line of feature.lines) {
    if (line.length<2) continue;
    let path=paths.at(-1), p=path?.at(-1);
    if (p && Math.hypot(line[0][0]-x0-p.x,z0-line[0][1]-p.z)<.01)
      p.stop='mid';
    else { path=[]; paths.push(path); p=null; }
    for (const [e,n] of line) {
      const x=e-x0,z=z0-n, d=p ? Math.hypot(x-p.x,z-p.z) : 0;
      if (p && d<.01) continue;
      p={x,z,s:(p?.s||0)+d};
      path.push(p);
    }
  }
  return paths.filter(path=>path.length>=2);
}

function liftStyle(f) {
  const cabin=f.type==='gondola', tow=f.type==='t-bar';
  const fixed=['double','triple'].includes(f.type) || f.name==='Zendo Chair';
  const quick=f.name==='Quicksilver SuperChair';
  return {
    name:f.name, cabin,tow,fixed,quick,seats:f.capacity,
    gauge:cabin?3.3:tow?1.07:fixed?1.94:f.capacity===6?2.65:2.42,
    pitch:cabin?47:tow?15:fixed?26:quick?34.45:36,
    span:cabin?114:tow?49:fixed?68:99,
    body:f.name==='Beaver Run SuperChair'?0x995832:quick?0x92887c:cabin?0x686e75:0x858c94,
  };
}

function normalize(dx,dz) {
  const len=Math.hypot(dx,dz)||1;
  return [dx/len,dz/len];
}

// Plan the spans on the mapped polyline, not a straight line joining its
// endpoints. Only the Quicksilver base has surveyed sheave heights. Elsewhere
// infer spans from grade and clearance, retaining bends and terminal positions.
function liftProfile(path, style, ground, join) {
  const {name,cabin,tow,fixed,gauge}=style, first=path[0], last=path.at(-1);
  first.stop='base'; last.stop='top';
  for (let i=1;i<path.length-1;i++) {
    const a=path[i-1],p=path[i],d=path[i+1];
    const [u,v]=normalize(p.x-a.x,p.z-a.z), [r,t]=normalize(d.x-p.x,d.z-p.z);
    if (cabin && u*r+v*t<.9) p.stop='mid';
    else if (name==='Snowflake' && i===2) p.stop='platform';
    else if (u*r+v*t<.9) p.stop='turn';
  }
  // Approximate upper Quicksilver support chainages from tower shadows in
  // the 2023 town orthophoto. Positions in the tree shade are interpolated.
  // Carry both ropes from the exact last detailed tower, not the old tile edge.
  const anchors=[];
  if (join) {
    first.x=join[0]; first.s=join[0]; first.z=join[2]; first.stop='splice';
    anchors.push(558,664,773,902,1030,1133,1237,1348,1470,1575,1665);
  } else if (name==='A-Chair') anchors.push(804); // mid-unload in the NAIP corridor
  else if (name==='Peak 8 SuperConnect') anchors.push(94,174,668,753);
  const nodes=[first];
  for (let i=1;i<path.length;i++) {
    const a=path[i-1],d=path[i], span=d.s-a.s;
    const cuts=anchors.filter(s=>s>a.s && s<d.s);
    if (!join && !tow && span>90) {
      if (a.stop && a.stop!=='turn') cuts.push(a.s+29);
      if (d.stop && d.stop!=='turn') cuts.push(d.s-29);
    }
    cuts.push(d.s); cuts.sort((a,b)=>a-b);
    let start=a.s;
    for (const end of cuts) {
      const n=join?1:Math.ceil((end-start)/style.span);
      for (let j=1;j<=n;j++) {
        const s=start+(end-start)*j/n,t=(s-a.s)/span;
        if (end===d.s && j===n) nodes.push(d);
        else nodes.push({s,x:a.x+t*(d.x-a.x),z:a.z+t*(d.z-a.z),
          stop:name==='A-Chair' && s===804?'platform':null});
      }
      start=end;
    }
  }
  for (let i=0;i<nodes.length;i++) {
    const p=nodes[i], a=nodes[i-1]||p, d=nodes[i+1]||p;
    const [au,av]=normalize(p.x-a.x,p.z-a.z), [du,dv]=normalize(d.x-p.x,d.z-p.z);
    [p.u,p.v]=normalize(au+du,av+dv);
    if (p.stop==='splice') { p.u=1; p.v=0; }
    p.g=ground(p.x,p.z);
    const edge=Math.max(p.g,ground(p.x-gauge*p.v,p.z+gauge*p.u),ground(p.x+gauge*p.v,p.z-gauge*p.u));
    let height=cabin?16:tow?4.55:fixed?10.3:12.9;
    if (p.stop && p.stop!=='turn') height=cabin?5.4:tow?3.8:4.3;
    else if (!tow && (a.stop || d.stop)) height=cabin?11:8.6;
    // The Peak 8 line passes OVER Beaver Run and C-Chair. Bracket each
    // crossing with high towers instead of placing a support on top of it.
    if (name==='Peak 8 SuperConnect' &&
       (Math.abs(p.s-133)<43 || Math.abs(p.s-711)<45)) height=28;
    p.y=p.stop==='splice'?join[1]:edge+height;
    p.sag=Math.min(3.2,(p.s-a.s)**2*(tow?.00017:.000155));
  }
  // Check the interior of both spans. Raise supports rather than lifting
  // isolated rope samples: each run remains a smooth, continuous parabola.
  for (let i=1;i<nodes.length;i++) {
    const a=nodes[i-1],d=nodes[i],count=Math.max(4,Math.ceil((d.s-a.s)/6));
    let deficit=0;
    for (let j=1;j<count;j++) {
      const t=j/count, f=1-t;
      const x=a.x*f+d.x*t,z=a.z*f+d.z*t;
      const dx=(a.v*f+d.v*t)*gauge,dz=(a.u*f+d.u*t)*gauge;
      const floor=Math.max(ground(x-dx,z+dz),ground(x+dx,z-dz));
      const need=tow?3.15:cabin?8.2:6.2;
      const factor=(a.stop?0:f)+(d.stop?0:t);
      const clearance=factor*need+(1-factor)*(tow?2.8:3.8);
      const gap=floor+clearance-(a.y*f+d.y*t-4*d.sag*t*f);
      deficit=Math.max(deficit,gap/Math.max(.15,factor));
    }
    if (!a.stop) a.y+=deficit;
    if (!d.stop) d.y+=deficit;
  }
  return nodes;
}

// Terminal and tower fittings are expressed in metres along/across the
// local tangent. Only the frame rotates, never the vertical supports.
function fittings(b,p,ground) {
  const yaw=-Math.atan2(p.v,p.u);
  const at=(s,h,w)=>[p.x+s*p.u-w*p.v,p.y+h,p.z+s*p.v+w*p.u];
  const box=(s,h,w,dx,dy,dz,paint,wet)=>b.box(...at(s,h,w),dx,dy,dz,paint,wet,yaw);
  const post=(s,w,h,r,paint)=>{
    const [x,y,z]=at(s,h,w),g=ground(x,z);
    if (g>y) return;
    b.bar([x,g-.45,z],[x,y,z],r,paint,8);
    b.box(x,g-.04,z,r*2.98,.59,r*2.98,0xa39e95,snow,yaw);
  };
  return {at,box,post};
}

function lineTower(b,p,style,ground) {
  const {gauge:w,tow}=style;
  const {at,box}=fittings(b,p,ground);
  const radius=tow?.17:.38, y=p.y-(tow?.12:.46);
  b.bar([p.x,p.g-.56,p.z],[p.x,y,p.z],radius,iron,7);
  b.bar([p.x,p.g-.32,p.z],[p.x,p.g+(tow?.85:1.74),p.z],radius*1.5,0xdca92d,7);
  box(0,tow?-.15:-.44,0,tow?.25:.48,tow?.22:.36,2*w+.64,steel);
  for (const side of sides) {
    const z=side*w;
    box(0,-.20,z,tow?1.45:3.54,tow?.26:.35,tow?.24:.39,iron);
    if (tow) continue;
    b.bar(at(0,-1.87,0),at(0,-.39,z*.87),.116,steel,4);
    box(0,-.10,z,3.78,.113,.45,zinc);
    box(0,.14,z+side*.32,.105,1.03,.103,steel);
  }
  if (!tow) {
    box(0,.61,0,.077,.09,2*w+.74,zinc);
    box(0,.24,0,.13,.9,.13,steel);
  }
}

function endStation(b,p,style,ground) {
  const {gauge:w,tow,fixed,cabin,quick,body}=style;
  const {at,box,post}=fittings(b,p,ground);
  const mid=p.stop==='mid', platform=p.stop==='platform', turn=p.stop==='turn';
  if (tow || fixed || turn || platform) {
    // Exposed bullwheel, or a straight-through low platform on the two old
    // fixed-grip lines. A bend is not automatically a boarding station.
    post(0,0,.24,tow?.24:.39,steel);
    if (!platform) {
      b.bar(at(0,-.148,0),at(0,.107,0),w,iron,16);
      b.bar(at(0,.11,0),at(0,.18,0),w*.87,steel,16);
    }
    box(0,.21,0,1.26,.26,w*2+.42,zinc);
    if (!turn && !platform) {
      box(0,.67,0,tow?1.54:3.85,.74,w*1.62,0x687278);
      box(0,1.1,0,tow?1.69:4.03,.14,w*1.79,zinc,snow);
    }
    if (platform) {
      for (const side of sides) box(0,-.15,w*side,6.3,.27,.4,steel);
      for (const s of [-2.45,2.45]) post(s,0,.11,.25,iron);
    }
    return;
  }
  const half=cabin?12.9:mid?13.2:quick?10.85:9.1;
  // The upper Quicksilver roof sits almost entirely below the route end.
  const center=quick?-8.6:mid?0:p.stop==='top'?-2.4:2.4;
  const left=center-half,right=center+half, width=mid&&cabin?7.75:w+1.38;
  const bottom=-.16, eave=cabin?2.09:1.45, top=eave+(cabin?1.2:1.36);
  for (const side of sides) {
    const s=center+side*half*.68;
    post(s,0,-.05,.51,quick?bronze:steel);
    box(s,-.32,0,1.16,.42,w*2+.2,iron);
    box(center,-.04,side*width,2*half,.28,.155,trim);
    box(center,.43,side*(width+.07),half*.92,.54,.12,scarlet);
    box(center,-.26,side*w,2*half+.75,.22,.31,iron);
  }
  box(center,(bottom+eave)*.5,0,2*half,eave-bottom,width*2,body);
  // Curved shell, glazed gable, and a smoke-blue band at each shoulder.
  for (let j=-4;j<4;j++) {
    const h=t=>eave+(top-eave)*(1-t*t);
    const a=j/4,d=(j+1)/4;
    const band=Math.abs(j+.5)>2;
    b.quad(at(left,h(a),a*width),at(left,h(d),d*width),at(right,h(d),d*width),at(right,h(a),a*width),
      band?0x364758:0xa5a9aa,band?undefined:snow);
    for (const s of [left-.021,right+.021]) {
      const l=at(s,h(a),a*width),r=at(s,h(d),d*width);
      b.quad(at(s,.12,a*width),l,r,at(s,.12,d*width),glass);
      b.bar(l,r,.094,trim,4);
      if (!(j%2)) b.bar(at(s,.08,a*width),l,.059,steel,4);
    }
  }
  for (const s of [left-.06,right+.06]) box(s,eave*.79,0,.097,.086,width*2,steel);
  for (const side of sides) {
    const s=center+side*(half+.58);
    box(s,-.19,0,.63,.32,w*2+.69,steel);
    for (const k of sides) box(s,-.05,k*w,1.39,.41,.54,iron);
  }
}

// One small, shared carrier template per capacity. Chair and cabin hardware
// remains upright on steep runs while each grip follows its own cable.
function carrierGeometry(style,material) {
  const b=batch(), {box,bar}=b;
  if (style.tow) {
    box(0,-.16,0,.34,.35,.28,iron);
    box(0,-1.16,0,.088,1.95,.088,0xd7ab4a);
    if (style.seats===2) box(0,-2.07,0,.14,.14,1.13,rubber);
    else bar([0,-2.01,0],[0,-2.12,0],.23,rubber,8);
  } else if (style.cabin) {
    box(0,-.61,0,.19,1.22,.25,iron);
    box(0,-1.26,0,2.11,.34,2.27,steel);
    box(0,-2.10,0,2.09,1.42,2.23,0x223b4b);
    box(0,-3.02,0,2.06,.47,2.24,0x858e97);
    box(0,-3.33,0,1.87,.18,2.06,iron);
    for (const side of sides) {
      box(0,-2.11,side*1.13,.09,1.43,.06,zinc);
      box(0,-2.89,side*1.14,1.71,.134,.06,scarlet);
      for (const x of [-1,1]) box(x,-2.11,side*1.09,.15,1.5,.155,steel);
    }
  } else {
    const width=style.seats*.57+.25;
    box(0,-.50,0,.136,1.08,.123,steel);
    box(0,-1.06,0,.113,.115,width,zinc);
    for (const side of sides) box(0,-1.94,side*width*.5,.101,1.87,.101,steel);
    box(.18,-2.88,0,.72,.159,width+.08,rubber);
    box(-.085,-2.35,0,.155,.53,width,0x2c3338);
    box(.27,-2.24,0,.464,.07,width+.1,steel);
  }
  return b.finish(material).mesh.geometry;
}

function buildLine(b,nodes,style,ground,placements) {
  for (const p of nodes) {
    if (p.stop==='splice') continue;
    if (p.stop) endStation(b,p,style,ground);
    else lineTower(b,p,style,ground);
  }
  for (const side of sides) {
    const w=side*style.gauge, cable=[];
    const edge=p=>({x:p.x-p.v*w,y:p.y,z:p.z+p.u*w,u:p.u,v:p.v});
    let next=nodes[0].s+style.pitch*(side>0?.70:.54);
    if (style.quick) {
      const phase=14.2+style.pitch*(side>0?.65:.26);
      next=phase+Math.ceil((nodes[0].s-phase)/style.pitch)*style.pitch;
    }
    cable.push(edge(nodes[0]));
    for (let i=1;i<nodes.length;i++) {
      const a=nodes[i-1],d=nodes[i],span=d.s-a.s;
      const p=edge(a),q=edge(d);
      const n=Math.max(3,Math.ceil(span/10));
      const at=t=>({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t-4*d.sag*t*(1-t),
        z:p.z+(q.z-p.z)*t,u:p.u+(q.u-p.u)*t,v:p.v+(q.v-p.v)*t});
      const yaw=-Math.atan2(q.z-p.z,q.x-p.x)+(side>0?Math.PI:0);
      for (let j=1;j<=n;j++) cable.push(at(j/n));
      for (;next<d.s;next+=style.pitch) {
        const away=style.tow?2:style.fixed?4:12;
        if ((a.stop && a.stop!=='splice' && next-a.s<away) || (d.stop && d.s-next<away)) continue;
        const {x,y,z}=at((next-a.s)/span);
        placements.push(new M().makeRotationY(yaw).setPosition(x,y,z));
      }
    }
    b.rope(cable,style.tow?.053:.092);
  }
}

function facilityDescription(style) {
  if (style.cabin) return 'The mapped line bends at Shock Hill and Peak 7 on its way from town to Peak 8. The cabins, station roofs and tower spacing are approximate.';
  if (style.tow) return 'This surface lift follows the mapped learning slope or tow line. The supports and handles are approximate.';
  if (style.name==='Peak 8 SuperConnect') return 'The line passes above Beaver Run and C-Chair, then turns at the intermediate loading station. The tower spacing and cable heights are approximate.';
  if (style.name==='Snowflake') return 'The mapped route includes an intermediate loading area and a turn on the way to Peak 8. The towers and pulley arrangement are approximate.';
  return 'A '+style.seats+'-seat chairlift follows the mapped line. The stations, support spacing and cable heights are modeled approximations.';
}

export function buildLifts({localRoutes,features,groundAt,meta}) {
  const group=new THREE.Group(), items=[], updates=[];
  let apron, showDetail=true, isWinter=false;
  const setGroundDetail = on => {
    showDetail=on;
    if (apron) apron.visible=showDetail && !isWinter;
  };
  group.name='Breckenridge • Lift facilities';
  const material=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  const [east,north]=meta.origin_utm, half=meta.size/2;
  const templates=new Map(), carriers=[];
  const routes=features ?? localRoutes.map(r=>r.feature);
  for (const feature of routes) {
    if (feature.kind!=='lift' || !feature.lines.length) continue;
    const {name,type}=feature;
    const isChair=name==='Quicksilver SuperChair', isTow=name==='Camelback Platter';
    const village=name==='Village Carpet A' || name==='Village Carpet B';
    const detailed=isChair || isTow || type==='conveyor';
    const start=feature.lines[0][0], end=feature.lines[0].at(-1);
    const x=start[0]-east-half, z=north+half-start[1];
    const dx=end[0]-start[0], dz=start[1]-end[1], length=Math.hypot(dx,dz);
    if (length<1) continue;
    const u=dx/length, v=dz/length;
    const ground=(s,w)=>groundAt(x+u*s-v*w,z+v*s+u*w);
    const b=batch(), style=liftStyle(feature), placements=[];
    let item;
    if (isChair) {
      const {anchor,last}=quicksilver(b,ground);
      const nodes=liftProfile([{x:0,z:0,s:0},{x:length,z:0,s:length}],style,ground,last);
      buildLine(b,nodes,style,ground,placements);
      item={name,kind:'Chairlift',position:[x-v*.75,anchor,z+u*.75],
        description:'Two loading tracks feed six-seat chairs at the Village base. The model follows the full mapped line to the upper terminal. Tower positions and cable heights are approximate.'};
    } else if (isTow) {
      const [s,h,w]=platter(b,ground,length);
      item={name,kind:'Surface lift',position:[x+u*s-v*w,h,z+v*s+u*w],
        description:'A low cable carries individual platter handles up the edge of the learning slope.'};
    } else if (type==='conveyor') {
      carpet(b,ground,length);
      item={name,kind:'Learning carpet',position:[x+dx/2,ground(length/2,0)+.43,z+dz/2],
        description:village
          ? 'The winter model shows the learning conveyor. In other seasons, a low cover follows the pale strip visible between parked cars in the 2023 aerial image.'
          : 'A short surface conveyor follows the grade of the beginner area. The belt is shown covered outside winter.'};
    } else {
      const parts=pathsFor(feature,east+half,north+half);
      if (!parts.length) continue;
      for (const path of parts) {
        const nodes=liftProfile(path,style,groundAt);
        buildLine(b,nodes,style,groundAt,placements);
        item??={name,kind:style.cabin?'Gondola':style.tow?'Surface lift':'Chairlift',
          position:[nodes[0].x,nodes[0].y,nodes[0].z],description:facilityDescription(style)};
      }
    }
    const {mesh,update}=b.finish(material);
    mesh.name=name; mesh.userData.facility=item;
    if (detailed) { mesh.position.set(x,0,z); mesh.rotation.y=-Math.atan2(v,u); }
    if (isChair) {
      nameboards(mesh,item.position[1]);
      apron=loadingApron(mesh,groundAt,meta,u,v);
    }
    if (village) {
      const strip=batch();
      villageCover(strip,ground,length);
      const belt=mesh.geometry, cover=strip.finish(material).mesh.geometry;
      mesh.geometry=cover;
      updates.push(winter=>{ mesh.geometry=winter ? belt : cover; });
    }
    group.add(mesh); items.push(item); updates.push(update);
    if (placements.length) {
      const key=type+':'+style.seats;
      if (!templates.has(key)) templates.set(key,carrierGeometry(style,material));
      const moving=new THREE.InstancedMesh(templates.get(key),material,placements.length);
      placements.forEach((m,i)=>moving.setMatrixAt(i,m));
      moving.name=name+' • carriers'; moving.userData.facility=item;
      moving.position.copy(mesh.position); moving.rotation.copy(mesh.rotation);
      moving.castShadow=moving.receiveShadow=true;
      moving.computeBoundingBox(); moving.computeBoundingSphere();
      moving.updateMatrix();
      const bounds=moving.boundingBox.clone().applyMatrix4(moving.matrix);
      carriers.push({moving,bounds});
      group.add(moving);
    }
  }
  // Hide only sub-pixel carriers at wide overview distances. The actual
  // route, both cables, towers and terminals remain present at every zoom.
  const eye=new V();
  function frame(camera,exag=1) {
    eye.copy(camera.position); eye.y/=exag;
    for (const {moving,bounds} of carriers) moving.visible=bounds.distanceToPoint(eye)<2100;
  }
  return {group,items,setGroundDetail,frame,updateSeason(season){
    isWinter=season==='winter';
    for (const update of updates) update(isWinter);
    setGroundDetail(showDetail);
  }};
}
