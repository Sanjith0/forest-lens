import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {clipToPlot, color} from './common.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const D = 'data/';
const SEASONS = ['winter', 'spring', 'summer', 'fall'];
const SEASON_LABEL = { winter: 'Winter', spring: 'Spring', summer: 'Summer', fall: 'Fall' };
const CLASS = [
  { n: 'Ground', c: '#e07b3c' }, { n: 'Low vegetation 0.3–2 m', c: '#2f6fe0' }, { n: 'Medium vegetation 2–5 m', c: '#5aa6f2' },
  { n: 'High vegetation >5 m', c: '#cfe6ff' }, { n: 'Building (LiDAR + NAIP NDVI)', c: '#d9534a' }, { n: 'Noise', c: '#8a8a8a' }];

const state = { surface: 'fused_summer', exag: 1.4, minH: 3, ptMode: 0, season: 'summer', mode: 'loading' };
let META, TREES, IMG, terrainH, navigate, localRoutes=[], dirty=true;
const invalidate=()=>{dirty=true;};
const progress = (p, t) => { $('#loadBar').style.width = (p * 100) + '%'; if (t) $('#loadTxt').textContent = t; };

async function bin(url, Type) { const r = await fetch(url); return new Type(await r.arrayBuffer()); }
const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });

// ---------------- source registry
const SRC = {};
function buildRegistry() {
  for (const s of SEASONS) {
    const f = IMG.fused[s];
    SRC['fused_' + s] = { label: `${SEASON_LABEL[s]} fusion`, short: SEASON_LABEL[s], url: `${D}tex/fused_${s}.jpg`, group: 'fused', season: s,
      meta: `Fused at 0.34 m from ${f.n_scenes} Sentinel-2 passes + NAIP 2023 texture` };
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
async function getTex(key) {
  if (texCache[key]) return texCache[key];
  const s = SRC[key];
  let tex;
  if (s.canvas) tex = new THREE.CanvasTexture(s.canvas);
  else tex = new THREE.Texture(await loadImage(s.url));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (s.pixel) { tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; }
  tex.needsUpdate = true;
  texCache[key] = tex; return tex;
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
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
host.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0b0e0d, 900, 2200);
const camera = new THREE.PerspectiveCamera(42, 1, 1, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 40; controls.maxDistance = 1600;
controls.addEventListener('change',invalidate);
controls.addEventListener('start',()=>{camAnim=null;});
const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x2a2418, 1.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3e0, 2.2); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -420, right: 420, top: 420, bottom: -420, near: 10, far: 2000 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const world = new THREE.Group(); scene.add(world);

function resize() {
  const r = host.getBoundingClientRect();
  if(!r.width || !r.height)return;
  renderer.setSize(r.width, r.height); camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
  invalidate();
}
new ResizeObserver(resize).observe(host);

const SUN = { winter: [160, 27], spring: [140, 52], summer: [130, 64], fall: [150, 42] }; // azimuth, elevation at ~10:30
function setSun(season) {
  const [az, el] = SUN[season] || SUN.summer; const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  sun.position.set(Math.sin(a) * Math.cos(e) * 900, Math.sin(e) * 900, -Math.cos(a) * Math.cos(e) * 900);
  sun.intensity = season === 'winter' ? 1.8 : 2.2;
  hemi.intensity = season === 'winter' ? 1.35 : 1.05;
}

// ---------------- terrain
let terrain, terrainMat;
function buildTerrain() {
  const N = META.terrain_n, S = META.size;
  const g = new THREE.PlaneGeometry(S, S, N - 1, N - 1); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainH[i]);
  g.computeVertexNormals();
  terrainMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  terrain = new THREE.Mesh(g, terrainMat); terrain.receiveShadow = true; world.add(terrain);
  // skirt
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x1b201d, roughness: 1, side: THREE.DoubleSide });
  const sk = []; const step = S / (N - 1);
  const edge = (fn) => { const pos = []; for (let k = 0; k < N; k++) pos.push(fn(k)); return pos; };
  const sides = [edge(k => [k, 0]), edge(k => [N - 1, k]), edge(k => [N - 1 - k, N - 1]), edge(k => [0, N - 1 - k])];
  for (const side of sides) {
    const verts = [];
    for (let k = 0; k < side.length - 1; k++) {
      const [c0, r0] = side[k], [c1, r1] = side[k + 1];
      const x0 = -S / 2 + c0 * step, z0 = -S / 2 + r0 * step, x1 = -S / 2 + c1 * step, z1 = -S / 2 + r1 * step;
      const y0 = terrainH[r0 * N + c0], y1 = terrainH[r1 * N + c1], b = -12;
      verts.push(x0, y0, z0, x1, y1, z1, x1, b, z1, x0, y0, z0, x1, b, z1, x0, b, z0);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); sg.computeVertexNormals();
    world.add(new THREE.Mesh(sg, skirtMat));
  }
}
function groundAt(x, z) { // x,z in scene coords
  const N = META.terrain_n, S = META.size; const fx = (x + S / 2) / S * (N - 1), fz = (z + S / 2) / S * (N - 1);
  const c = Math.max(0, Math.min(N - 2, Math.floor(fx))), r = Math.max(0, Math.min(N - 2, Math.floor(fz))); const u = fx - c, v = fz - r;
  const h = (rr, cc) => terrainH[rr * N + cc];
  return (h(r, c) * (1 - u) + h(r, c + 1) * u) * (1 - v) + (h(r + 1, c) * (1 - u) + h(r + 1, c + 1) * u) * v;
}

