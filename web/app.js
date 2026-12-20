import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {clipToPlot, color, escape as esc, icon, reduced, level, gradeIcon, grades, seats, lengthText} from './common.js';
import {loadStructures,buildStructures} from './structures.js?v=6';
import {buildLifts} from './lifts.js?v=7';
import {buildParking} from './parking.js?v=6';
import {buildPond} from './pond.js?v=6';
import {buildPlaza} from './plaza.js?v=6';
import {loadHorizon,buildHorizon} from './horizon.js?v=range2';
import {loadAlpine,buildAlpine} from './alpine.js?v=7';
import {buildMountain,behindTerrain} from './mountain.js?v=7';
import {buildNetwork} from './network.js?v=7';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const D = 'data/';
const SEASONS = ['winter', 'spring', 'summer', 'fall'];
const SEASON_LABEL = { winter: 'Winter', spring: 'Spring', summer: 'Summer', fall: 'Fall' };
const CLASS = [
  { n: 'Ground', c: '#e07b3c' }, { n: 'Low vegetation 0.3–2 m', c: '#2f6fe0' }, { n: 'Medium vegetation 2–5 m', c: '#5aa6f2' },
  { n: 'High vegetation >5 m', c: '#cfe6ff' }, { n: 'Building · LiDAR + outlines', c: '#d9534a' }, { n: 'Noise', c: '#8a8a8a' }];

const state = {surface:'fused_winter', exag:1, minH:3, ptMode:0, season:'winter', mode:'loading',
  view:'peak9', selection:[], manual:false};
let META, TREES, IMG, terrainH, navigate, localRoutes=[], dirty=true;
let structures, lifts, parking, pond, plaza, horizon, alpine, mountain, network, candidates;
const invalidate=()=>{dirty=true;};
const progress = (p, t) => { $('#loadBar').style.width = (p * 100) + '%'; if (t) $('#loadTxt').textContent = t; };

async function bin(url, Type) {
  const r = await fetch(url);
  if(!r.ok)throw new Error('Could not load '+url);
  return new Type(await r.arrayBuffer());
}
const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });

// ---------------- source registry
const SRC = {};
function buildRegistry() {
  for (const s of SEASONS) {
    const f = IMG.fused[s];
    SRC['fused_' + s] = { label: `${SEASON_LABEL[s]} fusion`, short: SEASON_LABEL[s], url: `${D}tex/fused_${s}.jpg`, group: 'fused', season: s,
      meta: `${f.n_scenes} Sentinel-2 passes + NAIP 2023` };
    SRC['s2_' + s] = { label: `Sentinel-2 ${SEASON_LABEL[s]} median`, url: `${D}tex/s2_${s}_median.jpg`, group: 'median', season: s, pixel: true,
      meta: `10 m · median of ${f.n_scenes} clear passes, 2023–2026` };
  }
  for (const h of IMG.hires) {
    SRC[h.key] = { label: h.key.startsWith('vantor') ? 'Vantor 2025' : 'NAIP ' + h.date.slice(0, 4), url: `${D}tex/${h.key}.jpg`, group: 'hires', h,
      season: h.season, meta: `${h.date} · ${h.gsd} m · ${h.provider.split(' via')[0]}` };
  }
  SRC.chm = { label: 'Canopy height', url: `${D}tex/chm.jpg`, group: 'analysis', meta: 'LiDAR canopy height model, 0.5 m' };
  SRC.ndvi_2023 = { label: 'NDVI 2023', url: `${D}tex/ndvi_2023.jpg`, group: 'analysis', meta: 'NAIP 2023 near-infrared vegetation index' };
}
const texCache = {};
async function getTex(key,corrected=false) {
  const cacheKey=corrected ? 'ground_'+key : key;
  if (texCache[cacheKey]) return texCache[cacheKey];
  const s = SRC[key];
  let tex;
  if (s.canvas) tex = new THREE.CanvasTexture(s.canvas);
  else tex = new THREE.Texture(await loadImage(corrected ? D+'site/ground-'+s.season+'.webp?v=6' : s.url));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (s.pixel) { tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; }
  tex.needsUpdate = true;
  texCache[cacheKey] = tex; return tex;
}
// scene thumbnails from atlas
const atlasImg = {};
function sceneCanvas(sc, scale = 1) {
  const a = IMG.atlas[sc.src], img = atlasImg[sc.src], px = a.px;
  const c = document.createElement('canvas'); c.width = c.height = px * scale;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  g.drawImage(img, sc.atlas[0] * px, sc.atlas[1] * px, px, px, 0, 0, px * scale, px * scale);
  return c;
}

// ---------------- three setup
const host = $('#scene');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
// All source imagery and the original façade atlas are already in sRGB.
// Filmic tone mapping on these display-referred textures shifted the colors.
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.autoUpdate=false;
const shadowChanged=()=>{renderer.shadowMap.needsUpdate=true;invalidate();};
renderer.domElement.setAttribute('aria-label','Breckenridge Peaks 6 to 10 in 3D. Drag to orbit, right-drag to pan, scroll to zoom, or select a run, lift, building or tree.');
host.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, .48, 50000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = !reduced.matches; controls.dampingFactor=.115;
controls.maxPolarAngle = Math.PI * .488; controls.minDistance = 9; controls.maxDistance = 14500;
controls.screenSpacePanning=false;
controls.addEventListener('change',invalidate);
controls.addEventListener('start',()=>{camAnim=null;state.manual=true;});
const hemi = new THREE.HemisphereLight(0xf5f8ff, 0xd6c0a9, 2.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff7ea, 1.6); sun.castShadow = true;
const shadowSize= Math.min(renderer.capabilities.maxTextureSize, matchMedia('(pointer:coarse)').matches ? 2048 : 4096);
sun.shadow.mapSize.set(shadowSize,shadowSize);
Object.assign(sun.shadow.camera, { left: -495, right: 495, top: 495, bottom: -495, near: 100, far: 1600 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -.000085; sun.shadow.normalBias = .18;
scene.add(sun, sun.target);
const world = new THREE.Group(); scene.add(world);

function resize() {
  const r = host.getBoundingClientRect();
  if(!r.width || !r.height)return;
  const changed=Math.abs(r.width/r.height-camera.aspect)>.001;
  renderer.setSize(r.width, r.height); camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
  // Narrow portrait screens need more room to frame the same geography.
  controls.maxDistance=Math.min(34500,Math.max(14500,12500/camera.aspect));
  if(changed&&state.started&&state.mode==='scene'&&!state.manual&&state.view)resetCamera(true);
  localAttribution();
  invalidate();
}
new ResizeObserver(resize).observe(host);

// Illustrative daylight angles, not solar readings for one acquisition.
const SUN = { winter: [160, 27], spring: [140, 52], summer: [141, 51], fall: [150, 42] };
function setSun(season) {
  const [az, el] = SUN[season] || SUN.summer; const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  sun.position.set(Math.sin(a) * Math.cos(e) * 900, Math.sin(e) * 900, -Math.cos(a) * Math.cos(e) * 900);
  sun.intensity = season === 'winter' ? 2.05 : 1.86;
  hemi.intensity = season === 'winter' ? 2.28 : 2.02;
  shadowChanged();
}

// ---------------- terrain
let terrain, terrainMat;
function buildTerrain() {
  const N = META.terrain_n, S = META.size;
  const g = new THREE.PlaneGeometry(S, S, N - 1, N - 1); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainH[i]);
  g.computeVertexNormals();
  terrainMat = new THREE.MeshLambertMaterial();
  terrain = new THREE.Mesh(g, terrainMat); terrain.receiveShadow = true; world.add(terrain);
  // The surrounding 3DEP mesh now shares all four boundary rows.
}
function groundAt(x, z) { // x,z in scene coords
  const N = META.terrain_n, S = META.size; const fx = (x + S / 2) / S * (N - 1), fz = (z + S / 2) / S * (N - 1);
  const c = Math.max(0, Math.min(N - 2, Math.floor(fx))), r = Math.max(0, Math.min(N - 2, Math.floor(fz))); const u = fx - c, v = fz - r;
  const h = (rr, cc) => terrainH[rr * N + cc];
  return (h(r, c) * (1 - u) + h(r, c + 1) * u) * (1 - v) + (h(r + 1, c) * (1 - u) + h(r + 1, c + 1) * u) * v;
}

// Only the orthographic swipe comparison has the 700 m raster footprint.
// The perspective overlay uses complete, unclipped features in network.js.
function paintSki(g,w,h,project,dpr) {
  g.save();g.scale(dpr,dpr);g.lineJoin='round';g.lineCap='round';
  const labels=[];
  for(const {feature,lines} of localRoutes) {
    const lift=feature.kind==='lift',p=new Path2D();
    const small=feature.type==='conveyor';
    let candidate=null,extent=0;
    for(const line of lines) {
      const points=line.map(project);
      let prev=null,len=0;
      for(const pt of points){
        if(pt){
          if(prev){p.lineTo(...pt);len+=Math.hypot(pt[0]-prev[0],pt[1]-prev[1]);}
          else p.moveTo(...pt);
        }
        prev=pt;
      }
      if(len>extent){candidate=points;extent=len;}
    }
    const weight=small?2:lift?3.5:3.25;
    g.lineWidth=weight+2.5;g.strokeStyle='rgba(255,255,255,.92)';g.stroke(p);
    g.lineWidth=weight;g.strokeStyle=color(feature);g.stroke(p);
    if(lift&&candidate?.[0]){
      g.beginPath();g.arc(...candidate[0],small?3:4.4,0,2*Math.PI);
      g.fillStyle=color(feature);g.fill();g.lineWidth=1.35;g.strokeStyle='white';g.stroke();
    }
    if(candidate && extent>(small?100:78))labels.push({feature,candidate,extent});
  }
  const avoid=[];
  labels.sort((a,b)=>b.extent-a.extent).forEach(({feature,candidate})=>{
    const text=feature.name.replace(' SuperChair','');
    g.font='600 12px Switzer,system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';
    const width=g.measureText(text).width+19;
    for(const t of [.52,.3,.73,.12,.9]){
      const pt=candidate[Math.round((candidate.length-1)*t)];if(!pt)continue;
      const x=pt[0],y=pt[1]-13;
      if(x-width/2<4 || x+width/2>w-4 || y<57||y>h-44 || avoid.some(([a,b,c])=>Math.abs(a-x)<(c+width)/2+5&&Math.abs(b-y)<29))continue;
      g.fillStyle='#112722ec';g.beginPath();g.roundRect(x-width/2,y-11,width,22,5);g.fill();
      g.fillStyle='#fff';g.fillText(text,x,y+.5);
      avoid.push([x,y,width]);break;
    }
  });
  g.restore();
}
function localAttribution(){
  const ski=state.mode==='scene'||$('#cmpSki').checked;
  const width=$('#stage').clientWidth;
  if(width<540){
    $('#localAttribution').textContent=ski
      ?'OpenSkiData · © OpenStreetMap (ODbL) · Credits'
      :'Data & sources · USGS · NAIP · Summit County';
    return;
  }
  if(ski&&width<1040){
    $('#localAttribution').textContent='USGS 3DEP · NAIP · OpenSkiData · © OpenStreetMap (ODbL) · Credits';
    return;
  }
  if(!ski&&(state.mode==='scene'||width<1170)){
    $('#localAttribution').textContent='Data & sources · USGS 3DEP · Summit County · USDA NAIP · Satellite imagery';
    return;
  }
  $('#localAttribution').textContent=ski
    ?'USGS 3DEP · NAIP · Summit County · Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who’s On First, © Mapterhorn'
    :'LiDAR: USGS 3DEP CO Central Western 2016 · Imagery: USDA NAIP, Vantor via Esri World Imagery, ESA Copernicus Sentinel-2, USGS/NASA Landsat 8–9 · Microsoft Planetary Computer';
}

// ---------------- points
let points, pointMat;
function buildPoints(q) {
  const n = q.length / 4, S = META.size;
  const pos = new Float32Array(n * 3), cls = new Float32Array(n), hag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = q[i * 4] / 90 - S / 2; pos[i * 3 + 2] = -(q[i * 4 + 1] / 90 - S / 2); pos[i * 3 + 1] = q[i * 4 + 2] / 400;
    cls[i] = q[i * 4 + 3] & 255; hag[i] = (q[i * 4 + 3] >> 8) / 4;
    if(hag[i]>=2&&cls[i]>0&&cls[i]<4&&structures.covers(pos[i*3],pos[i*3+2]))cls[i]=4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('cls', new THREE.BufferAttribute(cls, 1)); g.setAttribute('hag', new THREE.BufferAttribute(hag, 1));
  pointMat = new THREE.ShaderMaterial({
    uniforms: { mode: { value: 0 }, tex: { value: null }, size: { value: 2.2 }, S: { value: S }, palette: { value: CLASS.map(c => new THREE.Color(c.c)) }, scale: { value: 1 } },
    vertexShader: `attribute float cls; attribute float hag; uniform float mode, size, S, scale; uniform vec3 palette[6]; uniform sampler2D tex; varying vec3 vC;
      vec3 ramp(float t){ t=clamp(t,0.,1.); return mix(mix(vec3(.18,.25,.55),vec3(.2,.7,.75),smoothstep(0.,.45,t)),vec3(.95,.92,.55),smoothstep(.45,1.,t)); }
      void main(){ int c=int(cls+.5);
        if(mode<.5) vC=palette[c];
        else if(mode<1.5) vC=c==0?vec3(.35,.3,.26):(c==4?vec3(.55,.3,.3):ramp(hag/30.));
        else { vec2 uv=vec2((position.x+S*.5)/S,(position.z+S*.5)/S); uv.y=1.-uv.y; vC=texture2D(tex,uv).rgb; }
        vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=size*scale*(300./-mv.z); }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 d=gl_PointCoord-.5; if(dot(d,d)>.25) discard; gl_FragColor=vec4(vC,1.); 
      #include <colorspace_fragment>
    }`,
  });
  points = new THREE.Points(g, pointMat); points.visible = false; points.frustumCulled = false; world.add(points);
}

// ---------------- voxels
let voxels;
function padColor(v, c) { // blue ramp 0.2 -> 6.8 like plant-area-density legend
  const t = Math.min(1, Math.log(v / 0.2) / Math.log(6.8 / 0.2));
  c.setRGB(0.05 + 0.75 * t * t, 0.18 + 0.7 * t, 0.75 + 0.25 * t, THREE.SRGBColorSpace); return c;
}
function buildVoxels(vb) {
  const n = vb.length / 4, V = META.vox_size, dz = META.vox_dz, S = META.size;
  const g = new THREE.BoxGeometry(V * 0.92, dz * 0.92, V * 0.92);
  const m = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.85 });
  voxels = new THREE.InstancedMesh(g, m, n);
  const M = new THREE.Matrix4(), c = new THREE.Color();
  let written=0;
  for (let i = 0; i < n; i++) {
    const vx = vb[i * 4], vy = vb[i * 4 + 1], k = vb[i * 4 + 2], pad = vb[i * 4 + 3] / 100;
    const x = -S / 2 + (vx + 0.5) * V, z = -S / 2 + (vy + 0.5) * V;
    if(structures.covers(x,z))continue;
    M.makeTranslation(x, groundAt(x, z) + (k + 0.5) * dz, z); voxels.setMatrixAt(written, M); voxels.setColorAt(written++, padColor(pad, c));
  }
  voxels.count=written;
  voxels.visible = false; world.add(voxels);
}

