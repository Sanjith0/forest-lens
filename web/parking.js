import * as THREE from 'three';

// Hand-picked vehicle centres in the 2048², north-up NAIP 2023-08-31 crop.
// Ground fusions preserve those pixels. A few representative shapes match the
// visible lengths, colours and bay angles; not current occupancy or model IDs.
// [pixel east, pixel south, heading from +Z toward +X, silhouette, paint]
const spaces = [
  // The Maggie lot, rows on either side of the long conveyor.
  [914,566, 198,'s','slate'], [922,565, 197,'s','silver'], [931,563, 197,'u','pearl'],
  [940,562, 198,'h','red'], [948,560, 194,'u','white'], [956,558, 196,'h','black'],
  [965,557, 193,'p','white'], [973,555, 191,'s','pearl'],
  [926,602,  10,'u','white'], [934,602,  11,'s','slate'], [941,600,  10,'h','pearl'],
  [950,598,  13,'u','white'], [960,595,  12,'p','silver'], [972,593, 14,'u','white'],
  [979,591,  12,'u','pearl'], [986,589,  12,'s','silver'],
  [928,625, 192,'h','black'], [938,623, 194,'u','pearl'], [946,622, 191,'h','red'],
  [955,619, 194,'p','silver'], [964,618, 194,'s','steel'], [975,615, 194,'u','white'],
  [983,613, 194,'s','pearl'], [991,611, 193,'h','white'],
  // East edge against Shavano and short conveyor by the lodge.
  [1029,637,87,'p','white'], [1029,644,88,'u','black'],
  [1029,654,87,'s','blue'], [1030,664,87,'u','pearl'],
  [946,683,  7,'s','pearl'], [956,681, 10,'v','white'],
  [966,679, 11,'u','white'], [979,675,  9,'v','slate'],
  [968,705,191,'p','slate'], [977,702,190,'s','wine'],

  // Beaver Run lot. No vehicles on the lift corridor or the access road.
  [523,1176, 212,'p','pearl'], [497,1191, 212,'u','white'], [494,1220, 211,'s','pearl'],
  [434,1214, 252,'s','steel'], [424,1227, 254,'s','slate'],
  [412,1247, 253,'p','black'], [404,1255, 250,'h','red'], [401,1262, 252,'s','steel'],
  [394,1269, 252,'s','slate'], [390,1276, 253,'u','white'], [378,1289, 253,'s','slate'],
  [473,1248, 212,'s','black'], [466,1265,211,'p','white'],
  [433,1281, 212,'s','pearl'], [446,1291, 212,'u','white'], [436,1305, 211,'s','slate'],
  [418,1303, 212,'p','slate'], [411,1309, 212,'s','black'], [401,1320, 212,'s','black'],
  [397,1328, 209,'u','white'], [408,1334,211,'s','slate'], [414,1330,213,'s','steel'],
  [463,1330,  73,'p','pearl'], [454,1346, 73,'p','steel'],
  // Southwest diagonal row alongside the low white canopy.
  [322,1348,  58,'u','blue'], [339,1351, 57,'p','white'], [331,1364, 58,'s','black'],
  [325,1371,  59,'p','pearl'], [322,1379, 57,'s','silver'], [317,1385, 58,'u','pearl'],
  [312,1392,  58,'s','steel'], [307,1397, 56,'s','slate'], [303,1404, 58,'u','white'],
  [299,1411,  58,'s','pearl'], [293,1417, 57,'h','slate'],
  [309,1369, 238,'s','white'], [301,1373,238,'s','slate'],
  [293,1388, 239,'s','silver'], [288,1394,237,'u','pearl'],
];
const paint = {
  white:0xebece8, pearl:0xdadbd4, silver:0xacb4b7, steel:0x61788b,
  slate:0x39434e, black:0x262b2d, red:0xa64032, wine:0x754139, blue:0x2089ab
};
// Length, width, height, wheel radius, cabin aft/fore and roof aft/fore.
// Last four values are fractions of half-length measured from the centre.
const bodies = {
  h:[4.06,1.77,1.50,.31, -.94,.54,-.78,.17],
  s:[4.60,1.83,1.46,.32, -.81,.54,-.45,.15],
  u:[4.82,1.92,1.76,.36, -.97,.53,-.86,.20],
  p:[5.38,2.01,1.84,.38, -.32,.57,-.28,.27],
  v:[5.50,2.03,2.27,.36, -.98,.72,-.94,.44],
};