// Draw the same EPSG:32613 samples in the perspective camera and in the
// orthographic swipe comparison. Projecting after clipping preserves the
// plot edge and keeps the tracks aligned through every height exaggeration.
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
function paintSceneRoutes(){
  const cv=$('#sceneRoutes');
  if(!$('#lySki').checked){cv.hidden=true;return;}
  cv.hidden=false;const w=host.clientWidth,h=host.clientHeight,dpr=renderer.getPixelRatio();
  if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){
    cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);
  }
  const g=cv.getContext('2d');g.clearRect(0,0,cv.width,cv.height);
  const [ox,oy]=META.origin_utm,s=META.size,vec=new THREE.Vector3();
  paintSki(g,w,h,([a,b])=>{
    const x=a-ox-s/2,z=s/2-(b-oy);
    vec.set(x,(groundAt(x,z)+.8)*state.exag,z).project(camera);
    if(vec.z>1||vec.z< -1 || !Number.isFinite(vec.x+vec.y))return null;
    return [(.5+.5*vec.x)*w,(.5-.5*vec.y)*h];
  },dpr);
}
function localAttribution(){
  const ski=state.mode==='scene'?$('#lySki').checked:$('#cmpSki').checked;
  $('#localAttribution').textContent=ski
    ?'USGS 3DEP · NAIP · Satellite imagery · Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who’s On First, © Mapterhorn'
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
        else { vec2 uv=vec2((position.x+S*.5)/S,(position.z+S*.5)/S); uv.y=1.-uv.y; vC=texture2D(tex,uv).rgb; vC=pow(vC,vec3(2.2)); }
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
  for (let i = 0; i < n; i++) {
    const vx = vb[i * 4], vy = vb[i * 4 + 1], k = vb[i * 4 + 2], pad = vb[i * 4 + 3] / 100;
    const x = -S / 2 + (vx + 0.5) * V, z = -S / 2 + (vy + 0.5) * V;
    M.makeTranslation(x, groundAt(x, z) + (k + 0.5) * dz, z); voxels.setMatrixAt(i, M); voxels.setColorAt(i, padColor(pad, c));
  }
  voxels.visible = false; world.add(voxels);
}

