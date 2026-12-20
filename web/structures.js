import * as THREE from 'three';

// Site grid: metres east, up and south from the plot centre. Each county
// feature can have several measured roof terraces and multiple courtyard rings.
// Batched faces retain picking provenance without one draw call per structure.
const TYPES = [
  'inn','village','valley','trails','station','main','haus','cedar',
  'chateaux','beaver','valdoro','timber','plaza','maggie','shed','details'
];
const SITE = 'data/site/';
const texture = async fn => {
  const t = await new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(SITE+fn+'?v=6');
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
async function data(fn,kind) {
  const r = await fetch(SITE + fn + '?v=6');
  if (!r.ok) throw new Error('Unable to load '+fn);
  return kind ? new kind(await r.arrayBuffer()) : r.json();
}
export async function loadStructures() {
  const [manifest,roof,cover,wallMap,roofMap] = await Promise.all([
    data('blocks.json'), data('roofs.bin',Uint16Array), data('cover.bin',Uint8Array),
    texture('walls.webp'), texture('roof-rgb.webp')
  ]);
  return { ...manifest, roof, cover, wallMap, roofMap };
}

const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
const color = new THREE.Color();
// Window and siding atlas: independent 160 px cells with four gutter texels.
function atlas(row, column) {
  const x = column * 160 + 4.5, y = row * 160 + 4.5;
  return [x/1920, 1-(y+151)/2560, (x+151)/1920, 1-y/2560];
}
const emptyUV = [0,0,1,1];
class Batch {
  xyz = []; uv = []; colors = []; ids = []; index = [];
  paint(id, tint, a, b, c, d, tex=emptyUV, base=1, head=1) {
    const n = this.xyz.length/3;
    this.xyz.push(...a,...b,...c,...d);
    this.uv.push(tex[0],tex[1],tex[0],tex[3],tex[2],tex[3],tex[2],tex[1]);
    color.set(tint);
    for(const f of [base,head,head,base]) this.colors.push(f*color.r,f*color.g,f*color.b);
    this.index.push(n,n+1,n+2,n,n+2,n+3);
    this.ids.push(id,id);
  }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g,material);
    mesh.userData.ids = new Uint16Array(this.ids);
    return mesh;
  }
}
// Local palettes, not generic floor-height boxes. Vertical surfaces and depth
// are inferred from the referenced exteriors; see geo/structures/REFERENCES.md.
const frameColor = {
  village:0x854735,inn:0x743e2f,valley:0x573629,trails:0x503933,beaver:0x746656,
  station:0x774533,main:0x713d2e,plaza:0x83432e,haus:0x403b37,maggie:0x80523a,
  timber:0x694433,cedar:0x78412e,valdoro:0x74482c,chateaux:0x744131
};
const capColor = {
  inn:0x574638, village:0x4b4141,plaza:0x504046, maggie:0x91958b,
  valley:0x58554f, trails:0xa59f92,beaver:0x5f5652, valdoro:0x375655,
  station:0x665449,cedar:0x383735,main:0x573b31
};
const roofTint = {
  slate:0x5c5a5b, metal:0x989990, silver:0xc3c6bd, teal:0x51777a,
  shingle:0x625f5a, bark:0x815844, taupe:0x8c8172
};
const balconyTint = {
  village:0xb66b56, valley:0x885e41, trails:0x497174, beaver:0x9b8871,
  cedar:0x915a3c,chateaux:0x744535,main:0x774130,station:0x784838
};
const white=0xffffff;

// Long stacks of paired balconies and uninterrupted buff piers seen on
// the three Village towers. One character is one bay, not a room count.
const stacks = ['','w','sw','bbw','bpbb','bbsbb','bbpsbb','bbpswbb',
  'bbpswpbb','bbpbbspbb','bbpsbbpwbb','bbpsbbpwsbb'];