// ---------------- trees
let treeCrowns, treeTrunks, closeBranches, distantBranches;
const spruceSnow={value:0};
function branchTexture(rand){
  // One shared, mipmapped bough. The centre is dense; individual lateral
  // sprays break up the outer silhouette. White values mark exposed needles
  // that can catch snow, not a second layer of simulated tree observations.
  const c=document.createElement('canvas');
  c.width=c.height=320;
  const g=c.getContext('2d');
  g.lineCap='round';
  const line=(x,y,X,Y,w,v)=>{
    const n=Math.floor(Math.min(255,v));
    g.strokeStyle='rgb('+n+','+n+','+n+')';
    g.lineWidth=w;
    g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke();
  };
  // The darker interior keeps the branch opaque at the smaller mip levels.
  g.fillStyle='#868686';
  g.beginPath();g.moveTo(160,-35);
  for(const [x,y] of [[304,174],[260,216],[212,247],[160,296],[108,246],[57,204],[12,164]])g.lineTo(x,y);
  g.fill();
  line(160,0,160,310,7,112);
  for(let i=0;i<53;i++)for(const sign of [-1,1]){
    const y=283-i*5.85+rand()*4;
    const len=Math.min((313-y)*.96,85+.36*y)*(.69+.55*rand());
    const dx=len*sign,dy=len*(.29+.66*rand())+18;
    const tone=118+rand()*81+(i%4===0?24:0);
    const x=160+(rand()-.5)*12;
    line(x,y,x+dx,y+dy,5+rand()*4,tone*.82);
    for(let n=0;n<23;n++){
      const t=n/24,u=x+t*dx,v=y+t*dy;
      const size=(.43+.7*rand())*(1.12-t*.64)*Math.min(len*.55,36);
      const du=sign*size*(.68+.69*rand()),dv=size*(n%2?-rand()*.38:1.35*rand()+.45);
      line(u,v,u+du,v+dv,2.2+rand()*4,tone*(.66+.42*rand()));
      for(let j=1;j<=4;j++){
        const k=j*.25;
        line(u+du*k,v+dv*k,u+du*k+sign*(3+10*rand()),v+dv*k-5+16*rand(),1+rand()*2,tone*(.86+.49*rand()));
      }
    }
  }
  const t=new THREE.CanvasTexture(c);
  t.anisotropy=4;
  return t;
}
function coniferGeometry(distant=false) {
  const xyz=[], rgb=[], idx=[], uv=[];
  let seed=271;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const radii=distant?[.65,1]:[.19,.36,.46,.6,.69,.8,.91,1,.98,.88];
  for(const [j,r] of radii.entries()){
    const n=distant?4:j<2?6:j<5?7:9,h=1-j*(distant?.38:.082);
    const tips=Array.from({length:2*n},(_,i)=>{
      const a=Math.PI*(i+.41*rand())/n+j*2.398;
      const outside=!(i%2);
      const radius=r*(outside?.79+.26*rand():.55+.22*rand());
      const y=h-(distant?.55:j<2?.163:.205)-(outside?.068:0)+rand()*.059;
      const v=(outside?2.08:1.14)*(.69+.5*rand())*(1.31-.053*j);
      return {p:[Math.cos(a)*radius,y,Math.sin(a)*radius],v};
    });
    for(let i=0;i<n*2;i+=2){
      const k=xyz.length/3;
      xyz.push(0,h,0);rgb.push(.74,.88,.81);
      for(const {p,v} of [tips.at(i-1),tips[i],tips[i+1]]){
        xyz.push(...p);rgb.push(.99*v,v,.94*v);
      }
      uv.push(.5,.999, .006,.29, .50,.003, .994,.29);
      idx.push(k,k+2,k+1,k,k+3,k+2);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  g.computeVertexNormals();
  return {geometry:g,map:distant?null:branchTexture(rand)};
}
const SEASON_BASE = { winter: [.203,.32,.29], spring:[.28,.395,.24], summer:[.236,.36,.218], fall:[.28,.35,.19] };
function buildTrees() {
  const n = TREES.length;
  const {geometry:crownG,map}=coniferGeometry();
  closeBranches=crownG;
  distantBranches=coniferGeometry(true).geometry;
  const crownM = new THREE.MeshLambertMaterial({map,vertexColors:true,side:THREE.DoubleSide,alphaTest:.38});
  crownM.onBeforeCompile=shader=>{
    shader.uniforms.needleSnow=spruceSnow;
    shader.fragmentShader='uniform float needleSnow;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      float tip=diffuseColor.g;
      #include <color_fragment>
      float white=needleSnow*smoothstep(.63,.95,tip)*(.96-.45*vMapUv.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.76,.83,.89),white);
    `);
  };
  treeCrowns = new THREE.InstancedMesh(crownG, crownM, n); treeCrowns.castShadow = true; treeCrowns.receiveShadow = true;
  const trunkG = new THREE.CylinderGeometry(0.12, 0.2, 1, 5); trunkG.translate(0, 0.5, 0);
  treeTrunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), n);
  world.add(treeCrowns, treeTrunks); layoutTrees(); colorTrees();
}
function updateTownDetail(){
  // Zooming around a different peak shouldn't draw a million subpixel
  // twigs back in town. Keep every measured crown at its real position.
  const p=camera.position;
  const fromTown=Math.hypot(p.x,Math.max(0,p.y/state.exag-60),p.z);
  const distant=fromTown>(treeCrowns.geometry===closeBranches?2050:1850);
  const shape=distant?distantBranches:closeBranches;
  if(treeCrowns.geometry!==shape){
    treeCrowns.geometry=shape;
    renderer.shadowMap.needsUpdate=true;
  }
  treeTrunks.visible=treeCrowns.visible&&!distant;
  return distant;
}
function layoutTrees() {
  const S = META.size, M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  let shown = 0;
  // The inventory is sorted tall to short. A contiguous instance prefix
  // excludes hidden crowns from shadows, raycasts and all GPU draws.
  TREES.forEach((t, i) => {
    if (t.h < state.minH) return;
    shown++;
    const x = t.x - S / 2, z = -(t.y - S / 2), gy = t.gz - META.zmin;
    const crownBase = t.h * (.105+.17*((t.id*.572318)%1)), r = Math.max(.78, Math.min(t.cd / 2, t.h * .41));
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (t.id * 2.399) % 6.283);
    M.compose(p.set(x, gy + crownBase, z), q, sc.set(r, t.h - crownBase, r*(.86+.23*((t.id*.904)%1)))); treeCrowns.setMatrixAt(i, M);
    const foot=Math.min(groundAt(x,z),gy)-.32, stem=Math.max(.48, t.h / 16);
    M.compose(p.set(x, foot, z), q, sc.set(stem, gy-foot+crownBase+t.h*.19, stem)); treeTrunks.setMatrixAt(i, M);
  });
  treeCrowns.count=treeTrunks.count=shown;
  treeCrowns.instanceMatrix.needsUpdate = treeTrunks.instanceMatrix.needsUpdate = true;
  treeCrowns.computeBoundingSphere();treeTrunks.computeBoundingSphere();
  state.treesShown=shown;
  $('#crownCount').textContent=shown.toLocaleString('en-US');
  renderStats();shadowChanged();
}
function colorTrees() {
  spruceSnow.value=state.season==='winter'?.94:0;
  const c = new THREE.Color(), base = SEASON_BASE[state.season] || SEASON_BASE.summer;
  TREES.forEach((t, i) => {
    const s = t.col?.[state.season] || [40, 60, 40];
    const v = .85 + .36 * ((t.id * .6180339) % 1);
    const k = (i) => Math.min(.93, (base[i] * .76 + (s[i] / 255) * .54) * v);
    c.setRGB(k(0), k(1), k(2), THREE.SRGBColorSpace);
    treeCrowns.setColorAt(i, c);
  });
  treeCrowns.instanceColor.needsUpdate = true;
}

// ---------------- surface switching
let surfaceRequest=0;
async function setSurface(key) {
  const request=++surfaceRequest;
  state.surface = key; const s = SRC[key];
  $$('[data-src]').forEach(b => {
    b.classList.toggle('on', b.dataset.src===key);
    b.setAttribute('aria-pressed',b.dataset.src===key);
  });
  const corrected=structures.group.visible && s.group==='fused';
  const tex=await getTex(key,corrected);
  if(request!==surfaceRequest)return;
  if(!terrainMat.map)terrainMat.needsUpdate=true;
  terrainMat.map=tex;
  // The imagery point shader samples the original pass, not the defringed
  // ground beneath the buildings. Avoid loading it until that mode is used.
  pointMat.uniforms.tex.value=tex;
  if(corrected&&points.visible&&state.ptMode===2) {
    const raw=await getTex(key);
    if(request!==surfaceRequest)return;
    pointMat.uniforms.tex.value=raw;
  }
  const season = s.season || 'summer';
  if(season!==state.season||!state.applied) {
    state.season=season; setSun(season); colorTrees();
    for(const layer of [structures,lifts,pond,plaza,parking,horizon,alpine])layer?.updateSeason(season);
  }
  state.applied=key;
  updateContext();
  renderLegend();invalidate();
}
function updateContext(){
  const allowed=SRC[state.surface].group==='fused';
  const on=allowed && $('#lyDetails').checked && terrain.visible;
  lifts.setGroundDetail?.(on);
  $('#lyDetails').disabled=!allowed||!terrain.visible;
  $('#lyDetails').closest('label').title=!allowed?'Select a seasonal fusion to see the plaza, pond and parking.':!terrain.visible?'Turn on the draped terrain to see details.':'';
  if(pond.group.visible!==on){
    pond.group.visible=plaza.group.visible=parking.group.visible=on;
    if(!on)closeCard();
    shadowChanged();
  }
}

// ---------------- camera views
const VIEWS = {
  village: {p:[-53,74,-24], t:[39,24,-153]},
  clock: {p:[51,31,-129], t:[84,26.5,-177]},
  plaza: {p:[43,38,-126], t:[63,12,-155]},
  pond: {p:[-33,64,60], t:[79,13,-53]},
  lot: {p:[-49,38,-89], t:[-14,16,-168]},
  station: {p:[-90,32,-19], t:[-45,17.7,-22]},
  forest: {p:[50,138,365], t:[-135,44,217]},
  overview: {p:[568,747,812], t:[0,15,0]},
};
const SLOPES={quicksilver:'Quicksilver SuperChair',silverthorne:'Silverthorne',gondola:'BreckConnect Gondola'};
let camAnim=null, lastPeak='peak9', selectedRoute=null;
const showInk={detail:false,range:true};
const inkMode=name=>VIEWS[name]&&name!=='overview'?'detail':'range';
function cameraPose(name){
  if(!VIEWS[name])return mountain.pose(camera,name,state.selection,state.exag,host.clientWidth,host.clientHeight);
  const v=VIEWS[name], p=new THREE.Vector3(...v.p), t=new THREE.Vector3(...v.t);
  const narrow=Math.max(1,1/camera.aspect);
  const mult=name==='overview'?Math.min(2.1,narrow):Math.min(1.52,1+.63*(narrow-1));
  if(name==='station'&&narrow>1){
    // Look along the loading tracks in portrait. Pulling straight back from
    // the side view puts the camera inside the conifers beside the lift.
    p.set(-90,34,1);
    t.set(-42,17.7,-24);
  }else p.sub(t).multiplyScalar(mult).add(t);
  p.y*=state.exag;
  t.y*=state.exag;
  return {p,t};
}
function moveCamera(to,immediate=false){
  $('#legend').classList.toggle('left-dock',!!to.legendLeft);
  // Cancel any leftover inertial pan before applying an exact new fit.
  const smooth=controls.enableDamping;
  controls.enableDamping=false;controls.update();controls.enableDamping=smooth;
  state.manual=false;
  const from={p:camera.position.clone(),t:controls.target.clone()};
  const travel=from.p.distanceTo(to.p);
  const start=performance.now(), ms=immediate||reduced.matches?0:Math.min(1320,725+travel*.079);
  const arc=Math.min(1170,travel*.25);
  const step=now=>{
    const k=ms?THREE.MathUtils.clamp((now-start)/ms,0,1):1;
    const e=k*k*(3-2*k);
    camera.position.lerpVectors(from.p,to.p,e);
    camera.position.y+=4*e*(1-e)*arc;
    controls.target.lerpVectors(from.t,to.t,e);
    camera.position.y=Math.max(camera.position.y,mountain.heightAt(camera.position.x,camera.position.z)*state.exag+4);
    if(k>=1)camAnim=null;
    invalidate();
  };
  camAnim=step;
  if(!ms){step(start);controls.update();}
}
function markView(name){
  state.view=name;
  if(name==='all'||name?.startsWith('peak'))lastPeak=name;
  $$('#cams button,#scenePeaks button').forEach(b=>{
    const active=b.dataset.c===name;
    b.classList.toggle('on',active);b.setAttribute('aria-pressed',active);
  });
}
function clearSelection(){
  state.selection=[];selectedRoute=null;
  $('#routeFocus').hidden=true;
  if(state.view==='route'||SLOPES[state.view])markView(null);
  invalidate();
}
function focusRoute({ids,title,route},name='route',immediate=false){
  const features=ids.map(id=>mountain.byId.get(id)?.f).filter(Boolean);
  if(!features.length)return;
  const f=features[0];
  state.selection=features.map(it=>it.id);selectedRoute=route||null;
  $('#lySki').checked=true;
  const titleBar=$('#routeFocus');
  $('strong',titleBar).textContent=title||f.name;
  const measure=!f.lines.length?'Area outline':f.lines.length===1?lengthText(f.length):f.lines.length+' mapped lines';
  const type=f.kind==='lift'?seats(f):grades[level(f)]?.name;
  $('.focus-copy span',titleBar).textContent=features.length===1
    ? ['Peak '+f.peak,type,measure].filter(Boolean).join(' · ')
    : features.length+' mapped features · Full lines and outlines';
  titleBar.hidden=false;
  markView(name);closeCard();renderLegend();localAttribution();
  moveCamera(cameraPose(name),immediate);
}
function selectFeature(f){
  const name=Object.keys(SLOPES).find(key=>SLOPES[key]===f.name);
  focusRoute({ids:[f.id]},name||'route');
}
function flyTo(name,immediate=false){
  if(SLOPES[name])return focusRoute({ids:[mountain.byName.get(SLOPES[name]).f.id]},name,immediate);
  if(!VIEWS[name]&&name!=='all'&&name!=='top'&&!/^peak(?:[6-9]|10)$/.test(name))return;
  clearSelection();
  // The close building presets start with an unobstructed model. Remember
  // explicit layer choices separately for inspections and mountain views.
  $('#lySki').checked=showInk[inkMode(name)];
  markView(name);
  closeCard();renderLegend();moveCamera(cameraPose(name),immediate);
}
function resetCamera(immediate=false){
  if(!state.view)return flyTo(lastPeak,immediate);
  closeCard();moveCamera(cameraPose(state.view),immediate);
}
function zoomBy(factor){
  camAnim=null;state.manual=true;
  const d=camera.position.sub(controls.target);
  d.setLength(THREE.MathUtils.clamp(d.length()*factor,controls.minDistance,controls.maxDistance)).add(controls.target);
  controls.update();invalidate();
}
function expandScene(expanded){
  document.body.classList.toggle('scene-wide',expanded);
  const b=$('#sceneExpand');
  b.innerHTML=icon(expanded?'collapse':'expand');
  b.title=expanded?'Collapse scene':'Expand scene';
  b.setAttribute('aria-label',b.title);
  b.setAttribute('aria-pressed',expanded);
  resize();
}

// Preserve terrain-relative altitude while the user pans from town to a
// summit. Limit only the exploration footprint, never the path geometry.
const oldTarget=new THREE.Vector3();
function keepAboveGround(){
  const p=camera.position,t=controls.target,ex=state.exag;
  if(state.manual&&(t.x!==oldTarget.x||t.z!==oldTarget.z)){
    const x=THREE.MathUtils.clamp(t.x,-6900,1800);
    const z=THREE.MathUtils.clamp(t.z,-4150,4480);
    const dy=ex*(mountain.heightAt(x,z)-mountain.heightAt(oldTarget.x,oldTarget.z));
    p.x+=x-t.x;p.z+=z-t.z;p.y+=dy;
    t.set(x,t.y+dy,z);
  }
  oldTarget.copy(t);
  const floor=mountain.heightAt(p.x,p.z)*ex;
  if(p.y<floor+3.5){p.y=floor+3.5;camera.lookAt(t);}
  // Far-range depth precision keeps the village aligned to its footprint.
  const near=THREE.MathUtils.clamp((p.y-floor)/135,.32,20);
  if(Math.abs(near-camera.near)>.04){camera.near=near;camera.updateProjectionMatrix();}
}

// ---------------- picking
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let downXY=null;
renderer.domElement.addEventListener('pointerdown', e => {
  downXY=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
});
renderer.domElement.addEventListener('pointercancel',()=>{downXY=null;});
renderer.domElement.addEventListener('pointermove',e=>{
  if(e.buttons||e.pointerType!=='mouse')return;
  const f=network?.pick(e.offsetX,e.offsetY);
  const el=renderer.domElement;
  el.style.cursor=f?'pointer':'';
  el.title=f?f.name+' · Peak '+f.peak:'';
});
renderer.domElement.addEventListener('pointerup', e => {
  const start=downXY;downXY=null;
  if (!start||!e.isPrimary||state.mode!=='scene'||Math.hypot(e.clientX-start[0],e.clientY-start[1])>4)return;
  const f=network.pick(e.offsetX,e.offsetY,e.pointerType==='touch'?11:6);
  if(f)return selectFeature(f);
  const r = renderer.domElement.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse,camera);
  const targets=[treeCrowns,treeTrunks,terrain];
  if(horizon.group.visible)targets.push(horizon.ground);
  for(const {group} of [structures,lifts,pond,plaza,parking])if(group.visible)targets.push(...group.children);
  const hit=ray.intersectObjects(targets.filter(o=>o.visible),false)[0];
  if(!hit||hit.object===terrain||hit.object===horizon.ground)return closeCard();
  const obj=hit.object;
  if(obj===treeCrowns||obj===treeTrunks)return showTree(TREES[hit.instanceId]);
  if(obj.userData.facility)return showLift(obj.userData.facility);
  if(obj.parent===structures.group)return showBuilding(structures.lookup(hit));
  if(obj.parent===parking.group)return showSite(hit.point.x<-145?'beaver':'parking');
  if(obj.parent===plaza.group)return showSite('plaza');
  if(obj.parent===pond.group)return showSite(obj.name.startsWith('Peak 9 pool')?'innPool':obj.name?.match(/pool/i)?'pool':'pond');
  closeCard();
});
const card=$('#treeCard');
let selectedOutline;
function closeCard(){
  if(selectedOutline){
    world.remove(selectedOutline);
    selectedOutline.geometry.dispose(); selectedOutline.material.dispose(); selectedOutline=null;
  }
  card.hidden=true;invalidate();
}
function showCard(type,title,body,action){
  closeCard();
  card.innerHTML=`<button class="x" aria-label="Close details">×</button>
    <div class="place-type">${esc(type)}</div><h4>${esc(title)}</h4>${body}`;
  if(action){
    const btn=document.createElement('button');btn.className='card-action';
    btn.innerHTML=esc(action.name)+icon('arrow');btn.onclick=action.go;card.append(btn);
  }
  card.hidden=false;card.scrollTop=0;
  $('.x',card).onclick=closeCard;invalidate();
}
function showBuilding(b){
  if(!b)return closeCard();
  const edges=[], bounds=new THREE.Box3(), pt=new THREE.Vector3();
  for(const part of b.parts)for(const ring of part.loops)ring.forEach(([x,y,z],i)=>{
    const [u,v,w]=ring[(i+1)%ring.length];
    edges.push(x/100,y/100+.13,z/100,u/100,v/100+.13,w/100);
    bounds.expandByPoint(pt.set(x/100,y/100,z/100));
  });
  const name=b.name||('Building '+b.id);
  const area=b.partial?'Footprint in plot':'Footprint';
  showCard(b.kind||'Building · Peak 9',name,`
    <dl>${b.height!=null?`<dt>Est. roof height</dt><dd>${b.height.toFixed(1)} m</dd>`:''}
    <dt>${area}</dt><dd>${b.area.toLocaleString('en-US')} m²</dd>
    <dt>LiDAR returns</dt><dd>${b.returns.toLocaleString('en-US')}</dd>
    <dt>County outline</dt><dd>#${b.id}</dd></dl>
    <p class="note">Height is estimated from 2016 LiDAR. Roof colors use 2023 aerial imagery. Wall finishes and windows are approximations.</p>`,
    {name:'Focus on building',go:()=>{
      const t=bounds.getCenter(new THREE.Vector3());
      const size=bounds.getSize(new THREE.Vector3());
      t.y=(b.floor+b.peak)*.5*state.exag;
      const d=Math.max(23,Math.hypot(size.x,size.z)*1.47/Math.min(1,camera.aspect), (b.peak-b.floor)*state.exag*2.2);
      const dir=camera.position.clone().sub(controls.target);dir.y=0;
      if(dir.length()<.1)dir.set(-.48,0,1);
      dir.normalize();dir.y=.45;
      const p=dir.normalize().multiplyScalar(d).add(t);
      markView(null);closeCard();moveCamera({t,p});
    }});
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(edges,3));
  selectedOutline=new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:0xdcffdd,transparent:true,opacity:.83,depthWrite:false}));
  world.add(selectedOutline);
}
function showLift(item){
  const f=mountain.entries.find(e=>e.f.name===item.name&&e.f.kind==='lift')?.f;
  showCard(item.kind,item.name,`<p>${esc(item.description)}</p>
    <p class="note">Modeled along the mapped route. Cables, chairs and hardware are illustrative, not live.</p>`,
    f&&{name:'See on ski map',go:()=>navigate('ski',false,f.id)});
}
const SITES={
  plaza:['Village plaza','Village at Breckenridge','The central inlay and paving follow the plaza visible in aerial photos. The lamps and benches are representative, not surveyed fixtures.'],
  pond:['Maggie Pond','Waterfront','The shoreline, wooden crossing and curved spillway follow the aerial image. Winter ice is illustrative, not an ice-safety report.'],
  pool:['Pool terrace','Waterfront','A raised deck, railings and an outdoor pool line the eastern shore of Maggie Pond. The furniture and finishes are illustrative.'],
  innPool:['Peak 9 Inn pool','Village at Breckenridge','The pool and raised terrace on the west side of the inn are modeled from aerial and exterior photos. Their finishes and patio furniture are approximate.'],
  parking:['Peak 9 parking','Village base','Vehicle positions follow a 2023 aerial image. Winter clears the learning lanes in the model. This is not a live count of available spaces.'],
  beaver:['Beaver Run parking','Peak 9','Vehicle positions approximate one aerial pass from 2023. They do not indicate current parking availability.']
};
function showSite(key){
  const [name,kind,text]=SITES[key];
  const action=key==='plaza'&&state.view!=='plaza'
    ? {name:'Focus on plaza',go:()=>flyTo('plaza')}
    : {name:'Map & data sources',go:()=>$('#dataNotes').showModal()};
  showCard(kind,name,`<p>${esc(text)}</p>`,action);
}
function showTree(t) {
  closeCard();
  // allometry: Engelmann spruce / lodgepole style DBH estimate from height & crown (Jucker et al. 2017 global form, gymnosperm coefs)
  const dbh = 0.557 * Math.pow(t.h * t.cd, 0.809) * Math.exp(0.056 ** 2 / 2);
  const lat = META.bounds_ll[1] + (t.y / META.size) * (META.bounds_ll[3] - META.bounds_ll[1]);
  const lon = META.bounds_ll[0] + (t.x / META.size) * (META.bounds_ll[2] - META.bounds_ll[0]);
  const c = t.col || {};
  const sw = SEASONS.map(s => `<i title="${s}" style="display:inline-block;width:16px;height:16px;border-radius:3px;background:rgb(${(c[s] || [0, 0, 0]).join(',')})"></i>`).join(' ');
  $('#treeCard').innerHTML = `<button class="x" aria-label="Close">×</button><h4>Tree #${t.id}</h4><dl>
    <dt>Height</dt><dd>${t.h.toFixed(1)} m</dd><dt>Crown diameter</dt><dd>${t.cd.toFixed(1)} m</dd><dt>Crown area</dt><dd>${t.area} m²</dd>
    <dt>Est. DBH</dt><dd>${dbh.toFixed(0)} cm</dd><dt>Ground elev.</dt><dd>${t.gz.toFixed(1)} m</dd><dt>Location</dt><dd>${lat.toFixed(5)}, ${lon.toFixed(5)}</dd>
    <dt>Crown color W·Sp·Su·F</dt><dd>${sw}</dd></dl><p class="note">Diameter at breast height (DBH) comes from a published conifer height-and-crown formula, not a field measurement.</p>`;
  card.hidden = false; $('#treeCard .x').onclick=closeCard;invalidate();
}

// ---------------- anchored place names
const markers=[],labelPoint=new THREE.Vector3();
function makePlaces(data){
  const add=(label,position,layer,go,views=[],kind='village')=>{
    const button=document.createElement('button');
    button.hidden=true;button.textContent=label;button.onclick=go;
    button.className=kind;
    if(kind==='summit'){
      button.innerHTML=icon('mountain',16)+'<span>Peak </span>'+label.slice(5);
      button.setAttribute('aria-label',label);
    }
    $('#placeLabels').append(button);
    markers.push({button,position,layer,views,kind});
  };
  for(const {point,peak} of mountain.summits){
    add('Peak '+peak,point.toArray(),horizon.group,()=>flyTo('peak'+peak),['all','top','peak'+peak],'summit');
  }
  const base=(name,lift,view)=>add(name,mountain.byName.get(lift).lines[0][0].toArray(),horizon.group,()=>flyTo(view),[view,'peak9'],'base');
  base('The Village','Quicksilver SuperChair','village');
  base('Beaver Run','Beaver Run SuperChair','overview');
  for(const {name,point,liftName} of data.stations)if(liftName==='BreckConnect Gondola'){
    const dest=name.includes('Peak 7')?'peak7':name.includes('Peak 8')?'peak8':'gondola';
    add(name.replace('Peak 7 Station','Peak 7 Base').replace('Peak 8 Station','Peak 8 Base'),
      mountain.position(point,5).toArray(),horizon.group,()=>flyTo(dest),[dest,'gondola'],'base');
  }
  const byID=new Map(structures.buildings.map(b=>[b.id,b]));
  for(const [id,x,z,label,views] of [
    [5732,18,-197,null,['village','lot','overview','top']],
    [7770,84.5,-177.5,null,['village','clock','pond']],
    [1362,28,-91,null,['village','pond','lot']],
    [20607,110,-13,'Mountain Valley Lodge',['pond','overview']],
    [21211,-312,68,'Beaver Run',['top','overview','quicksilver']],
    [922,27,-147,null,['lot']],
    [5014,79,-129],[11934,-124,-148],[16827,-49,-200],
    [21222,218,-76],[3520,99,-213,'Gravity Haus'],
    [21253,-253,-52],[2995,-226,-223,'Valdoro'],
  ]){
    const b=byID.get(id);
    if(b)add(label||b.name,[x,b.peak+.7,z],structures.group,()=>showBuilding(b),views);
  }
  for (const item of lifts.items)if(item.kind!=='Learning carpet'){
    add(item.name.replace(' SuperChair',''),item.position,lifts.group,()=>showLift(item),['station','quicksilver','overview'],'lift');
  }
  add('Maggie Pond',[81,9.65,-54],pond.group,()=>showSite('pond'),['pond','overview','top']);
  add('Village plaza',[61.62,groundAt(61.62,-153.23)+.4,-153.23],plaza.group,()=>showSite('plaza'),['plaza']);
  add('Peak 9 parking',[-21,groundAt(-21,-149)+1,-149],parking.group,()=>showSite('parking'),['lot']);
}
function paintPlaces(){
  const labelHost=$('#placeLabels');
  labelHost.hidden=!$('#lyPlaces').checked;
  const bounds=[];
  for(const el of $$('.scene-toolbar,.scene-tools,#legend,#treeCard,#routeFocus')){
    if(el.hidden||!el.offsetWidth)continue;
    bounds.push([el.offsetLeft-6,el.offsetTop-6,el.offsetLeft+el.offsetWidth+6,el.offsetTop+el.offsetHeight+6]);
  }
  if(labelHost.hidden)return bounds;
  const w=host.clientWidth,h=host.clientHeight;
  const compact=w<740;
  labelHost.classList.toggle('compact',compact);
  const routeMode=$('#lySki').checked;
  const dist=camera.position.distanceTo(controls.target);
  const max=dist>1450?(w<560?5:8):w<560?2:w<900?3:4;
  const candidates=[];
  for(const m of markers){
    const {layer,position,button,views,kind}=m;
    if(!layer.visible || (routeMode&&layer===lifts.group))continue;
    if(kind==='village'&&dist>1320||kind==='base'&&dist<1060&&state.view!=='gondola')continue;
    if(state.selection.length&&(kind!=='base'||w<540))continue;
    labelPoint.fromArray(position);labelPoint.y*=state.exag;
    const d=labelPoint.distanceTo(camera.position);
    if(d>dist*1.68||d<dist*.36)continue;
    labelPoint.project(camera);
    const x=(.5+.5*labelPoint.x)*w,y=(.5-.5*labelPoint.y)*h;
    if(Math.abs(labelPoint.z)>=1 || x<32 || x>w-32 || y<59 || y>h-42)continue;
    if(behindTerrain(labelPoint.fromArray(position),camera.position,state.exag,mountain.heightAt))continue;
    if(structures.group.visible&&kind==='village'&&structures.occluded(position,camera.position,state.exag))continue;
    const priority=(views.includes(state.view)?-2:0)+(kind==='summit'?-4:0);
    candidates.push({button,x,y,kind,priority:priority+Math.abs(d/dist-1)*.55+Math.hypot(x/w-.5,y/h-.45)});
  }
  const shown=new Set();
  for(const {x,y,button,kind} of candidates.sort((a,b)=>a.priority-b.priority)){
    if(shown.size>=max)break;
    const small=kind==='summit'&&compact;
    const half=small?13.5:button.textContent.length*(w<560?3.55:3.86)+(kind==='summit'?22:13);
    const dx=small&&y<195?Math.min(0,w-71-x):0;
    const l=x+dx-half,r=x+dx+half,t=y-(small?32:51),b=y+6;
    if(l<10||r>w-10||bounds.some(([a,c,d,e])=>a<r&&d>l&&c<b&&e>t))continue;
    const gap=kind==='summit'?1:w<560?6:17;
    bounds.push([l-gap,t-10,r+gap,b+12]);
    shown.add(button);
    button.style.left=Math.round(x+dx)+'px';button.style.top=Math.round(y)+'px';
    if(small)button.style.setProperty('--stem',-dx+'px');
  }
  for(const {button} of markers)button.hidden=!shown.has(button);
  return bounds;
}

// ---------------- UI: panel
function chooseSurface(key){
  // Raw raster passes and analyses are measured on the central survey.
  // Never apply a new one to a tiny patch outside the current camera.
  if(SRC[key].group!=='fused')revealPlot();
  return setSurface(key);
}
function revealPlot(){
  const t=controls.target;
  if(controls.getDistance()>1550||Math.max(Math.abs(t.x),Math.abs(t.z))>350)flyTo('overview');
}
function renderPanel() {
  const fused = $('#srcFused'); fused.innerHTML = SEASONS.map(s => `<button data-src="fused_${s}">${SEASON_LABEL[s]}</button>`).join('');
  const hl = IMG.hires.slice().sort((a, b) => b.date.localeCompare(a.date));
  $('#srcHires').innerHTML = hl.map(h => `<button class="src" data-src="${h.key}"><span class="n">${SRC[h.key].label}</span><span class="m">${h.date} · ${h.gsd} m${h.shift_m ? ` · Δ${Math.hypot(...h.shift_m).toFixed(1)} m` : ''}</span><span class="s">${h.score.toFixed(0)}</span></button>`).join('')
    + SEASONS.map(s => `<button class="src" data-src="s2_${s}"><span class="n">Sentinel-2 ${SEASON_LABEL[s].toLowerCase()} median</span><span class="m">10 m · ${IMG.fused[s].n_scenes} passes</span><span class="s">10m</span></button>`).join('');
  $('#srcAnalysis').innerHTML = `<button data-src="chm">Canopy height</button><button data-src="ndvi_2023">NDVI 2023</button>`;
  $$('[data-src]').forEach(b => b.onclick = () => chooseSurface(b.dataset.src));
}
function renderStats() {
  if (!TREES) return;
  const shown = TREES.filter(t => t.h >= state.minH);
  const hs = shown.map(t => t.h).sort((a, b) => a - b);
  const mean = hs.reduce((a, b) => a + b, 0) / (hs.length || 1);
  const canopyHa = shown.reduce((a, t) => a + t.area, 0) / 10000;
  const area = (META.size * META.size) / 10000;
  $('#stats').innerHTML = `<h3>Peak 9 forest inventory</h3><div class="stat-grid">
    <div class="stat"><b>${shown.length.toLocaleString()}</b><span>trees ≥ ${state.minH} m</span></div>
    <div class="stat"><b>${(shown.length / area).toFixed(0)}</b><span>stems / ha</span></div>
    <div class="stat"><b>${mean.toFixed(1)} m</b><span>mean height</span></div>
    <div class="stat"><b>${hs.length ? hs[Math.floor(hs.length * 0.95)].toFixed(1) : 0} m</b><span>95th pct height</span></div>
    <div class="stat"><b>${(canopyHa / area * 100).toFixed(0)}%</b><span>crown cover</span></div>
    <div class="stat"><b>${META.lidar.density}</b><span>LiDAR pts / m²</span></div></div>
    <div class="hist"><canvas id="hist" width="600" height="140"></canvas></div>
    <p class="note">The 0.5 m canopy model identified ${candidates.toLocaleString('en-US')} possible crowns. Screening removed ${(candidates-TREES.length).toLocaleString('en-US')} at buildings, overhangs and pools. The inventory uses the remaining crowns above the selected height across ${area} ha.</p>
    <p class="note">Tree dimensions are estimates. Species and branch shapes are illustrative. The LiDAR and aerial photos were taken in different years.</p>`;
  const c = $('#hist'), g = c.getContext('2d'); const bins = new Array(18).fill(0); hs.forEach(h => bins[Math.min(17, Math.floor(h / 2))]++);
  const mx = Math.max(...bins); g.clearRect(0, 0, 600, 140);
  bins.forEach((b, i) => { g.fillStyle = '#5aa6f2'; const bh = b / mx * 110; g.fillRect(i * 33 + 2, 120 - bh, 29, bh); });
  g.fillStyle = '#64746c'; g.font = '20px JetBrains Mono'; g.fillText('0', 2, 140); g.fillText('18 m', 270, 140); g.fillText('36 m', 530, 140);
}
let wideTerrain=false;
const outsidePlot=()=>controls.getDistance()>1450||Math.max(Math.abs(controls.target.x),Math.abs(controls.target.z))>370;
function renderLegend() {
  const L = $('#legend'); const parts = [];
  if (state.mode !== 'scene') { L.hidden = true; return; } L.hidden = false;
  const s=SRC[state.surface],fused=s.group==='fused';
  wideTerrain=outsidePlot();
  const label=fused&&wideTerrain?(s.season==='winter'?'Winter terrain':'Snow-free terrain'):s.label;
  const meta=fused&&wideTerrain?(s.season==='winter'?'NAIP + 6 Sentinel-2 passes':'NAIP 2023 · USGS 3DEP'):s.meta;
  parts.push(`<h4>${label}</h4><div class="rl"><span>${meta}</span></div>`);
  if ($('#lyPoints').checked && state.ptMode === 0) parts.push(CLASS.map(c => `<div class="li"><i style="--c:${c.c}"></i>${c.n}</div>`).join(''));
  if ($('#lyPoints').checked && state.ptMode === 1) parts.push(`<h4>Height above ground</h4><div class="ramp" style="background:linear-gradient(90deg,#2e408c,#33b3bf,#f2eb8c)"></div><div class="rl"><span>0 m</span><span>30 m</span></div>`);
  if ($('#lyVox').checked) parts.push(`<h4 style="margin-top:8px">Plant area density</h4><div class="ramp" style="background:linear-gradient(90deg,#0d2ebf,#3a7ae0,#c9f0ff)"></div><div class="rl"><span>0.2</span><span>6.8 m²/m³</span></div>`);
  if (state.surface === 'chm') parts.push(`<div class="ramp" style="background:linear-gradient(90deg,#440154,#21918c,#fde725)"></div><div class="rl"><span>0 m</span><span>30 m</span></div>`);
  if (state.surface === 'ndvi_2023') parts.push(`<div class="ramp" style="background:linear-gradient(90deg,#a50026,#ffffbf,#006837)"></div><div class="rl"><span>−0.1</span><span>0.6</span></div>`);
  if ($('#lySki').checked) parts.push('<div class="scene-key"><span><i></i>Beginner</span><span><i></i>Intermediate</span><span><i></i>Advanced</span><span><i></i>Expert</span><span><i></i>Lifts</span><span><i></i>Hikes</span></div>');
  L.innerHTML = parts.join('');
}

// ---------------- compare mode
const cmp = { split: 0.5, zoom: 1, cx: 0.5, cy: 0.5, imgs: {},seq:0 };
async function cmpImg(key) {
  if (cmp.imgs[key]) return cmp.imgs[key];
  const s = SRC[key]; cmp.imgs[key] = s.canvas || await loadImage(s.url); return cmp.imgs[key];
}
function cmpOptions() {
  const opts = Object.entries(SRC).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('');
  $('#cmpL').innerHTML = opts; $('#cmpR').innerHTML = opts; $('#cmpL').value = 'naip_2023'; $('#cmpR').value = 'fused_winter';
  $('#cmpL').onchange = $('#cmpR').onchange = drawCompare;
}
async function drawCompare() {
  const cv = $('#cmpCanvas'), wrap = $('#cmpWrap'); const r = wrap.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio, 2);
  if(!r.width||!r.height)return;
  const seq=++cmp.seq;
  cv.width = r.width * dpr; cv.height = r.height * dpr; const g = cv.getContext('2d');
  const [A, B] = await Promise.all([cmpImg($('#cmpL').value), cmpImg($('#cmpR').value)]);
  if(seq!==cmp.seq)return;
  const side = Math.min(cv.width, cv.height) * cmp.zoom; const ox = cv.width / 2 - cmp.cx * side, oy = cv.height / 2 - cmp.cy * side;
  g.fillStyle = '#0b0e0d'; g.fillRect(0, 0, cv.width, cv.height);
  const draw = (img, key) => { g.imageSmoothingEnabled = !SRC[key].pixel; g.drawImage(img, ox, oy, side, side); };
  g.save(); g.beginPath(); g.rect(0, 0, cv.width * cmp.split, cv.height); g.clip(); draw(A, $('#cmpL').value); g.restore();
  g.save(); g.beginPath(); g.rect(cv.width * cmp.split, 0, cv.width, cv.height); g.clip(); draw(B, $('#cmpR').value); g.restore();
  if($('#cmpSki').checked){
    const [x0,y0]=META.origin_utm,S=META.size;
    paintSki(g,r.width,r.height,([x,y])=>[(ox+side*(x-x0)/S)/dpr,(oy+side*(1-(y-y0)/S))/dpr],dpr);
  }
  $('#cmpDiv').style.left = (cmp.split * 100) + '%';
  const tag = k => `${SRC[k].label} · ${SRC[k].meta}`; $('#cmpTagL').textContent = tag($('#cmpL').value); $('#cmpTagR').textContent = tag($('#cmpR').value);
}
function initCompare() {
  const wrap = $('#cmpWrap'); let drag = null;
  wrap.addEventListener('pointerdown', e => { const r = wrap.getBoundingClientRect(); const onDiv = Math.abs(e.clientX - r.left - cmp.split * r.width) < 22;
    drag = { div: onDiv, x: e.clientX, y: e.clientY, cx: cmp.cx, cy: cmp.cy }; wrap.setPointerCapture(e.pointerId); });
  wrap.addEventListener('pointermove', e => { if (!drag) return; const r = wrap.getBoundingClientRect();
    if (drag.div) cmp.split = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width));
    else { const side = Math.min(r.width, r.height) * cmp.zoom; cmp.cx = drag.cx - (e.clientX - drag.x) / side; cmp.cy = drag.cy - (e.clientY - drag.y) / side; }
    drawCompare(); });
  for(const name of ['pointerup','pointercancel','lostpointercapture']) wrap.addEventListener(name, () => drag = null);
  wrap.addEventListener('wheel', e => { e.preventDefault(); cmp.zoom = Math.max(1, Math.min(12, cmp.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); drawCompare(); }, { passive: false });
  new ResizeObserver(() => state.mode === 'compare' && drawCompare()).observe(wrap);
}

// ---------------- season matrix
async function renderSeasons() {
  const grid = $('#seasonGrid'); if (grid.dataset.done) return; grid.dataset.done = 1;
  const heads = SEASONS.map(s => `<div class="scol-h">${SEASON_LABEL[s]}<small>${IMG.fused[s].n_scenes} clear Sentinel-2 passes</small></div>`).join('');
  const tiles = (pref, lab) => SEASONS.map(s => `<div class="stile" data-key="${pref}${s}"><canvas width="600" height="600"></canvas><span class="lab"><b>${SEASON_LABEL[s]}</b> · ${lab}</span></div>`).join('');
  grid.innerHTML = heads + tiles('s2_', 'Sentinel-2 10 m median') + tiles('fused_', 'Fused 0.34 m');
  const tl = $$('.stile', grid); const imgs = await Promise.all(tl.map(t => cmpImg(t.dataset.key)));
  let view = { x: 0.5, y: 0.5, z: 1 };
  const paint = () => tl.forEach((t, i) => { const c = $('canvas', t), g = c.getContext('2d'); const sz = 600 * view.z; g.imageSmoothingEnabled = !SRC[t.dataset.key].pixel;
    g.drawImage(imgs[i], 300 - view.x * sz, 300 - view.y * sz, sz, sz); });
  paint();
  tl.forEach(t => {
    t.addEventListener('pointermove', e => { const r = t.getBoundingClientRect(); view = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, z: 4 }; paint(); });
    t.addEventListener('pointerleave', () => { view = { x: 0.5, y: 0.5, z: 1 }; paint(); });
  });
}

// ---------------- ranking & timeline
const PROV_COL = { s2: '#7cc4ff', ls: '#e3a25a', hr: '#c9b8ff' };
let rankSeason = 'all';
function allViews() {
  return [...IMG.scenes, ...IMG.hires.map(h => ({ ...h, provider: h.provider, src: 'hr' }))];
}
function viewName(v) { return v.src === 'hr' ? SRC[v.key].label : `${v.src === 's2' ? 'Sentinel-2' : 'Landsat'} ${v.date}`; }
function viewCanvas(v) { if (v.src === 'hr') { const c = document.createElement('canvas'); c.width = 320; c.height = 200; loadImage(SRC[v.key].url).then(i => c.getContext('2d').drawImage(i, 600, 900, 900, 560, 0, 0, 320, 200)); return c; } return sceneCanvas(v, 4); }
async function drapeView(v) {
  let key = v.key;
  if (v.src !== 'hr') { key = 'scene_' + v.id; if (!SRC[key]) SRC[key] = { label: viewName(v), canvas: sceneCanvas(v, 1), pixel: true, season: v.season, meta: `${v.gsd} m · cloud ${(v.cloud * 100).toFixed(0)}% · snow ${(v.snow * 100).toFixed(0)}%` }; }
  await navigate('scene'); await chooseSurface(key);
}
function renderRanking() {
  const vs = allViews().filter(v => rankSeason === 'all' || v.season === rankSeason).sort((a, b) => b.score - a.score);
  const bestBy = (pred) => vs.find(pred);
  const cards = rankSeason === 'all'
    ? SEASONS.map(s => ['Best ' + SEASON_LABEL[s].toLowerCase(), bestBy(v => v.season === s)])
    : [['Best overall', vs[0]], ['Best Sentinel-2', bestBy(v => v.src === 's2')], ['Best Landsat', bestBy(v => v.src === 'ls')], ['Best high-res', bestBy(v => v.src === 'hr')]];
  const bc = $('#bestCards'); bc.innerHTML = '';
  cards.filter(c => c[1]).forEach(([t, v]) => {
    const d = document.createElement('div'); d.className = 'bcard'; d.title = 'Drape on 3D terrain';
    const cv = viewCanvas(v); d.appendChild(cv);
    d.insertAdjacentHTML('beforeend', `<div class="b"><div class="t">${t}</div><div class="n">${viewName(v)}</div><div class="sc">${v.score.toFixed(1)} · ${v.gsd} m · ${(v.cloud * 100).toFixed(0)}% cloud</div></div>`);
    d.onclick = () => drapeView(v); bc.appendChild(d);
  });
  const top = vs.slice(0, 14);
  $('#rankTable').innerHTML = `<tr><th>#</th><th>Pass</th><th>Provider</th><th>Season</th><th class="num">GSD</th><th class="num">Cloud</th><th class="num">Snow</th><th class="num">Sun</th><th class="num">Score</th><th style="width:16%"></th></tr>` +
    top.map((v, i) => `<tr data-i="${i}" style="cursor:pointer"><td>${i + 1}</td><td>${viewName(v)}</td><td><span class="pill">${v.provider.split(' via')[0]}</span></td><td>${SEASON_LABEL[v.season]}</td><td class="num">${v.gsd} m</td><td class="num">${(v.cloud * 100).toFixed(0)}%</td><td class="num">${((v.snow || 0) * 100).toFixed(0)}%</td><td class="num">${v.sun_elev}°</td><td class="num">${v.score.toFixed(1)}</td><td><div class="bar" style="width:${v.score}%"></div></td></tr>`).join('');
  $$('#rankTable tr[data-i]').forEach(tr => tr.onclick = () => drapeView(top[+tr.dataset.i]));
  drawTimeline(); drawPheno();
}
let tlPts = [];
function drawTimeline() {
  const cv = $('#timeline'); const dpr = Math.min(devicePixelRatio, 2); const W = cv.clientWidth, H = 260; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const t0 = Date.parse('2023-01-01'), t1 = Date.parse('2026-12-31'); const pad = { l: 36, r: 10, t: 10, b: 26 };
  const X = d => pad.l + (Date.parse(d) - t0) / (t1 - t0) * (W - pad.l - pad.r), Y = s => pad.t + (1 - s / 100) * (H - pad.t - pad.b);
  g.font = '12px JetBrains Mono'; g.fillStyle = '#64746c'; g.strokeStyle = '#2a3631';
  // season bands
  for (let y = 2023; y <= 2026; y++) { const a = X(`${y - 1}-12-01`), b = X(`${y}-03-01`); g.fillStyle = 'rgba(223,233,242,.05)'; g.fillRect(Math.max(pad.l, a), pad.t, b - Math.max(pad.l, a), H - pad.t - pad.b);
    g.fillStyle = '#64746c'; g.fillText(y, X(`${y}-06-20`) - 16, H - 8); }
  { const a = X('2026-12-01'); g.fillStyle = 'rgba(223,233,242,.05)'; g.fillRect(a, pad.t, W - pad.r - a, H - pad.t - pad.b); }
  for (let s = 0; s <= 100; s += 25) { g.beginPath(); g.moveTo(pad.l, Y(s)); g.lineTo(W - pad.r, Y(s)); g.stroke(); g.fillStyle = '#64746c'; g.fillText(s, 4, Y(s) + 4); }
  tlPts = [];
  const vs = allViews().filter(v => v.date >= '2023' && (rankSeason === 'all' || v.season === rankSeason));
  for (const v of vs) { const x = X(v.date), y = Y(v.score); const r = v.src === 'hr' ? 6 : v.src === 's2' ? 3.2 : 4;
    g.globalAlpha = 0.25 + 0.75 * (1 - v.cloud); g.fillStyle = PROV_COL[v.src]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    if (v.src === 'hr') { g.globalAlpha = 1; g.strokeStyle = '#fff'; g.stroke(); g.strokeStyle = '#2a3631'; }
    tlPts.push({ x, y, v }); }
  g.globalAlpha = 1;
  $('#tlLegend').innerHTML = `<span><i style="--c:${PROV_COL.s2}"></i>Sentinel-2 · 10 m</span><span><i style="--c:${PROV_COL.ls}"></i>Landsat 8–9 · 30 m</span><span><i style="--c:${PROV_COL.hr}"></i>Aerial & very high-res</span><span>Faded = cloudy · shaded = winter</span>`;
}
function initTimeline() {
  const cv = $('#timeline'), tip = $('#tlTip');
  const near = e => { const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; let best = null, bd = 12;
    for (const p of tlPts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } } return best; };
  cv.addEventListener('pointermove', e => { const p = near(e); if (!p) { tip.style.display = 'none'; cv.style.cursor = ''; return; }
    cv.style.cursor = 'pointer'; const v = p.v; tip.innerHTML = ''; tip.appendChild(viewCanvas(v));
    tip.insertAdjacentHTML('beforeend', `<div><b>${viewName(v)}</b></div><div class="mono">score ${v.score.toFixed(1)} · cloud ${(v.cloud * 100).toFixed(0)}% · snow ${((v.snow || 0) * 100).toFixed(0)}%</div><div class="mono">NDVI ${v.ndvi != null ? v.ndvi.toFixed(2) : '—'} · sun ${v.sun_elev}°</div><div style="color:var(--faint);margin-top:4px">Click to drape in 3D</div>`);
    const cr = cv.parentElement.getBoundingClientRect(), r = cv.getBoundingClientRect();
    let lx = p.x + (r.left - cr.left) + 14; if (lx + 190 > cr.width) lx -= 210; tip.style.left = lx + 'px'; tip.style.top = Math.max(0, p.y + (r.top - cr.top) - 120) + 'px'; tip.style.display = 'block'; });
  cv.addEventListener('pointerleave', () => tip.style.display = 'none');
  cv.addEventListener('click', e => { const p = near(e); if (p) drapeView(p.v); });
}
function drawPheno() {
  const cv = $('#pheno'); const dpr = Math.min(devicePixelRatio, 2); const W = cv.clientWidth, H = 200; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); const pad = { l: 36, r: 36, t: 10, b: 24 };
  const months = 'JFMAMJJASOND'.split(''); const X = m => pad.l + (m + 0.5) / 12 * (W - pad.l - pad.r);
  const clear = IMG.scenes.filter(s => s.cloud < 0.2 && s.ndvi != null);
  const by = months.map((_, m) => clear.filter(s => +s.date.slice(5, 7) === m + 1));
  const med = a => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  const nd = by.map(a => med(a.map(s => s.ndvi))), sn = by.map(a => med(a.map(s => s.snow)));
  g.font = '12px JetBrains Mono'; g.strokeStyle = '#2a3631'; g.fillStyle = '#64746c';
  const Yn = v => pad.t + (1 - (v + 0.1) / 0.7) * (H - pad.t - pad.b), Ys = v => pad.t + (1 - v) * (H - pad.t - pad.b);
  months.forEach((m, i) => g.fillText(m, X(i) - 4, H - 6));
  [0, 0.2, 0.4, 0.6].forEach(v => { g.beginPath(); g.moveTo(pad.l, Yn(v)); g.lineTo(W - pad.r, Yn(v)); g.stroke(); g.fillText(v.toFixed(1), 4, Yn(v) + 4); });
  [0, 50, 100].forEach(v => g.fillText(v + '%', W - pad.r + 4, Ys(v / 100) + 4));
  const bw = (W - pad.l - pad.r) / 12 * 0.55;
  sn.forEach((v, i) => { if (v == null) return; g.fillStyle = 'rgba(223,233,242,.22)'; g.fillRect(X(i) - bw / 2, Ys(v), bw, Ys(0) - Ys(v)); });
  g.strokeStyle = '#8fd18a'; g.lineWidth = 2; g.beginPath(); let first = true;
  nd.forEach((v, i) => { if (v == null) return; first ? g.moveTo(X(i), Yn(v)) : g.lineTo(X(i), Yn(v)); first = false; }); g.stroke();
  nd.forEach((v, i) => { if (v == null) return; g.fillStyle = '#8fd18a'; g.beginPath(); g.arc(X(i), Yn(v), 3, 0, 7); g.fill(); });
  g.lineWidth = 1;
}