// ---------------- trees
let treeCrowns, treeTrunks, treeIdx = [];
function coniferGeometry() {
  // jagged spruce profile, unit height (0..1), unit radius
  const pts = []; const tiers = 6;
  pts.push(new THREE.Vector2(0, 1));
  for (let i = 0; i < tiers; i++) {
    const t0 = 1 - (i + 0.15) / tiers * 0.95, t1 = 1 - (i + 1) / tiers * 0.95; const r = Math.pow((i + 1) / tiers, 0.85);
    pts.push(new THREE.Vector2(r * 0.62, t0 - 0.02), new THREE.Vector2(r, t1));
  }
  pts.push(new THREE.Vector2(0.15, 0.04), new THREE.Vector2(0, 0.04));
  const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p.x, p.y)), 9); g.computeVertexNormals(); return g;
}
const SEASON_BASE = { winter: [0.30, 0.38, 0.34], spring: [0.26, 0.40, 0.22], summer: [0.20, 0.36, 0.18], fall: [0.26, 0.34, 0.18] };
function buildTrees() {
  const n = TREES.length;
  const crownG = coniferGeometry();
  const crownM = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  treeCrowns = new THREE.InstancedMesh(crownG, crownM, n); treeCrowns.castShadow = true; treeCrowns.receiveShadow = true;
  const trunkG = new THREE.CylinderGeometry(0.12, 0.2, 1, 5); trunkG.translate(0, 0.5, 0);
  treeTrunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), n);
  world.add(treeCrowns, treeTrunks); layoutTrees(); colorTrees();
}
function layoutTrees() {
  const S = META.size, M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let shown = 0;
  TREES.forEach((t, i) => {
    if (t.h < state.minH) { treeCrowns.setMatrixAt(i, zero); treeTrunks.setMatrixAt(i, zero); return; }
    shown++;
    const x = t.x - S / 2, z = -(t.y - S / 2), gy = t.gz - META.zmin;
    const crownBase = t.h * 0.22, r = Math.max(0.8, Math.min(t.cd / 2, t.h * 0.42));
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (t.id * 2.399) % 6.283);
    M.compose(p.set(x, gy + crownBase, z), q, sc.set(r, t.h - crownBase, r)); treeCrowns.setMatrixAt(i, M);
    M.compose(p.set(x, gy - 0.5, z), q, sc.set(Math.max(1, t.h / 14), crownBase + 1.5, Math.max(1, t.h / 14))); treeTrunks.setMatrixAt(i, M);
  });
  treeCrowns.instanceMatrix.needsUpdate = treeTrunks.instanceMatrix.needsUpdate = true;
  treeCrowns.computeBoundingSphere(); state.treesShown = shown; renderStats();
}
function colorTrees() {
  const c = new THREE.Color(), base = SEASON_BASE[state.season] || SEASON_BASE.summer;
  TREES.forEach((t, i) => {
    const s = t.col?.[state.season] || [40, 60, 40];
    const v = 0.82 + 0.36 * ((t.id * 0.6180339) % 1); // per-tree variation
    const k = (i) => Math.min(1, (base[i] * 0.7 + (s[i] / 255) * 0.6) * v);
    c.setRGB(k(0), k(1), k(2), THREE.SRGBColorSpace);
    treeCrowns.setColorAt(i, c);
  });
  treeCrowns.instanceColor.needsUpdate = true;
}

// ---------------- surface switching
async function setSurface(key) {
  state.surface = key; const s = SRC[key];
  $$('[data-src]').forEach(b => b.classList.toggle('on', b.dataset.src === key));
  const tex = await getTex(key);
  if(state.surface!==key)return;
  terrainMat.map = tex; terrainMat.needsUpdate = true; pointMat.uniforms.tex.value = tex;
  const season = s.season || 'summer';
  if (season !== state.season) { state.season = season; setSun(season); colorTrees(); }
  renderLegend();invalidate();
}