function monitorSeams(batch,idx,pts){
  // Both of The Maggie's raised roofs have the same six break points:
  // corner, high point, corner, then the reverse at the opposite end.
  const ridge=pts.filter(p=>p[1]>19);
  if(ridge.length!==2 || pts.length!==6)return;
  for(let i=0;i<6;i++){
    const a=pts[i],b=pts[(i+1)%6];
    if(a[1]>19||b[1]>19)continue;
    const c=pts[(i+5)%6],d=pts[(i+2)%6];
    const l=Math.hypot(b[0]-a[0],b[2]-a[2]),n=Math.round(l/.66);
    const at=(t,v,y)=>[0,1,2].map(k=>
      ((1-t)*a[k]+t*b[k])*(1-v)+((1-t)*c[k]+t*d[k])*v+(k===1?y:0));
    batch.paint(idx,0x8d948c,at(0,.97,.035),at(0,1,.08),at(1,1,.08),at(1,.97,.035));
    for(let j=0;j<=n;j++){
      const u=j/n;
      batch.paint(idx,0x9aa197,at(u-.032/l,0,.016),at(u-.032/l,1,.016),at(u,1,.058),at(u,0,.058));
      batch.paint(idx,0xd3d5cc,at(u+.032/l,0,.016),at(u+.032/l,1,.016),at(u,1,.058),at(u,0,.058));
    }
  }
}