// ---------------- modes & controls
export function activate(m) {
  state.mode = m;
  if (m === 'compare') requestAnimationFrame(drawCompare);
  if (m === 'seasons') renderSeasons();
  if (m === 'ranking') renderRanking();
  if (m === 'scene') {
    resize();
    if(!state.started){ flyTo('peak9',true);state.started=true; }
  }else{expandScene(false);}
  renderLegend(); closeCard();
  localAttribution();invalidate();
}
export function viewPlot(selection='peak9'){
  showInk.range=true;
  $('#lySki').checked=true;$('#lyTerrain').checked=true;terrain.visible=true;
  $('#lyLifts').checked=lifts.group.visible=true;
  $('#orbit').checked=false;controls.autoRotate=false;
  setSurface('fused_winter');
  if(typeof selection==='string')flyTo(selection);else focusRoute(selection);
  renderLegend();localAttribution();shadowChanged();
}

function wireSearch(){
  const input=$('#sceneQuery'),list=$('#sceneResults');
  const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'');
  const entries=mountain.entries.map(({f})=>({f,name:normalize(f.name),key:normalize('peak '+f.peak+' '+f.name)}));
  let matches=[],index=-1;
  function close(){
    list.hidden=true;input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');index=-1;
  }
  function choose(i){
    if(!matches[i])return;
    selectFeature(matches[i].f);
    close();input.value='';input.blur();
    if(innerWidth<=900)window.scrollTo({top:0,behavior:'instant'});
  }
  function show(){
    const query=normalize(input.value);
    if(!query)return close();
    matches=entries.filter(e=>e.key.includes(query))
      .sort((a,b)=>Number(b.name===query)-Number(a.name===query)||
        Number(b.name.startsWith(query))-Number(a.name.startsWith(query))||
        a.name.localeCompare(b.name)).slice(0,7);
    index=-1;
    list.innerHTML=matches.map(({f},i)=>`<button id="sceneOption${i}" role="option" tabindex="-1" aria-selected="false">
      <i>${gradeIcon(level(f),16)}</i><span>${esc(f.name)}</span><small>Peak ${f.peak}</small></button>`).join('')||
      '<p>No mapped trail or lift found.</p>';
    list.hidden=false;input.setAttribute('aria-expanded','true');
    input.removeAttribute('aria-activedescendant');
    $$('button',list).forEach((el,i)=>el.onclick=()=>choose(i));
  }
  input.oninput=input.onfocus=show;
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.stopPropagation();close();input.value='';input.blur();return;}
    if(e.key==='Enter'&&!list.hidden){e.preventDefault();choose(Math.max(0,index));return;}
    if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
    e.preventDefault();if(list.hidden)show();
    if(!matches.length||list.hidden)return;
    index=index===-1?(e.key==='ArrowUp'?matches.length-1:0):(index+(e.key==='ArrowUp'?-1:1)+matches.length)%matches.length;
    $$('button',list).forEach((b,i)=>b.setAttribute('aria-selected',i===index));
    input.setAttribute('aria-activedescendant','sceneOption'+index);
    list.children[index].scrollIntoView({block:'nearest'});
  };
  $('.scene-search').addEventListener('focusout',e=>{if(!e.currentTarget.contains(e.relatedTarget))close();});
  list.addEventListener('mousedown',e=>e.preventDefault());
}
function wire() {
  wireSearch();
  $('#clearFocus').onclick=clearSelection;
  $('#focusMap').onclick=()=>navigate('ski',false,selectedRoute||state.selection[0]);
  // Search keystrokes change the suggestion list, not the 3D scene.
  $('#panel').addEventListener('input',e=>{if(e.target.id!=='sceneQuery')invalidate();});
  $('#lyPlaces').onchange=invalidate;
  $('#sceneExpand').onclick=()=>expandScene(!document.body.classList.contains('scene-wide'));
  $('#sceneIn').onclick=()=>zoomBy(.75);
  $('#sceneOut').onclick=()=>zoomBy(4/3);
  $('#sceneFit').onclick=()=>resetCamera();
  document.addEventListener('keydown',e=>{
    if(state.mode!=='scene'||$('dialog[open]'))return;
    if(e.key==='/'&&e.target!==$('#sceneQuery')&&!e.metaKey&&!e.ctrlKey){
      e.preventDefault();expandScene(false);$('#sceneQuery').focus();$('#sceneQuery').select();
    }
    if(e.key==='Escape'){
      if(!card.hidden)closeCard();
      else if(state.selection.length)clearSelection();
      else if(document.body.classList.contains('scene-wide'))expandScene(false);
    }
  });
  $('#buildingCount').textContent=structures.buildings.length;
  $('#liftCount').textContent=lifts.items.length;
  $('#lyBuildings').onchange=e=>{
    structures.group.visible=e.target.checked;closeCard();
    setSurface(state.surface);shadowChanged();
  };
  $('#lyLifts').onchange=e=>{lifts.group.visible=e.target.checked;closeCard();shadowChanged();};
  $('#lyDetails').onchange=()=>{closeCard();updateContext();};
  $('#lySki').onchange=e=>{
    showInk[inkMode(state.view)]=e.target.checked;
    if(!e.target.checked)clearSelection();
    localAttribution();renderLegend();invalidate();
  };
  $('#cmpSki').onchange=()=>{localAttribution();drawCompare();};
  $('#lyTerrain').onchange = e => {terrain.visible=e.target.checked;closeCard();updateContext();};
  $('#lyPoints').onchange = e => { points.visible = e.target.checked; if(points.visible)revealPlot();if(points.visible&&state.ptMode===2)setSurface(state.surface);renderLegend(); };
  $('#lyVox').onchange = e => { voxels.visible = e.target.checked; if(voxels.visible)revealPlot();renderLegend(); };
  $('#lyTrees').onchange = e => { treeCrowns.visible = treeTrunks.visible = e.target.checked; closeCard();shadowChanged(); };
  $('#lyWoods').onchange=invalidate;
  $$('#ptMode button').forEach(b => b.onclick = () => { $$('#ptMode button').forEach(x => x.classList.remove('on')); b.classList.add('on'); state.ptMode = +b.dataset.m;
    pointMat.uniforms.mode.value = state.ptMode; if (!$('#lyPoints').checked) { $('#lyPoints').checked = true; points.visible = true; }
    revealPlot();
    if(state.ptMode===2)setSurface(state.surface);
    renderLegend();invalidate(); });
  $('#exag').oninput = e => {
    camAnim=null;
    const ratio=+e.target.value/state.exag;
    camera.position.y=controls.getPolarAngle()<.04?camera.position.y+controls.target.y*(ratio-1):camera.position.y*ratio;
    controls.target.y*=ratio;
    state.exag=+e.target.value;
    world.scale.y=state.exag;
    if(!state.manual&&state.view)resetCamera(true);
    $('#exagV').textContent=state.exag.toFixed(1)+'×';
    shadowChanged();
  };
  $('#minH').oninput = e => { state.minH = +e.target.value; $('#minHV').textContent = state.minH + ' m'; closeCard();layoutTrees(); };
  $$('#cams button,#scenePeaks button').forEach(b=>b.onclick=()=>{
    flyTo(b.dataset.c);
    if(innerWidth<=900)window.scrollTo({top:0,behavior:'instant'});
  });
  $('#orbit').onchange = e => { controls.autoRotate = e.target.checked; controls.autoRotateSpeed = 0.5;state.manual=true; };
  $$('#rankSeason button').forEach(b => b.onclick = () => { $$('#rankSeason button').forEach(x => x.classList.remove('on')); b.classList.add('on'); rankSeason = b.dataset.s; renderRanking(); });
  window.addEventListener('resize', () => {
    if (state.mode === 'ranking') { drawTimeline(); drawPheno(); }
    if (state.mode === 'compare') localAttribution();
  });
}
function renderKPIs() {
  const s2 = IMG.scenes.filter(s => s.src === 's2').length, ls = IMG.scenes.filter(s => s.src === 'ls').length;
  const k = [[TREES.length.toLocaleString('en-US'), 'tree crowns'], [(META.points / 1e6).toFixed(2) + 'M', 'LiDAR points'], [s2 + ls + IMG.hires.length, 'passes scored'], ['5', 'providers']];
  $('#kpis').innerHTML = k.map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${s}</span></div>`).join('');
}

// ---------------- boot
export async function boot(go,data) {
  navigate=go;
  try {
    progress(0.05, 'Loading Breckenridge…');
    META=data.meta;localRoutes=clipToPlot(data.features,META);
    const [trees,images,input,heights,q,vb,s2,ls,context,groves]=await Promise.all([
      fetch(D+'trees.json').then(r=>r.json()),fetch(D+'imagery.json').then(r=>r.json()),
      loadStructures().then(x=>{progress(.46,'Fitting rooflines…');return x;}),
      bin(D+'terrain.bin',Float32Array),bin(D+'points.bin',Uint16Array),bin(D+'voxels.bin',Uint16Array),
      loadImage(D+'tex/atlas_s2.png'),loadImage(D+'tex/atlas_ls.png'),
      loadHorizon(),loadAlpine()
    ]);
    const rejects=new Set(input.rejected);
    candidates=trees.length;
    TREES=trees.filter(t=>!rejects.has(t.id)).sort((a,b)=>b.h-a.h);
    IMG=images; terrainH=heights;
    atlasImg.s2=s2;atlasImg.ls=ls;
    buildRegistry(); renderPanel(); renderKPIs(); cmpOptions();
    progress(.55,'Fitting terrain across five peaks…');
    buildTerrain();
    horizon=buildHorizon(context,groundAt,META);
    mountain=buildMountain(data,horizon.heightAt);
    alpine=buildAlpine(groves,horizon.heightAt);
    world.add(horizon.group,alpine.group);
    structures=buildStructures(input,groundAt);
    network=buildNetwork($('#sceneRoutes'),mountain,structures);
    lifts=buildLifts({localRoutes,features:data.features,groundAt:horizon.heightAt,meta:META});
    pond=buildPond({groundAt,meta:META});
    plaza=buildPlaza({groundAt,meta:META});
    parking=buildParking({groundAt,meta:META});
    world.add(structures.group,lifts.group,pond.group,plaza.group,parking.group);
    progress(.73,'Screening tree crowns…');
    buildPoints(q); buildVoxels(vb); buildTrees();
    progress(0.9, 'Draping imagery…');
    await setSurface('fused_winter');
    makePlaces(data);wire();initCompare();initTimeline();resize();
    document.fonts.ready.then(invalidate);
    progress(1); setTimeout(() => $('#loading').classList.add('done'), 200);
  } catch (e) { $('#loadTxt').textContent = 'Could not load data: ' + e.message;throw e; }
}
renderer.setAnimationLoop((now) => {
  if (state.mode!=='scene')return;
  if (camAnim) camAnim(now);
  controls.update();
  if (pointMat) pointMat.uniforms.scale.value = renderer.getPixelRatio();
  if(dirty||camAnim) {
    keepAboveGround();
    const distance=controls.getDistance(),woods=$('#lyWoods').checked;
    horizon.frame(updateTownDetail(),terrain.visible,structures.group.visible,woods);
    alpine.group.visible=woods&&terrain.visible;
    alpine.frame(camera,controls.target,state.exag);
    if(lifts.group.visible)lifts.frame(camera,state.exag);
    renderer.render(scene,camera);
    if(wideTerrain!==outsidePlot())renderLegend();
    const blocked=paintPlaces();
    network.paint({camera,distance,blocked,view:state.view,exag:state.exag,ids:state.selection,
      enabled:$('#lySki').checked,names:$('#lyPlaces').checked,
      w:host.clientWidth,h:host.clientHeight,dpr:renderer.getPixelRatio()});
    dirty=false;
  }
});
window.__fl = {state,setSurface,setMode:m=>navigate(m),flyTo,camera,controls,
  get mountain(){return mountain;},get network(){return network;},get lifts(){return lifts;}};