// ---------------- camera views
const VIEWS = {
  overview: { p: [420, 360, 560], t: [0, 20, 0] },
  lot: { p: [150, 150, 330], t: [-60, 30, 120] },
  forest: { p: [120, 190, 470], t: [-170, 50, 220] },
  top: { p: [0, 900, 1], t: [0, 0, 0] },
  quicksilver: { p:[145,252,-245], t:[-120,22,128] },
};
let camAnim = null;
function flyTo(name) {
  const v = VIEWS[name]; const from = { p: camera.position.clone(), t: controls.target.clone() };
  const ey = (a) => new THREE.Vector3(a[0], a[1] * (name === 'top' ? 1 : state.exag), a[2]);
  const to = { p: ey(v.p), t: ey(v.t) }; const t0 = performance.now();
  const ms=matchMedia('(prefers-reduced-motion: reduce)').matches?1:970;
  camAnim = (now) => { const k = Math.min(1, Math.max(0,(now - t0) / ms)), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(from.p, to.p, e); controls.target.lerpVectors(from.t, to.t, e); if (k >= 1) camAnim = null; };
}

// ---------------- picking
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let downXY = null;
renderer.domElement.addEventListener('pointerdown', e => downXY = [e.clientX, e.clientY]);
renderer.domElement.addEventListener('pointerup', e => {
  if (!downXY || Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 4 || !treeCrowns.visible) return;
  const r = renderer.domElement.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, camera); const hit = ray.intersectObject(treeCrowns)[0];
  if (hit) showTree(TREES[hit.instanceId]); else $('#treeCard').hidden = true;
});
function showTree(t) {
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
  $('#treeCard').hidden = false; $('#treeCard .x').onclick = () => $('#treeCard').hidden = true;
}