function envelopes(wall,detail,b,idx,part,groundAt) {
  const style = part.style || b.family;
  const row = TYPES.indexOf(style);
  const skin = row<0 ? 15 : row;
  const cap = capColor[style] || 0x4a4240;
  const trim = frameColor[style] || 0x674535;
  const isCore = ['core','stair','stairCap','clock','clockCap','clerestory','tent'].includes(style);
  const lodge = ['village','inn','valley','trails','beaver','haus'].includes(style);
  const isVillage = style==='village';
  const isInn = style==='inn';
  const isValley = style==='valley';
  const villageCore = style==='core' && b.family==='village';
  const isStore = ['plaza','maggie'].includes(style);
  for(const [loop,vertices] of part.loops.entries()) {
    const pts = vertices.map(a => a.map(v=>v/100));
    if(style==='clerestory'&&!loop)monitorSeams(detail,idx,pts);
    const maxLen = Math.max(...pts.map(([x,,z],j)=>{
      const end = pts[(j+1)%pts.length];
      return Math.hypot(x-end[0],z-end[2]);
    }));
    // The county ring is clockwise in the scene's x/z plane. The outward
    // vector for a wall, including a courtyard, is (dz,0,-dx).
    for(let i=0;i<pts.length;i++) {
      const [x,a,z]=pts[i], [xx,bh,zz]=pts[(i+1)%pts.length];
      const length=Math.hypot(xx-x,zz-z);
      if(length < .02)continue;
      const dx=(xx-x)/length,dz=(zz-z)/length;
      const at=(u,y,s=0)=>[x+dx*u+dz*s,y,z+dz*u-dx*s];
      const facade=(u,v,bot,top,offset,col,row=skin,fade=1,topRight=top)=>{
        if(Math.max(top,topRight)<bot+.012)return;
        wall.paint(idx,white,at(u,bot,offset),at(u,top,offset),at(v,topRight,offset),at(v,bot,offset),
          atlas(row,col),fade,1);
      };
      function stripe(u,v,bot,top,d,color,scale=1) {
        detail.paint(idx,color,at(u,bot,d),at(u,top,d),at(v,top,d),at(v,bot,d),emptyUV,scale,scale);
      }
      function lid(u,v,y,y2,d,tint,start=0) {
        detail.paint(idx,tint,at(u,y,start),at(u,y,d),at(v,y2,d),at(v,y2,start));
      }
      function fin(u,bot,top,d,tint) {
        detail.paint(idx,tint,at(u,bot,0),at(u,top,0),at(u,top,d),at(u,bot,d));
      }
      // Use the true ground at multiple points on each wall. Running below
      // the DEM avoids both suspended downhill corners and visible daylight.
      const localFloor = Math.min(groundAt(x,z),groundAt(xx,zz),groundAt((x+xx)/2,(z+zz)/2));
      const bottom = part.base ?? (Math.min(localFloor,b.floor)-1.6);
      const high = Math.min(a,bh), roof = Math.max(a,bh);
      if(roof<=bottom+.01)continue;
      const isEdge = (Math.abs(x)>349.98&&Math.abs(xx)>349.98) ||
                     (Math.abs(z)>349.98&&Math.abs(zz)>349.98);
      if(isEdge){
        detail.paint(idx,0x595952,at(0,bottom),at(0,a),at(length,bh),at(length,bottom));
        continue;
      }
      const low = part.base ?? Math.min(b.floor,high-1.8);
      const cells = Math.max(1,Math.round(length/(isStore?4.25:style==='trails'?5.1:isValley?4.19:lodge?3.73:3.97)));
      const span = length / cells;
      const levels = part.floors || clamp(Math.round((high-low)/3.24),1,10);
      const baseLevel = Math.max(bottom, high - levels*clamp((high-low)/levels,2.4,4.6));
      const step = (high-baseLevel)/levels;
      const mainWall = loop===0 && length>2.35;
      const noWindows = !mainWall || step<1.9 || style==='shed'&&length<4;
      const salt = ((b.id*13+i*19)%11);
      const pattern=stacks[cells]||'';
      const tower=isValley&&part.floors===5;
      const arch=tower&&length>12.8&&length<14;
      const balcony=j=>{
        if(j<0||j>=cells||levels===1)return false;
        if(isVillage)return pattern[j]==='b';
        if(tower)return cells>=3&&(arch||j!==0&&j!==cells-1);
        if(isValley)return cells>3&&j>0&&j<cells-1;
        if(style==='trails')return cells>2;
        if(style==='beaver')return cells>3&&(j+salt)%3!==1;
        return !isInn&&!isStore&&length>6.4&&(j+salt)%4===1&&b.area>170;
      };
      for (let j=0;j<cells;j++) {
        const u=j*span, v=u+span, near = a+(bh-a)*j/cells, far=a+(bh-a)*(j+1)/cells;
        const seed=(j+salt);
        const accent = isInn ? (j%3===0||dz<-.85&&j%3===2) :
          isVillage ? pattern[j]==='s' : isValley ? false : seed%4===2;
        // Base piers/paving level; on a slope the exposed plinth grows at
        // the downhill edge, instead of bending the floor slab to fit the DEM.
        if(bottom<baseLevel-.01) facade(u,v,bottom,baseLevel,0,8,skin,.52);
        if(style==='clock'||style==='stair')continue;
        if(isCore || noWindows){
          // Blank gables are stucco or siding, not stretched window tiles.
          if(style==='clerestory'){
            const eave=18.55;
            facade(u,v,baseLevel,eave,0,10,15,.88);
            facade(u,v,eave,near,0,6,13,.9,far);
            stripe(u,v,eave-.13,eave-.05,.06,0x69776c);
          }else if(villageCore){
            const tall=high-baseLevel>4.35;
            facade(u,v,baseLevel,near,0,tall?6:11,tall?1:15,.82,far);
          }else if(isCore){
            const [r,c]=b.family==='valley'?[2,6]:b.family==='inn'?[15,11]:
              b.family==='maggie'?[13,6]:style==='stairCap'||style==='clockCap'?[15,7]:
              style==='tent'?[15,6]:[15,5];
            facade(u,v,baseLevel,near,0,c,r,.90,far);
          }else facade(u,v,baseLevel,near,0,accent?7:6,skin,.87,far);
          continue;
        }
        const porch=balcony(j);
        if(isVillage&&pattern[j]==='p'||tower&&!porch&&cells>1){
          facade(u,v,baseLevel,high,.09,6,skin,.9);
          fin(u,baseLevel,high,.09,0xb69b75);fin(v,baseLevel,high,.09,0xb69b75);
          stripe(u,u+.18,baseLevel,high,.11,isVillage?0xad634b:0xb69779);
          stripe(v-.18,v,baseLevel,high,.11,isVillage?0xad634b:0xb69779);
          if(tower&&cells===2&&j===1){
            for(let k=0;k<levels;k++){
              const y=baseLevel+step*k;
              facade(u+.04,v-.04,y,y+step,.11,0,skin,.94);
            }
          }
          continue;
        }
        const bayDepth = isInn && accent ? .48 : 0;
        for(let k=0;k<levels;k++){
          const y=baseLevel+step*k, h=y+step;
          const ground = k===0 && part.base==null;
          const stone = ground&&!isStore&&levels>=3 && b.area>500 && style!=='trails';
          const active = porch&&!(ground&&style!=='trails');
          const col = active ? ((seed*19+k*23+k*j)%7<2?5:4) : stone||style==='plaza'
            ? (j===Math.floor(cells/2) ? 10 : 9) :
            (accent?2:0)+((seed*7+Math.floor(k/3))%2);
          const d = bayDepth;
          facade(u,v,y,h,d,col,skin,k===0?.82:.97);
          if(d>0){
            fin(u,y,h,d,0x844a38); fin(v,y,h,d,0x844a38);
            stripe(u,v,y,y+.105,d+.01,0x784033);
            stripe(u,u+.099,y,h,d+.014,0x864636);
            stripe(v-.099,v,y,h,d+.014,0x864636);
            if(k===levels-1)lid(u,v,h,h,d,cap);
          }
          if(active){
            const tint=balconyTint[style]||trim;
            const dep=isValley?1.08:isVillage?1.47:1.16;
            const capHeight=isVillage?.49:isValley?.135:.24;
            const outsideL=!balcony(j-1),outsideR=!balcony(j+1);
            const L=outsideL?u+.035:u, R=outsideR?v-.035:v;
            lid(L,R,y+.015,y+.015,dep,0xa58c72);
            stripe(L,R,y-.14,y+capHeight,dep,tint);
            stripe(L,R,y+capHeight-.065,y+capHeight,dep+.022,0x5a4137);
            if(outsideL)fin(L,y-.14,y+capHeight,dep,tint);
            if(outsideR)fin(R,y-.14,y+capHeight,dep,tint);
            const rail=style==='trails'?0x394443:0x2e2d2c;
            stripe(L,R,y+1.005,y+1.103,dep,rail);
            if(outsideL)fin(L,y+1.005,y+1.103,dep,rail);
            if(outsideR)fin(R,y+1.005,y+1.103,dep,rail);
            if(style==='trails'){
              stripe(L,R,y+capHeight,y+1.005,dep,0x507575);
              stripe(L,R,y+.38,y+.43,dep+.015,rail);
            }
            const posts = style==='trails'?4:(lodge?12:5);
            for(let s=0;s<=posts;s++){
              const a=L+(R-L-.043)*s/posts;
              stripe(a,a+(s===0||s===posts?.074:.05),y+capHeight,y+1.015,dep+.008,rail);
            }
            // Uprights at the outside corners carry the balcony above.
            const post=isValley?0xcdb089:isVillage?0xbb7259:trim;
            const width=isValley?.34:isVillage?.28:.13;
            if(outsideL){
              stripe(u,u+width,y,h,dep+.035,post);
              fin(u,y,h,dep+.035,post);
              fin(u+width,y,h,dep+.035,post);
            }
            if(outsideR){
              stripe(v-width,v,y,h,dep+.035,post);
              fin(v,y,h,dep+.035,post);
              fin(v-width,y,h,dep+.035,post);
            }
            if(k===levels-1)lid(L,R,h-.09,h-.09,dep,cap);
          }else if(stone||style==='plaza'||style==='maggie'){
            stripe(u,u+.18,y,h,.15,trim);
            fin(u,y,h,.15,trim);
            if(j===cells-1)stripe(v-.18,v,y,h,.15,trim);
            if((style==='plaza'||style==='main')&&length>4){
              const tint=style==='main'?0xa34533:0x504549;
              const ay=h+.17, reach=style==='main'?.87:1.42;
              detail.paint(idx,tint,at(u,ay),at(u,ay-.67,reach),at(v,ay-.67,reach),at(v,ay));
              stripe(u,v,ay-.86,ay-.67,reach,trim);
              lid(u,v,ay-.86,ay-.86,reach,0x634338);
              for(let t=u;t<v-.055;t+=.65){
                detail.paint(idx,0x80716b,at(t,ay+.03),at(t,ay-.645,reach),
                  at(t+.036,ay-.645,reach),at(t+.036,ay+.03));
              }
            }
          }
          if(style==='beaver' || style==='valley' || style==='trails' || (isVillage&&accent)){
            const face=style==='trails'?0xcdb799:style==='valley'?0xc3a180:style==='beaver'?0xbaa58b:0x9d5340;
            stripe(u,u+.15,y,h,.18,face);
            fin(u,y,h,.18,face);
          }
        }
        // Gable infill has the same cladding but no stretched windows.
        if(Math.max(near,far)>high+.005)facade(u,v,high,near,0,accent?7:6,skin,.93,far);
      }
      if(style==='clock'){
        const w=Math.min(length,5.32), mid=length/2;
        const foot=baseLevel+4.7,t=high-5.36;
        facade(0,length,baseLevel,foot,0,2,15,.76);
        for(let j=0;j<5;j++){
          const y=foot+(t-foot)*j/5;
          facade(0,length,y,y+(t-foot)/5,0,1,15,.92);
        }
        stripe(0,length,t,high,.001,0xac5b45);
        facade(mid-w/2,mid+w/2,t,high,.027,0,15);
        for(const y of [foot,t,t+.32,high-.17]){
          stripe(-.09,length+.09,y-.12,y+.019,.14,0x613f32);
          lid(-.09,length+.09,y+.019,y+.019,.14,0xac7b5d);
        }
        for(const u of [0,length-.22]){
          stripe(u,u+.22,foot,high,.11,0x914837);
          fin(u,foot,high,.11,0x693d31);
        }
      }
      if(style==='stair'){
        const steps=Math.max(1,Math.round((high-baseLevel)/3));
        for(let j=0;j<steps;j++){
          const y=baseLevel+(high-baseLevel)*j/steps;
          facade(0,length,y,y+(high-baseLevel)/steps,0,j===steps-1?11:1,15,.88);
        }
        for(const u of [0,length-.18])stripe(u,u+.18,baseLevel,high,.05,0x723e30);
      }
      if(arch){
        // Warm buff arch and inset tympanum over the two pond towers.
        const d=.58, half=length*.336,mid=length*.5;
        const arc=(a,r,s)=>at(mid+Math.cos(a)*r*half,high+2.94*r*Math.sin(a),s);
        for(let n=0;n<20;n++){
          const a=Math.PI*n/20,b=Math.PI*(n+1)/20;
          detail.paint(idx,0x875c3e,at(mid,high,.41),arc(a,.93,.41),arc(b,.93,.41),at(mid,high,.41));
          detail.paint(idx,0x91694b,arc(a,.93,.41),arc(a,.93,d),arc(b,.93,d),arc(b,.93,.41));
          detail.paint(idx,0xd6b68e,arc(a,.93,d),arc(a,1.1,d),arc(b,1.1,d),arc(b,.93,d));
        }
      }
      if(style==='core' && length>3.1 && high-baseLevel>2 && !['inn','valley'].includes(b.family)){
        facade(length/2-.83,length/2+.83,high-1.94,high-.55,.03,3,15);
      }
      // Projecting eaves, warm fascia and parapet caps are physical strips.
      const flat=part.trim==='parapet', eave=part.trim==='eave';
      const fleck=style==='inn'?.54:eave?.32:flat?.17:.13;
      const above=flat?(isInn?.11:.29):.03;
      const below=style==='maggie'?.63:isStore?.41:flat?.15:.19;
      const rim=style==='maggie'?0xb6bab2:style==='inn'?0x764435:cap;
      detail.paint(idx,rim,at(0,a-below,fleck),at(0,a+above,fleck),at(length,bh+above,fleck),at(length,bh-below,fleck));
      lid(0,length,a+above,bh+above,fleck,cap,flat?-.16:0);
      if(flat)detail.paint(idx,cap,at(length,bh,-.16),at(length,bh+above,-.16),at(0,a+above,-.16),at(0,a,-.16));
      if(lodge && maxLen>8 && length>2){
        detail.paint(idx,trim,at(0,a-.15,.03),at(0,a,.03),at(length,bh,.03),at(length,bh-.15,.03));
      }
    }
  }
}