// Traced in the same pixel coordinates as spaces. Leave the driveway on the
// east, the little structures to the west, and the ski apron to the south open.
const verge = [[895,563],[909,559],[922,557],[934,556],[951,552],[962,550],[974,547]];
const curb = [[972,761],[995,732],[1001,719],[1009,692],[1015,685],[1022,680],
              [1036,676],[1052,673],[1060,671]];

// Bake a small, deterministic surface material once, not a new imagery layer.
// The 30 cm photo gives the rows and edges, not individual painted linework.
// Break up light separators so they read as worn traces on compacted gravel.
function lotMap(metres) {
  const n=1024, scale=n/256;
  function canvas(size) {
    const el=document.createElement('canvas');
    el.width=el.height=size;
    return el.getContext('2d');
  }
  let seed=2831;
  const grain=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const g=canvas(n), mask=canvas(n);
  const pixels=g.createImageData(n,n);
  for (let i=0;i<pixels.data.length;i+=4) {
    const val=148+42*(grain()-.5);
    pixels.data[i]=val+4;
    pixels.data[i+1]=val+1;
    pixels.data[i+2]=val-4;
    pixels.data[i+3]=255;
  }
  g.putImageData(pixels,0,0);
  // Larger mottling plus fine aggregate. Smoothed refills keep the pattern
  // continuous across this one lot, with no repeating pavement tile.
  for (const [size,alpha] of [[23,.18],[83,.12],[304,.17]]) {
    const sample=canvas(size), field=sample.createImageData(size,size);
    for (let i=0;i<field.data.length;i+=4) {
      const val=148+92*(grain()-.5);
      field.data[i]=val+6; field.data[i+1]=val+3;
      field.data[i+2]=val-4; field.data[i+3]=255;
    }
    sample.putImageData(field,0,0);
    g.globalAlpha=alpha;
    g.drawImage(sample.canvas,0,0,n,n);
  }
  g.globalAlpha=1;
  g.setTransform(scale,0,0,scale,-832*scale,-520*scale);
  // Rows are inferred from only the occupied sections. Widths and colour are
  // illustrative; this scene neither enumerates stalls nor asserts access.
  function row(x,z,angle,count,spacing,depth) {
    g.save();
    g.translate(x,z);
    g.rotate(-angle*Math.PI/180);
    for (let j=0;j<=count;j++) {
      const left=j*spacing;
      g.fillStyle='rgba(82,75,65,.12)';
      if(j<count) g.fillRect(left+.5,-depth/2,spacing-1,depth);
      for (let k=-depth/2;k<depth/2;k+=.4) {
        g.globalAlpha=.17+.52*grain();
        g.fillStyle='#eee9d5';
        g.fillRect(left-.18+grain()*.055,k,.31+grain()*.09,.33+grain()*.10);
      }
      g.globalAlpha=1;
    }
    g.restore();
  }
  row(910,567.2,11.6,8,8.61,15.2);
  row(921,603.2,12.0,8,8.72,15.4);
  row(923.6,626.5,12.0,8,9.21,15.5);
  row(1030,668.5,88,4,9.0,16.2);
  row(940.5,684,10.4,4,11.04,16.1);
  row(962.3,705.8,10.4,2,10.6,15.3);
  // Contact darkening stays under each car even when the global shadow map
  // is too coarse to resolve the space below the chassis.
  for (const [x,z,a,type] of spaces) {
    if (z>770) continue;
    const [length,width]=bodies[type];
    g.save();
    g.translate(x,z); g.rotate(-a*Math.PI/180);
    g.scale(width*.88/metres,length*.70/metres);
    const shadow=g.createRadialGradient(0,0,.32,0,0,1);
    shadow.addColorStop(0,'rgba(25,22,21,.85)');
    shadow.addColorStop(.62,'rgba(35,32,31,.4)');
    shadow.addColorStop(1,'rgba(42,41,38,0)');
    g.fillStyle=shadow;
    g.fillRect(-1,-1,2,2);
    g.restore();
  }
  const outline=[...verge,[980,568],[990,576],[997,611],[1008,629],
    [1038,631],[1041,668],[1059,669],...curb.slice().reverse(),
    [934,759],[879,731],[892,705],[895,666],[889,637],[877,624],[896,596],[898,580]];
  mask.setTransform(scale,0,0,scale,-832*scale,-520*scale);
  mask.beginPath();
  for(const [x,z] of outline) mask.lineTo(x,z);
  mask.closePath(); mask.fillStyle='white'; mask.fill();
  // Pull the margin into the native seasonal fusion instead of leaving a
  // rectangular high-resolution border against the lower resolution drape.
  mask.globalCompositeOperation='destination-out';
  mask.lineJoin='round';
  for(const width of [16,10,6,4,2]) {
    mask.strokeStyle='rgba(0,0,0,.28)';
    mask.lineWidth=width;
    mask.stroke();
  }
  mask.globalCompositeOperation='destination-in';
  const fade=mask.createLinearGradient(0,706,0,757);
  fade.addColorStop(0,'#fff'); fade.addColorStop(1,'rgba(255,255,255,0)');
  mask.fillStyle=fade;
  mask.fillRect(832,520,256,256);
  g.resetTransform();
  g.globalCompositeOperation='destination-in';
  g.drawImage(mask.canvas,0,0);
  const map=new THREE.CanvasTexture(g.canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

function dressLot(group,groundAt,step,metres) {
  // Use the terrain's own lattice, diagonal and sampled elevations. A flat
  // decal would bridge the grade, concealing wheels on the uphill side.
  const firstX=Math.floor((832-1024)*metres/step), firstZ=Math.floor((520-1024)*metres/step);
  const nx=Math.ceil((1088-1024)*metres/step)-firstX;
  const nz=Math.ceil((776-1024)*metres/step)-firstZ;
  const geo=new THREE.PlaneGeometry(nx*step,nz*step,nx,nz);
  geo.rotateX(-Math.PI/2);
  const {position,uv}=geo.attributes;
  for (let i=0;i<position.count;i++) {
    const x=(firstX+i%(nx+1))*step, z=(firstZ+Math.floor(i/(nx+1)))*step;
    position.setXYZ(i,x,groundAt(x,z)+.006,z);
    uv.setXY(i,(x/metres+192)/256,1-(z/metres+504)/256);
  }
  geo.computeVertexNormals();
  const aggregate=lotMap(metres);
  // The winter fusion borrows NAIP's fine detail, including ghost images
  // of the summer rows. Feather them out with the adjacent snow colour,
  // sampled beside the two conveyors in ground-winter.webp. No extra pass.
  const snow=new Uint8Array(256*256*4);
  function cover(x,z,dx,dz) {
    const along=THREE.MathUtils.clamp((x*dx+z*dz)/(dx*dx+dz*dz),0,1);
    const radius=Math.hypot(x-dx*along,z-dz*along);
    return 1-THREE.MathUtils.smoothstep(radius,16,30);
  }
  // Keep the same light RGB under the transparent texels: linear filtering
  // should not leave a grey outline in the surrounding white snow.
  for (let i=0;i<256*256;i++) {
    const x=832+i%256, z=520+Math.floor(i/256);
    const alpha=Math.max(cover(x-925,z-614,60,-12),cover(x-945,z-695,32,-5));
    snow[i*4]=239; snow[i*4+1]=239; snow[i*4+2]=237; snow[i*4+3]=alpha*246;
  }
  const powder=new THREE.DataTexture(snow,256,256);
  powder.flipY=true;
  powder.minFilter=powder.magFilter=THREE.LinearFilter;
  powder.colorSpace=THREE.SRGBColorSpace;
  powder.needsUpdate=true;
  const mat=new THREE.MeshLambertMaterial({
    map:aggregate,transparent:true,depthWrite:false,opacity:.82,
    polygonOffset:true,polygonOffsetFactor:-.2,polygonOffsetUnits:-1
  });
  const surface=new THREE.Mesh(geo,mat);
  surface.name='Peak 9 · worn aggregate';
  surface.receiveShadow=true;
  surface.raycast=()=>{}; // Transparent margin must never swallow site picks.
  group.add(surface);
  return season=>{
    mat.map=season==='winter' ? powder : aggregate;
    mat.opacity=season==='winter' ? 1 : season==='spring' ? .52 : .82;
  };
}

export function buildParking({groundAt, meta}) {
  const group = new THREE.Group();
  group.name = 'Base parking · aerial context';
  const pos = [], rgb = [], indices = [], caps = [], conveyorRows = [];
  const color = new THREE.Color();
  const sky = new THREE.Color(0xb7d7f0);
  const metres = meta.size / 2048, step = meta.size / (meta.terrain_n - 1);
  const surfaceSeason=dressLot(group,groundAt,step,metres);
  // Match PlaneGeometry's diagonal exactly. groundAt interpolates bilinearly,
  // so sample it only at actual grid corners for wheel contact.
  function pavement(x,z) {
    const a = (x+meta.size/2)/step, b = (z+meta.size/2)/step;
    const u = a-Math.floor(a), v = b-Math.floor(b);
    const l=x-u*step, t=z-v*step;
    const ne=groundAt(l+step,t), sw=groundAt(l,t+step);
    return u+v<=1 ? groundAt(l,t)*(1-u-v)+ne*u+sw*v :
      groundAt(l+step,t+step)*(u+v-1)+ne*(1-v)+sw*(1-u);
  }
  const rubber=0x181c20, trim=0x30393e, alloy=0xa6adb1;
  const sideGlass=0x26394a, frontGlass=0x486477;
  for (const [px,py,angle,type,tone] of spaces) {
    const start=indices.length;
    const x0=(px-1024)*metres, z0=(py-1024)*metres, body=paint[tone];
    const c=Math.cos(angle*Math.PI/180), s=Math.sin(angle*Math.PI/180);
    const [length,width,height,r,back,front,topBack,topFront]=bodies[type];
    const w=width/2, l=length/2, sill=height*.59, belt=sill+.09;
    const axle=l*.62, track=w-.08;
    const ground=(x,z)=>pavement(x0+c*x+s*z,z0-s*x+c*z);
    const a=ground(-track,-axle), b=ground(track,-axle);
    const d=ground(-track,axle), e=ground(track,axle);
    const base=(a+b+d+e)/4, pitch=(d+e-a-b)/(4*axle), roll=(b+e-a-d)/(4*track);

    function face(points, col, frost=false, skyTint=0) {
      const i=pos.length/3;
      color.setHex(col);
      if (frost) caps.push([pos.length,points.length,col]);
      for (let k=0;k<points.length;k++) {
        const [x,y,z]=points[k];
        if (skyTint && k===2) color.lerp(sky,skyTint);
        pos.push(x0+c*x+s*z,base+pitch*z+roll*x+y,z0-s*x+c*z);
        rgb.push(color.r,color.g,color.b);
      }
      for (let j=2;j<points.length;j++) indices.push(i,i+j-1,i+j);
    }
    // Rings run counterclockwise from above. Stitching successive rings
    // produces outward-facing side panels, with clipped corners at bumpers.
    function ring(y,x,rear,nose,k=.13) {
      return [[-x+k,y,rear],[-x,y,rear+k],[-x,y,nose-k],[-x+k,y,nose],
              [x-k,y,nose],[x,y,nose-k],[x,y,rear+k],[x-k,y,rear]];
    }
    function band(lower,upper,col) {
      for (let i=0;i<8;i++) {
        const j=(i+1)%8;
        const shade=typeof col==='number'?col:col[i];
        face([lower[i],lower[j],upper[j],upper[i]],shade,false,
          shade===sideGlass ? .05 : shade===frontGlass ? .11 : 0);
      }
    }
    function block(x,y,z,dx,dy,dz,col) {
      const l=x-dx/2,h=x+dx/2,b=y-dy/2,t=y+dy/2,u=z-dz/2,v=z+dz/2;
      const lower=[[l,b,u],[l,b,v],[h,b,v],[h,b,u]];
      const upper=[[l,t,u],[l,t,v],[h,t,v],[h,t,u]];
      face(upper,col);
      for (let i=0;i<4;i++) {
        const j=(i+1)%4;
        face([lower[i],lower[j],upper[j],upper[i]],col);
      }
    }
    const floor=ring(r*.69,w-.08,-l+.07,l-.08);
    const lower=ring(r*1.05,w,-l,l);
    const flank=ring(sill-.08,w,-l,l);
    const shoulder=ring(sill,w-.046,-l+.055,l-.10);
    band(floor,lower,trim); band(lower,flank,body); band(flank,shoulder,body);
    face(floor.reverse(),rubber);
    face(shoulder,body,true);
    const cabin=ring(sill,w-.065,l*back,l*front,.085);
    const gasket=ring(belt,w-.079,l*back+.04,l*front-.085,.08);
    const glassTop=ring(height-.115,w-.207,l*topBack,l*topFront,.08);
    const roof=ring(height-.035,w-.249,l*topBack+.055,l*topFront-.055,.095);
    band(cabin,gasket,body);
    band(gasket,glassTop,[body,sideGlass,body,frontGlass,body,sideGlass,body,0x344b5e]);
    band(glassTop,roof,body); face(roof,body,true);
    if (type==='p') {
      // Open box, dark recessed bed, metal tailgate lip.
      const bed=(1+back)*l-.28;
      block(0,sill+.018,-l+.17+bed/2,width-.34,.035,bed,trim);
      block(0,sill+.052,-l+.125,width-.29,.06,.07,alloy);
    }
    for (const sign of [-1,1]) {
      // B-pillar follows the window taper. A narrow inset and catches keep
      // the two doors legible without extra objects or outlined edges.
      const pillar = (topBack+topFront)*l/2;
      const lo=sign*(w-.073), hi=sign*(w-.201);
      const pane=[[lo,belt,pillar-.048],[lo,belt,pillar+.048],
                  [hi,height-.114,pillar+.048],[hi,height-.114,pillar-.048]];
      face(sign<0 ? pane : pane.reverse(),rubber);
      function sideStrip(z,y,len,h,col) {
        const x=sign*(w+.005);
        const plate=[[x,y,z],[x,y,z+len],[x,y+h,z+len],[x,y+h,z]];
        face(sign<0 ? plate : plate.reverse(),col);
      }
      sideStrip(-axle+r,r*1.17,2*(axle-r),.047,trim);
      sideStrip(pillar+.12,sill-.213,.183,.037,alloy);
      if (type!=='p') sideStrip(pillar-.72,sill-.213,.183,.037,alloy);
      block(sign*(w+.03),belt-.014,l*front-.19,.19,.108,.15,trim);
      block(sign*(w-.24),sill-.189,l,.36,.126,.038,0xf2efda);
      block(sign*(w-.23),sill-.205,-l,.31,.172,.042,0xb53029);
      if (type==='u') block(sign*(w-.30),height, -.33*l,.05,.084,l*.82,trim);
      for (const z of [-axle,axle]) {
        const x=sign*track;
        const yc=ground(x,z)-base-pitch*z-roll*x+r-.025;
        // Wheels articulated to the four contact heights, alloy hub on the
        // outward side only. No per-wheel objects, texture files or draw calls.
        const disk = (dx,radius)=>Array.from({length:12},(_,i)=>{
          const t=sign*i*Math.PI/6;
          return [sign*dx,yc+Math.cos(t)*radius,z+Math.sin(t)*radius];
        });
        const inner=disk(w-.18,r), outer=disk(w+.035,r);
        for (let i=0;i<12;i++) {
          const j=(i+1)%12;
          face([inner[i],inner[j],outer[j],outer[i]],rubber);
        }
        face(outer,rubber);
        face(disk(w+.043,r*.60),alloy);
        face(disk(w+.049,r*.28),trim);
      }
    }
    block(0,sill-.232,l,.78,.18,.045,rubber);
    block(0,sill-.196,l+.024,.60,.025,.012,alloy);
    block(0,sill-.29,-l-.002,.39,.142,.026,0xdbdcd4);
    // Retain the historical summer arrangement without putting parked cars
    // alongside operating learning conveyors in the illustrative winter view.
    // Collect their indices last so the complete scene still uses one batch.
    if (px<1000 && py>=585 && py<715) conveyorRows.push(...indices.splice(start));
  }
  // The curved concrete edge follows the lodge apron in the aerial. It
  // stays outside the adjoining building, with joints on the sloping grade.
  const world=([x,z])=>[(x-1024)*metres,(z-1024)*metres];
  function addSurface(points,col,snow) {
    const i=pos.length/3;
    if(snow) caps.push([pos.length,points.length,col]);
    color.setHex(col);
    for(const p of points) {
      pos.push(...p); rgb.push(color.r,color.g,color.b);
    }
    for(let j=2;j<points.length;j++) indices.push(i,i+j-1,i+j);
  }
  for(let i=1;i<curb.length;i++) {
    const [ax,az]=world(curb[i-1]), [bx,bz]=world(curb[i]);
    const len=Math.hypot(bx-ax,bz-az), dx=(bx-ax)/len, dz=(bz-az)/len;
    const point=(s,w,y)=>{
      const x=ax+s*dx-w*dz,z=az+s*dz+w*dx;
      return [x,pavement(x,z)+y,z];
    };
    const count=Math.ceil(len/.9);
    for(let j=0;j<count;j++) {
      const a=j*len/count,b=(j+1)*len/count-.012;
      const al=point(a,-.15,.136), ar=point(a,.15,.136);
      const bl=point(b,-.15,.136), br=point(b,.15,.136);
      addSurface([al,ar,br,bl],j%4===0?0xb2ab9e:0xbeb9ab,true);
      addSurface([al,bl,point(b,-.15,-.06),point(a,-.15,-.06)],0x8e8576);
      addSurface([br,ar,point(a,.15,-.06),point(b,.15,-.06)],0x9c9488);
    }
  }
  // Short rocky north verge, not a barrier across the access lane.
  const rock=new THREE.IcosahedronGeometry(1,0);
  const verts=rock.attributes.position;
  for(let i=1;i<verge.length;i++) {
    const [ax,az]=world(verge[i-1]), [bx,bz]=world(verge[i]);
    const count=Math.ceil(Math.hypot(bx-ax,bz-az)/.89);
    for(let k=0;k<count;k++) {
      const f=(k+.5)/count, angle=i*7.37+k*3.82;
      const x=ax+(bx-ax)*f,z=az+(bz-az)*f-.33+Math.cos(angle)*.12;
      const y=pavement(x,z), r=.37+Math.sin(angle)*.07;
      const stone=[0x9b9082,0xc2bbad,0xafa899,0xa29685][(k+i)%4];
      for(let j=0;j<verts.count;j+=3) {
        const face=[];
        for(let m=j;m<j+3;m++) {
          const u=verts.getX(m),v=verts.getZ(m);
          face.push([x+r*(u*Math.cos(angle)-v*Math.sin(angle)),
            y+r*(.73*verts.getY(m)-.08),z+r*(u*Math.sin(angle)+v*Math.cos(angle))]);
        }
        addSurface(face,stone,face.some(p=>p[1]>y+.06));
      }
    }
  }
  rock.dispose();
  const geometry = new THREE.BufferGeometry();
  const winterCount=indices.length;
  indices.push(...conveyorRows);
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  const colors=new THREE.Float32BufferAttribute(rgb,3);
  geometry.setAttribute('color',colors);
  geometry.computeVertexNormals();
  const material=new THREE.MeshStandardMaterial({vertexColors:true, roughness:.56, metalness:.05});
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='Parked vehicles · approximate 2023 locations';
  mesh.castShadow=mesh.receiveShadow=true;
  group.add(mesh);
  const frost=new THREE.Color(0xe1ebf2);
  function updateSeason(season) {
    surfaceSeason(season);
    geometry.setDrawRange(0,season==='winter' ? winterCount : geometry.index.count);
    const amount=season==='winter' ? .64 : season==='spring' ? .08 : 0;
    for (const [start,count,col] of caps) {
      color.setHex(col).lerp(frost,amount);
      for(let i=0;i<count;i++) color.toArray(colors.array,start+3*i);
    }
    colors.needsUpdate=true;
  }
  return {group,updateSeason};
}