// ---------------- UI: panel
function renderPanel() {
  const fused = $('#srcFused'); fused.innerHTML = SEASONS.map(s => `<button data-src="fused_${s}">${SEASON_LABEL[s]}</button>`).join('');
  const hl = IMG.hires.slice().sort((a, b) => b.date.localeCompare(a.date));
  $('#srcHires').innerHTML = hl.map(h => `<button class="src" data-src="${h.key}"><span class="n">${SRC[h.key].label}</span><span class="m">${h.date} · ${h.gsd} m${h.shift_m ? ` · Δ${Math.hypot(...h.shift_m).toFixed(1)} m` : ''}</span><span class="s">${h.score.toFixed(0)}</span></button>`).join('')
    + SEASONS.map(s => `<button class="src" data-src="s2_${s}"><span class="n">Sentinel-2 ${SEASON_LABEL[s].toLowerCase()} median</span><span class="m">10 m · ${IMG.fused[s].n_scenes} passes</span><span class="s">10m</span></button>`).join('');
  $('#srcAnalysis').innerHTML = `<button data-src="chm">Canopy height</button><button data-src="ndvi_2023">NDVI 2023</button>`;
  $$('[data-src]').forEach(b => b.onclick = () => setSurface(b.dataset.src));
}
function renderStats() {
  if (!TREES) return;
  const shown = TREES.filter(t => t.h >= state.minH);
  const hs = shown.map(t => t.h).sort((a, b) => a - b);
  const mean = hs.reduce((a, b) => a + b, 0) / (hs.length || 1);
  const canopyHa = shown.reduce((a, t) => a + t.area, 0) / 10000;
  const area = (META.size * META.size) / 10000;
  $('#stats').innerHTML = `<h3>Forest inventory</h3><div class="stat-grid">
    <div class="stat"><b>${shown.length.toLocaleString()}</b><span>trees ≥ ${state.minH} m</span></div>
    <div class="stat"><b>${(shown.length / area).toFixed(0)}</b><span>stems / ha</span></div>
    <div class="stat"><b>${mean.toFixed(1)} m</b><span>mean height</span></div>
    <div class="stat"><b>${hs.length ? hs[Math.floor(hs.length * 0.95)].toFixed(1) : 0} m</b><span>95th pct height</span></div>
    <div class="stat"><b>${(canopyHa / area * 100).toFixed(0)}%</b><span>crown cover</span></div>
    <div class="stat"><b>${META.lidar.density}</b><span>LiDAR pts / m²</span></div></div>
    <div class="hist"><canvas id="hist" width="600" height="140"></canvas></div>
    <p class="note">Trees come from local-maximum detection on a 0.5 m canopy height model, with a search radius that grows with tree height. Crowns are split by watershed segmentation. The ${META.size} × ${META.size} m area is centered on the Peak 9 base.</p>`;
  const c = $('#hist'), g = c.getContext('2d'); const bins = new Array(18).fill(0); hs.forEach(h => bins[Math.min(17, Math.floor(h / 2))]++);
  const mx = Math.max(...bins); g.clearRect(0, 0, 600, 140);
  bins.forEach((b, i) => { g.fillStyle = '#5aa6f2'; const bh = b / mx * 110; g.fillRect(i * 33 + 2, 120 - bh, 29, bh); });
  g.fillStyle = '#64746c'; g.font = '20px JetBrains Mono'; g.fillText('0', 2, 140); g.fillText('18 m', 270, 140); g.fillText('36 m', 530, 140);
}
function renderLegend() {
  const L = $('#legend'); const parts = [];
  if (state.mode !== 'scene') { L.hidden = true; return; } L.hidden = false;
  const s = SRC[state.surface]; parts.push(`<h4>${s.label}</h4><div class="rl" style="margin-bottom:8px"><span>${s.meta}</span></div>`);
  if ($('#lyPoints').checked && state.ptMode === 0) parts.push(CLASS.map(c => `<div class="li"><i style="--c:${c.c}"></i>${c.n}</div>`).join(''));
  if ($('#lyPoints').checked && state.ptMode === 1) parts.push(`<h4>Height above ground</h4><div class="ramp" style="background:linear-gradient(90deg,#2e408c,#33b3bf,#f2eb8c)"></div><div class="rl"><span>0 m</span><span>30 m</span></div>`);
  if ($('#lyVox').checked) parts.push(`<h4 style="margin-top:8px">Plant area density</h4><div class="ramp" style="background:linear-gradient(90deg,#0d2ebf,#3a7ae0,#c9f0ff)"></div><div class="rl"><span>0.2</span><span>6.8 m²/m³</span></div>`);
  if (state.surface === 'chm') parts.push(`<div class="ramp" style="background:linear-gradient(90deg,#440154,#21918c,#fde725)"></div><div class="rl"><span>0 m</span><span>30 m</span></div>`);
  if (state.surface === 'ndvi_2023') parts.push(`<div class="ramp" style="background:linear-gradient(90deg,#a50026,#ffffbf,#006837)"></div><div class="rl"><span>−0.1</span><span>0.6</span></div>`);
  if ($('#lySki').checked) parts.push('<div class="li plot-key"><i style="--c:#0da363"></i>Green runs <i style="--c:#e74836"></i>Lifts &amp; carpets</div>');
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
  await navigate('scene'); await setSurface(key);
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
  if (m === 'scene') requestAnimationFrame(resize);
  renderLegend(); $('#treeCard').hidden = true;
  localAttribution();invalidate();
}
export function viewPlot(){
  $('#lySki').checked=true;$('#lyTerrain').checked=true;terrain.visible=true;
  $('#orbit').checked=false;controls.autoRotate=false;
  setSurface('fused_winter');flyTo('quicksilver');renderLegend();localAttribution();invalidate();
}
function wire() {
  $('#panel').addEventListener('input',invalidate);
  $('#panel').addEventListener('click',invalidate);
  $('#lySki').onchange=()=>{localAttribution();renderLegend();invalidate();};
  $('#cmpSki').onchange=()=>{localAttribution();drawCompare();};
  $('#lyTerrain').onchange = e => terrain.visible = e.target.checked;
  $('#lyPoints').onchange = e => { points.visible = e.target.checked; renderLegend(); };
  $('#lyVox').onchange = e => { voxels.visible = e.target.checked; renderLegend(); };
  $('#lyTrees').onchange = e => { treeCrowns.visible = treeTrunks.visible = e.target.checked; };
  $$('#ptMode button').forEach(b => b.onclick = () => { $$('#ptMode button').forEach(x => x.classList.remove('on')); b.classList.add('on'); state.ptMode = +b.dataset.m;
    pointMat.uniforms.mode.value = state.ptMode; if (!$('#lyPoints').checked) { $('#lyPoints').checked = true; points.visible = true; } renderLegend(); });
  $('#exag').oninput = e => { state.exag = +e.target.value; world.scale.y = state.exag; $('#exagV').textContent = state.exag.toFixed(1) + '×'; };
  $('#minH').oninput = e => { state.minH = +e.target.value; $('#minHV').textContent = state.minH + ' m'; layoutTrees(); };
  $$('#cams button').forEach(b => b.onclick = () => flyTo(b.dataset.c));
  $('#orbit').onchange = e => { controls.autoRotate = e.target.checked; controls.autoRotateSpeed = 0.5; };
  $$('#rankSeason button').forEach(b => b.onclick = () => { $$('#rankSeason button').forEach(x => x.classList.remove('on')); b.classList.add('on'); rankSeason = b.dataset.s; renderRanking(); });
  window.addEventListener('resize', () => { if (state.mode === 'ranking') { drawTimeline(); drawPheno(); } });
}
function renderKPIs() {
  const s2 = IMG.scenes.filter(s => s.src === 's2').length, ls = IMG.scenes.filter(s => s.src === 'ls').length;
  const k = [[TREES.length.toLocaleString(), 'trees detected'], [(META.points / 1e6).toFixed(2) + 'M', 'LiDAR points shown'], [s2 + ls + IMG.hires.length, 'passes scored'], ['5', 'providers']];
  $('#kpis').innerHTML = k.map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${s}</span></div>`).join('');
}

// ---------------- boot
export async function boot(go,data) {
  navigate=go;
  try {
    progress(0.05, 'Loading site metadata…');
    META=data.meta;localRoutes=clipToPlot(data.features,META);
    [TREES, IMG] = await Promise.all([fetch(D + 'trees.json').then(r => r.json()), fetch(D + 'imagery.json').then(r => r.json())]);
    buildRegistry(); renderPanel(); renderKPIs(); cmpOptions();
    progress(0.2, 'Loading terrain…');
    terrainH = await bin(D + 'terrain.bin', Float32Array); buildTerrain();
    progress(0.35, 'Loading LiDAR points…');
    const [q, vb] = await Promise.all([bin(D + 'points.bin', Uint16Array), bin(D + 'voxels.bin', Uint16Array)]);
    progress(0.7, 'Building canopy…');
    buildPoints(q); buildVoxels(vb); buildTrees();
    const [a1, a2] = await Promise.all([loadImage(D + 'tex/atlas_s2.png'), loadImage(D + 'tex/atlas_ls.png')]); atlasImg.s2 = a1; atlasImg.ls = a2;
    progress(0.9, 'Draping imagery…');
    setSun('summer'); await setSurface('fused_summer');
    world.scale.y = state.exag; const v = VIEWS.overview; camera.position.set(...v.p); controls.target.set(...v.t);
    wire(); initCompare(); initTimeline(); renderStats(); resize();
    progress(1); setTimeout(() => $('#loading').classList.add('done'), 200);
  } catch (e) { $('#loadTxt').textContent = 'Could not load data: ' + e.message;throw e; }
}
renderer.setAnimationLoop((now) => {
  if (state.mode!=='scene')return;
  if (camAnim) camAnim(now);
  controls.update();
  if (pointMat) pointMat.uniforms.scale.value = renderer.getPixelRatio();
  if(dirty||camAnim) {renderer.render(scene,camera);paintSceneRoutes();dirty=false;}
});
window.__fl = { state, setSurface, setMode:m=>navigate(m), flyTo, camera, controls };