export function buildStructures(input,groundAt) {
  const {buildings,roof,wallMap,roofMap,cover}=input;
  const group = new THREE.Group();
  group.name = 'Peak 9 • Built environment';
  const shell = new Batch(), details = new Batch();
  const pos = new Float32Array(roof.length), uv = new Float32Array(roof.length/3*2);
  const rgb = new Float32Array(roof.length), ids=new Uint16Array(roof.length/9);
  let cursor=0;
  const irregular=[];
  buildings.forEach((b,idx)=>{
    for (const part of b.parts) {
      envelopes(shell,details,b,idx,part,groundAt);
      const end=cursor+part.n;
      if(part.smooth)irregular.push([cursor,end]);
      const tint=roofTint[part.material]||white;
      color.set(tint);
      for (;cursor<end;cursor++) {
        // The light membrane on the deck and the darker sloped shingles
        // have different materials, even in the same local roof group.
        if(part.slope&&cursor%3===0){
          const j=cursor*3+1;
          color.set(roof[j]!==roof[j+3]||roof[j]!==roof[j+6]?roofTint[part.slope]:tint);
        }
        const x=roof[cursor*3]/90, z=roof[cursor*3+2]/90;
        pos[cursor*3]=x-350; pos[cursor*3+1]=roof[cursor*3+1]/400; pos[cursor*3+2]=z-350;
        uv[cursor*2]=x/700; uv[cursor*2+1]=1-z/700;
        color.toArray(rgb,cursor*3);
        ids[Math.floor(cursor/3)]=idx;
      }
    }
  });
  if (cursor!==pos.length/3)throw new Error('Roof data and feature extents disagree.');
  // A metre-scale height buffer makes landmark occlusion cheap during
  // orbit. Draw nothing above an inn hidden behind a nearer roof. This
  // buffer is never used for the reported measurements or 3D geometry.
  const skyline=new Float32Array(700*700);
  for(let k=0;k<pos.length;k+=9){
    const a=pos[k]+350,b=pos[k+2]+350,c=pos[k+3]+350,d=pos[k+5]+350,
      e=pos[k+6]+350,f=pos[k+8]+350;
    const det=(d-f)*(a-e)+(e-c)*(b-f);
    if(Math.abs(det)<1e-7)continue;
    const x1=Math.min(699,Math.floor(Math.max(a,c,e)));
    const y1=Math.min(699,Math.floor(Math.max(b,d,f)));
    for(let y=Math.floor(Math.min(b,d,f));y<=y1;y++){
      for(let x=Math.floor(Math.min(a,c,e));x<=x1;x++){
        const u=((d-f)*(x+.5-e)+(e-c)*(y+.5-f))/det;
        const v=((f-b)*(x+.5-e)+(a-e)*(y+.5-f))/det;
        if(u<0 || v<0 || u+v>1)continue;
        const h=u*pos[k+1]+v*pos[k+4]+(1-u-v)*pos[k+7];
        skyline[y*700+x]=Math.max(skyline[y*700+x],h);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  g.computeVertexNormals();
  // Adjacent triangles in an interpolated return field share the same
  // surface. Average their lighting only within that part, never across a
  // parapet, measured ridge or a gap between two differently pitched roofs.
  const n=g.attributes.normal;
  const key=i=>roof[i*3]+65536*roof[i*3+2];
  const face=new THREE.Vector3();
  for(const [start,end] of irregular){
    const at=new Map();
    for(let i=start;i<end;i++){
      const k=key(i);
      if(!at.has(k))at.set(k,new THREE.Vector3(0,.18,0));
      at.get(k).add(face.fromBufferAttribute(n,i));
    }
    for(const normal of at.values())normal.normalize();
    for(let i=start;i<end;i++){
      face.fromBufferAttribute(n,i).lerp(at.get(key(i)),.72).normalize();
      n.setXYZ(i,face.x,face.y,face.z);
    }
  }
  // The height-corrected orthophoto is sRGB. Only roof faces change with
  // the seasonal cover model; NDVI, point classes and ground maps do not
  // recolour the walls or machinery. No second colour-space conversion.
  const snow={value:0};
  const topMaterial = new THREE.MeshLambertMaterial({map:roofMap,vertexColors:true,side:THREE.DoubleSide});
  topMaterial.onBeforeCompile = shader => {
    shader.uniforms.coverModel=snow;
    shader.fragmentShader = 'uniform float coverModel;\n'+shader.fragmentShader
      .replace('#include <color_fragment>','')
      .replace('#include <map_fragment>',`
      #include <map_fragment>
      vec3 ortho = diffuseColor.rgb;
      if(vColor.r<0.998) {
        float value = dot(ortho,vec3(.25,.60,.15));
        ortho = vColor.rgb * (.84 + min(.48, value * 1.2));
      }
      float luminance = dot(ortho,vec3(.24,.64,.12));
      vec3 snowAlbedo=vec3(.785,.825,.87)*(.79+.21*smoothstep(.02,.65,luminance));
      diffuseColor.rgb=mix(ortho,snowAlbedo,coverModel);
    `);
  };
  const roofs=new THREE.Mesh(g,topMaterial);
  roofs.userData.ids=ids;
  const flags={vertexColors:true,side:THREE.DoubleSide};
  const walls=shell.mesh(new THREE.MeshLambertMaterial({...flags,map:wallMap}));
  const trim=details.mesh(new THREE.MeshLambertMaterial(flags));
  roofs.name='Roof surfaces'; walls.name='Window bays and façades'; trim.name='Railings, eaves and decks';
  for(const m of [roofs,walls,trim]){
    m.castShadow = m!==trim;
    m.receiveShadow = true;
    group.add(m);
  }
  return {
    group, buildings,
    lookup(hit){return buildings[hit.object.userData.ids[hit.faceIndex]];},
    occluded([x,y,z],eye,scale){
      const dx=eye.x-x,dz=eye.z-z,dy=eye.y/scale-y;
      const n=Math.ceil(Math.hypot(dx,dz));
      for(let i=2;i<n;i++){
        const t=i/n, h=y+t*dy;
        if(h>85 && dy>=0)break;
        const u=Math.floor(x+t*dx+350),v=Math.floor(z+t*dz+350);
        if(u<0||v<0||u>=700||v>=700)break;
        if(skyline[v*700+u]>h+.55)return true;
      }
      return false;
    },
    updateSeason(s){snow.value=s==='winter'?.875:0;},
    covers(x,z) {
      const j=Math.floor((x+350)*2),i=Math.floor((z+350)*2);
      if(j<0||j>=1400||i<0||i>=1400)return false;
      const bit=i*1400+j;
      return !!(cover[bit>>3]&(1<<(bit&7)));
    }
  };
}
