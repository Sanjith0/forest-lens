import * as THREE from 'three';

// Scene metres, +z south. Digitized against the local 2023 NAIP orthophoto;
// deck levels and the crown of the crossing use the local LiDAR returns.
// The return-poor pond interior in the DEM is an interpolation, not bathymetry.
const spillway = Array.from({ length: 19 }, (_, i) => {
  const t = (i - 9) * .11;
  return [114 + 13.25 * Math.sin(t), -116.9 + 13.25 * Math.cos(t)];
});
const shore = [
  [30,-3],[34,-7],[35,-13],[34,-17],[33,-21],[28.6,-38],[31,-38.5],
  [32.4,-41.8],[34.3,-45.4],[35.4,-50],[33,-56],[39,-65.5],[46,-77],[62.7,-96.8],
  [100,-107.8], ...spillway, [128,-109],[129.6,-102],[129,-98],[130.7,-88],
  [130.3,-64],[126.4,-60.5],[126,-54],[120.4,-45],[110.3,-52.2],
  [107,-51.5],[102,-45],[97.5,-44],[63,1.6],[58,5.4],[49,7.3],[43,10.2],
  [39,11.3],[37,7]
];

// Signed distances on the same triangular lattice as the terrain. Only cells
// intersecting the water survive. Sharing the DEM's diagonal avoids clipping
// when the entire world is vertically exaggerated.
function pondGeometry(groundAt, meta) {
  const step = meta.size / (meta.terrain_n - 1);
  const spacing = step / 2;
  const cols = Math.ceil(116 / spacing) + 1, rows = Math.ceil(140 / spacing) + 1;
  const positions = [], distances = [], indices = [];
  const edges = shore.map(([x,z], i) => {
    const [u,v] = shore[(i+1) % shore.length];
    return { x,z, dx:u-x, dz:v-z, len2:(u-x)**2 + (v-z)**2 };
  });
  for (let j=0; j<rows; j++) for (let i=0; i<cols; i++) {
    const x = 18 + i*spacing, z = -112 + j*spacing;
    let inside = false, d2 = Infinity;
    for (const e of edges) {
      const u=x-e.x, v=z-e.z;
      if ((v>0) !== (v>e.dz) && u < e.dx*v/e.dz) inside = !inside;
      const t = Math.min(1, Math.max(0, (u*e.dx + v*e.dz)/e.len2));
      d2 = Math.min(d2, (u-e.dx*t)**2 + (v-e.dz*t)**2);
    }
    const d = (inside ? 1 : -1) * Math.sqrt(d2);
    distances.push(d);
    // At odd/odd grid samples the actual mesh lies on the SW-to-NE edge,
    // whereas groundAt alone would give a bilinear average of all four corners.
    const h = (i%2 && j%2) ?
      (groundAt(x-spacing,z+spacing) + groundAt(x+spacing,z-spacing))*.5 : groundAt(x,z);
    const level = 8.79 + .58 * THREE.MathUtils.smoothstep(d,0,17);
    positions.push(x, Math.max(h+.045, level), z);
    if (i && j) {
      const k = j*cols+i, a = k-cols-1, b = k-1, c = k-cols;
      if (Math.max(distances[a],distances[b],distances[c]) > 0) indices.push(a,b,c);
      if (Math.max(distances[b],distances[c],d) > 0) indices.push(b,k,c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('bank',new THREE.Float32BufferAttribute(distances,1));
  // The water normal stays level even where the interpolated DEM is uneven.
  const normals = new Float32Array(positions.length);
  for (let i=1; i<normals.length; i+=3) normals[i] = 1;
  g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  return g;
}

function noiseMap() {
  const bytes = new Uint8Array(128*128);
  let seed = 187;
  for (let i=0; i<bytes.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    bytes[i] = seed >>> 24;
  }
  const tex = new THREE.DataTexture(bytes,128,128,THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Retain Three's ordinary lighting, shadow and fog passes. A mip-filtered
// wind pattern softens at distance; sky and bank tints vary with viewing angle
// without a second render of the village or a per-frame water simulation.
function waterMaterial(noise, pool) {
  const mat = new THREE.MeshLambertMaterial({ color:pool ? 0x54baca : 0x294e4d, transparent:!pool });
  const ice = { value:false };
  mat.userData.ice = ice;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{ wind:{value:noise}, frozen:ice, swimmingPool:{value:pool} });
    shader.vertexShader = `attribute float bank;
      varying vec3 vLake;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vLake = vec3(position.xz, bank);
    `);
    shader.fragmentShader = `varying vec3 vLake;
      uniform sampler2D wind;
      uniform bool frozen, swimmingPool;
      float breeze(vec2 p) { return texture2D(wind, p / 128.).r - .5; }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      if (vLake.z < 0.) discard;
      vec2 p = vLake.xy;
      float cloud = breeze(p * .055) + .48 * breeze(p * .136);
      float edge = smoothstep(0., 13., vLake.z);
      if (!swimmingPool) diffuseColor.a *= smoothstep(0., .52 +
        2.6 * smoothstep(-9., 11., p.y), vLake.z);
      if (frozen) {
        float scuff = breeze(p * vec2(.96, 2.8));
        diffuseColor.rgb *= .86 + .14*edge + .17*cloud + .055*scuff;
      } else {
        vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
        vec2 q = mat2(.894, .447, -.447, .894) * p;
        float swell = breeze(q*vec2(.55,2.75));
        float ripple = breeze(q*vec2(2.4,11.3) + 2.*swell) + .52*breeze(p*vec2(6.,8.));
        float wave = .57 * ripple + .42 * swell;
        float angle = clamp(1. - eye.y + wave*.125, 0., 1.);
        float fresnel = angle * angle * (.31 + .69 * angle);
        vec3 sky = vec3(.46,.61,.74) * (1. + cloud*.34 + wave*.25);
        if (swimmingPool) {
          diffuseColor.rgb *= 1. + .34*wave + .07*cloud;
          diffuseColor.rgb += sky * (.24*fresnel + .18*max(0.,wave));
        } else {
          vec3 shallows = vec3(.087,.116,.073);
          vec3 bed = mix(shallows,diffuseColor.rgb,clamp(edge + .16*cloud,0.,1.));
          // Sheltered water reflects less open sky immediately against the walls.
          float openSky = smoothstep(0., 10., vLake.z + 1.3*wave);
          float shine = .024 + .29*fresnel + .033*wave + .023*cloud;
          diffuseColor.rgb = bed*(.62 + .38*openSky + .18*wave + .21*cloud)
            + sky*shine*(.31 + .69*openSky);
        }
      }
    `);
  };
  return mat;
}

export function buildPond({groundAt,meta}) {
  const group = new THREE.Group();
  group.name = 'Maggie Pond · shoreline and crossings';
  function add(mesh, name, cast=true) {
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    group.add(mesh);
    return mesh;
  }
  const noise = noiseMap();
  const lake = waterMaterial(noise,false);
  add(new THREE.Mesh(pondGeometry(groundAt,meta), lake),'Maggie Pond',false);

  // A segment frame drives the masonry courses, rails, planks and furniture.
  // Every timber or rail shares one instanced geometry and shadow pass.
  const parts = [], boards = [], glass = [];
  const up = new THREE.Vector3(0,1,0);
  function span(a,b,y,thickness,width,color,batch=parts,rise=0) {
    const dir = new THREE.Vector3(b[0]-a[0],rise,b[1]-a[1]);
    const side = dir.clone().cross(up).normalize();
    const vertical = side.clone().cross(dir).setLength(thickness);
    const matrix = new THREE.Matrix4().makeBasis(dir,vertical,side.multiplyScalar(width));
    matrix.setPosition((a[0]+b[0])*.5,y,(a[1]+b[1])*.5);
    batch.push([matrix,color]);
  }
  function post([x,z],y,h,w,color) {
    span([x-w*.5,z],[x+w*.5,z],y+h*.5,h,w,color);
  }
  function frame(a,b) {
    const len = Math.hypot(b[0]-a[0], b[1]-a[1]);
    const c = (b[0]-a[0])/len, s = (b[1]-a[1])/len;
    return {len, at:(u,v=0)=>[a[0]+u*c-v*s,a[1]+u*s+v*c]};
  }
  const iron = 0x392f29, cap = 0xc4b299, rock = 0x907d6b;
  function wall(a,b,top,railing=false,walk=0,screen=false) {
    const {at,len} = frame(a,b);
    span(at(-.09),at(len+.09),top-1.18,2.25,.49,rock);
    span(at(-.12),at(len+.12),top-.09,.18,.63,cap);
    if (walk) {
      span(at(0,-walk/2),at(len,-walk/2),top-.20,.29,walk,0x7d6857);
      const n = Math.ceil(len/.29);
      for (let i=0;i<n;i++) {
        const u = (i+.5)*len/n;
        span(at(u,-walk),at(u,-.28),top-.04,.08,len/n-.012,
          [0xb79e82,0xb19677,0xb6a084,0xa99077,0xad987d][i%5],boards);
      }
    }
    if (!railing) return;
    const n = Math.ceil(len/2.1);
    for (let i=0;i<=n;i++) post(at(i*len/n),top,1.09,.096,iron);
    span(a,b,top+1.08,.082,.116,iron);
    span(a,b,top+.22,.057,.07,iron);
    if (screen) span(a,b,top+.62,.89,.025,0xc2e6ea,glass);
    if (walk) {
      for (let i=1;i<n*8;i++) if (i%8) post(at(i*len/(n*8)),top+.23,.83,.036,iron);
    }
  }
  wall([30,-3],[34,-7],10.47,true);
  wall([34,-7],[35,-13],10.47,true);
  wall([35,-13],[33,-21],10.47,true);
  wall([33,-21],[28.6,-38],10.47,true);
  wall([33,-56],[46,-77],9.79,true,1.96);
  wall([46,-77],[62.7,-96.8],9.79,true,1.96);
  wall([62.7,-96.8],[100,-107.8],9.85,true,1.76);
  wall([100,-107.8],spillway[0],9.85,true);
  wall(spillway.at(-1),[128,-109],9.87,true);
  wall([128,-109],[129.6,-102],9.87,true);
  for (let i=1;i<spillway.length;i++) {
    const {len,at} = frame(spillway[i-1],spillway[i]);
    span(at(-.06),at(len+.06),8.23,1.28,.58,0x746856);
    span(at(-.04,-.14),at(len+.04,-.14),8.85,.085,.37,0xa7c2bd,boards);
  }
  const east = [[120.4,-45],[126,-54],[126.4,-60.5],[130.3,-64],[130.7,-88],[134.7,-92],[143.7,-92]];
  for (let i=1;i<east.length;i++) wall(east[i-1],east[i],10.47,true,0,true);
  const south = [[43,10.2],[49,7.3],[58,5.4],[63,1.6],[97.5,-44],[102,-45],[107,-51.5],[110.3,-52.2],[120.4,-45]];
  for (let i=1;i<south.length;i++) wall(south[i-1],south[i],10.46,true);

  // Timber crossing at the southwest inlet. Planks and side trusses follow
  // the slight arch visible in the survey, rather than the interpolated DEM.
  const bridge = frame([27.1,-3.85],[40.1,12.1]);
  const len = bridge.len, at = bridge.at, deck = u=>10.43+.5*Math.sin(Math.PI*u/len);
  const count = Math.ceil(len/.215);
  for (let i=0;i<count;i++) {
    const u=(i+.5)*len/count;
    span(at(u,-1.62),at(u,1.62),deck(u)-.07,.14,len/count-.008,
      [0xad8c6d,0xaf9173,0xa28467,0xb69779,0xa98a70][i%5],boards);
  }
  for (const u of [.6,len-.6]) span(at(u,-1.78),at(u,1.78),deck(u)-1.3,2.34,1.26,rock);
  for (const v of [-1.5,1.5]) {
    for (let i=0;i<=10;i++) {
      const u=i*len/10, h=deck(u);
      post(at(u,v),h-.27,1.41,.15,0x573a29);
      post(at(u,v),h+1.13,.07,.19,iron);
      if (!i) continue;
      const t=(i-1)*len/10, a=at(t,v), b=at(u,v), mid=(deck(t)+h)/2;
      const rise=h-deck(t);
      span(a,b,mid-.3,.39,.24,0x674834,parts,rise);
      span(a,b,mid+1.1,.105,.157,0x765037,parts,rise);
      span(a,b,mid+.15,.09,.11,iron,parts,rise);
      for (const delta of [-.88,.88]) span(a,b,mid+.61,.074,.068,iron,parts,rise+delta);
    }
  }

  // East pool: the pool's long side is slightly oblique to the retaining
  // wall. Keep the heated basin separate from the pond's winter ice.
  const pool = frame([137.75,-73.32],[147.55,-71.78]);
  const basin = [[0,0],[pool.len,0],[pool.len,21.08],[0,21.08]].map(([u,v])=>pool.at(u,v));
  const terrace = [[130.3,-64],[130.7,-88],[134.7,-92],[143.7,-92],
    [149.3,-86],[154,-71],[154,-66],[147,-55],[145,-50],[130,-51],[126,-54],[126.4,-60.5]];
  function plane(points,y) {
    const g = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x,z])=>new THREE.Vector2(x,-z))));
    g.rotateX(-Math.PI/2).translate(0,y,0);
    return g;
  }
  const terraceMat = pavingMaterial(0xcabbaa,9.8,1.54,1.55);
  add(new THREE.Mesh(plane(terrace,10.27),terraceMat),'Pool terrace');
  for (let i=0;i<terrace.length;i++) {
    const a=terrace[i], b=terrace[(i+1)%terrace.length];
    span(a,b,9.42,1.7,.18,rock);
    if (i>=3 && i<=7) wall(a,b,10.42,true,0,true);
  }
  const surface = plane(basin,10.315);
  surface.setAttribute('bank',new THREE.Float32BufferAttribute(new Array(surface.attributes.position.count).fill(1),1));
  add(new THREE.Mesh(surface,waterMaterial(noise,true)),'Outdoor pool',false);
  for (let i=0;i<4;i++) span(basin[i],basin[(i+1)%4],10.335,.16,.38,0xdbc8ac);
  span(pool.at(-.38,21.92),pool.at(pool.len+.35,21.92),10.38,.32,1.34,cap);
  span(pool.at(-.38,22.52),pool.at(pool.len+.35,22.52),10.67,1.11,1.05,rock);
  span(pool.at(-.42,22.52),pool.at(pool.len+.39,22.52),11.26,.11,1.13,cap);
  function lounger(point,angle) {
    const {at} = frame(point,[point[0]+Math.cos(angle),point[1]+Math.sin(angle)]);
    span(at(-.19),at(1.08),10.65,.072,.67,0xbba68b);
    span(at(-.75),at(-.19),10.92,.072,.67,0xc1ac92,parts,-.54);
    for (const u of [-.11,.94]) for (const v of [-.27,.27]) post(at(u,v),10.27,.365,.047,iron);
  }
  for (let i=0;i<10;i++) lounger([132.28,-69-i*1.15],.05);
  for (let i=0;i<6;i++) lounger([141.4+i*.99,-81.42+i*.59],2.1);
  for (let i=0;i<6;i++) lounger([150.83-i*.26,-70.76+i*1.22],3.29);
  const parasols = [[135.9,-86.5],[138.6,-86.1],[135,-83.14],[137.54,-82.69],[147.27,-79.73]];
  const umbrellas = new THREE.InstancedMesh(new THREE.ConeGeometry(1.29,.51,8),
    new THREE.MeshLambertMaterial({color:0xa23838,flatShading:true,side:THREE.DoubleSide}),parasols.length);
  parasols.forEach(([x,z],i)=>{
    umbrellas.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x,12.81,z));
    post([x,z],10.27,2.58,.063,iron);
    span([x-.5,z],[x+.5,z],11.0,.075,1,0x775b42);
  });
  add(umbrellas,'Pool parasols');
  const cube = new THREE.BoxGeometry();
  function batch(parts,name) {
    const mesh = new THREE.InstancedMesh(cube,new THREE.MeshLambertMaterial(),parts.length);
    const shade = new THREE.Color();
    parts.forEach(([m,color],i)=>{
      mesh.setMatrixAt(i,m);
      mesh.setColorAt(i,shade.set(color));
    });
    return add(mesh,name);
  }
  batch(parts,'Retaining walls, railings and bridge');
  const planks = batch(boards,'Timber decking and spillway');
  const windbreak = batch(glass,'Pool windbreak');
  windbreak.castShadow = false;
  Object.assign(windbreak.material,{transparent:true,opacity:.19,depthWrite:false});
  const innPavers = buildInnPool({add,plane,batch,span,frame,noise});
  const seasons = {summer:0x274d4b, spring:0x325758, fall:0x334f49, winter:0xd6e1e9};
  function updateSeason(season) {
    const winter = season === 'winter';
    lake.userData.ice.value = winter;
    lake.color.set(seasons[season] ?? seasons.summer);
    terraceMat.color.set(winter ? 0xd3cebf : 0xcabbaa);
    innPavers.color.set(winter ? 0xc7bcae : 0xb9977c);
    umbrellas.visible = !winter;
    const tint = new THREE.Color();
    boards.forEach(([,color],i)=>planks.setColorAt(i,tint.set(winter ? 0xd4d9da : color)));
    planks.instanceColor.needsUpdate = true;
  }
  updateSeason('summer');
  return {group,updateSeason};
}

// Orient the joints to each patio and fade them below one screen pixel.
function pavingMaterial(color,dx,dz,pitch) {
  const mat = new THREE.MeshLambertMaterial({color});
  const axis = new THREE.Vector2(dx,dz).setLength(1/pitch);
  mat.onBeforeCompile = shader=>{
    shader.uniforms.paverAxis = {value:axis};
    shader.vertexShader = 'uniform vec2 paverAxis; varying vec2 paving;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
      paving = mat2(paverAxis.x, -paverAxis.y, paverAxis.y, paverAxis.x)*position.xz;`);
    shader.fragmentShader = 'varying vec2 paving;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      vec2 fw = max(fwidth(paving), vec2(.001));
      vec2 joint = abs(fract(paving+.5)-.5)/fw;
      float grouting = (1.-smoothstep(0.,.85,min(joint.x,joint.y))) *
        (1.-smoothstep(.015,.20,max(fw.x,fw.y)));
      diffuseColor.rgb *= 1. - .12*grouting;`);
  };
  return mat;
}

// The west face of Peak 9 Inn (5732) is oblique to north. Work in a local
// frame: u towards the building, v towards the lot. NAIP 2023 and the 2025
// pass agree on the clipped SW corner and main basin. The small spa pools,
// furnishings and pergola are interpretations of the ground photographs.
function buildInnPool({add,plane,batch,span,frame,noise}) {
  const {at} = frame([-13.6,-191.2],[-3.66,-192.3]);
  const slabs = [], water = [], pieces = [];
  const iron = 0x302e2c, wood = 0x593b30, coping = 0xd7bca0;
  const upper = 14.36, lower = 13.95;
  const xy = ([u,v])=>at(u,v);
  const rect = (a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d]];
  function beam(a,b,y,h,w,color) {
    span(xy(a),xy(b),y,h,w,color,pieces);
  }
  function upright([u,v],bottom,top,w,color) {
    beam([u-w/2,v],[u+w/2,v],(bottom+top)/2,top-bottom,w,color);
  }
  function fill(list,points,y) {
    const g = plane(points.map(xy),y);
    const p = g.attributes.position;
    for (const i of g.index.array) list.push(p.getX(i),p.getY(i),p.getZ(i));
  }
  function flatMesh(list,material,name,isWater=false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(list,3));
    g.computeVertexNormals();
    if (isWater) g.setAttribute('bank',new THREE.BufferAttribute(new Float32Array(list.length/3).fill(1),1));
    const mesh = add(new THREE.Mesh(g,material),name,!isWater);
    mesh.userData.site = 'peak9pool';
  }

  // Two level terraces on the falling driveway. A single high slab would
  // hide too much of the inn's glazing at the southern end.
  fill(slabs,rect(1.25,0,12.47,9.4),upper);
  fill(slabs,[[1.25,9.4],[12.47,9.4],[12.47,24],[4.85,24],[1.25,20.35]],lower);
  for (let i=0;i<3;i++) {
    const v = 9.48+i*.31;
    beam([1.25,v],[12.47,v],14.07-i*.067,.56-i*.136,.32,i%2?0xb68d6b:0xc2a384);
  }
  const edges = [[12.38,0],[1.25,0],[1.25,9.5],[1.25,20.35],[4.85,24],[12.38,24]];
  const stone = [0x967b63,0x94745a,0xb79573,0x856b58,0xa48770,0xb89d81];
  for (let i=1; i<edges.length; i++) {
    const a = edges[i-1], b = edges[i], top = i<3 ? upper : lower;
    const side = frame(a,b);
    const n = Math.ceil(side.len/1.6);
    beam(a,b,top-.93,1.82,.26,0x775f4e);
    // Stagger the stone courses and key the foundation into the DEM.
    for (let row=0;row<6;row++) for (let k=0;k<2*n+row%2;k++) {
      const left = (k-(row%2)*.5)*side.len/(2*n);
      const right = left+side.len/(2*n);
      beam(side.at(Math.max(0,left)+.007),side.at(Math.min(side.len,right)-.007),
        top-.22-row*.25,.233,.29,stone[(k*5+row*row+i)%stone.length]);
    }
    beam(side.at(-.08),side.at(side.len+.08),top-.03,.14,.37,0xc09a77);
    for (const h of [.16,1.02,1.14]) beam(a,b,top+h,.052,.067,iron);
    for (let k=0;k<=n*9;k++) {
      const main = k%9===0;
      upright(side.at(k*side.len/(n*9)),top+(main?0:.16),top+(main?1.19:1.03),main?.071:.025,iron);
    }
  }
  function basin(points,y) {
    fill(water,points,y+.045);
    for (let i=0;i<points.length;i++) {
      const {len,at} = frame(points[i],points[(i+1)%points.length]);
      beam(at(-.075),at(len+.075),y+.065,.135,.22,coping);
      beam(at(0,.118),at(len,.118),y+.066,.058,.032,0x316567);
    }
  }
  basin([[3.34,17.62],[4.41,16.6],[9.15,16.6],[10.66,17.28],[12.31,17.28],
    [12.31,22.45],[5.68,22.45],[3.34,20.15]],lower);
  basin(rect(2.42,1.08,5.08,7.42),upper);
  basin(rect(7.51,1.23,10.5,3.83),upper);
  basin(rect(7.51,5.82,10.5,8.22),upper);
  basin(rect(2.29,10.85,4.98,14.33),lower);
  for (const u of [4.95,5.65,10.42,11.12]) {
    const v = u<6 ? 16.6 : 17.28;
    upright([u,v-.31],lower,lower+.82,.041,0xc8ced0);
    upright([u,v+.37],lower+.025,lower+.82,.041,0xc8ced0);
    beam([u,v-.31],[u,v+.37],lower+.82,.052,.054,0xc8ced0);
  }
  // Open timber pergola over the seating area, not a solid roof.
  for (const v of [8.57,14.86]) {
    for (const u of [1.62,6.64,11.83]) {
      upright([u,v],v<10?upper:lower,17.17,.15,wood);
      upright([u,v],v<10?upper:lower,(v<10?upper:lower)+.33,.22,iron);
    }
    beam([1.37,v],[12.11,v],17.13,.19,.17,wood);
  }
  for (const u of [1.62,6.64,11.83]) beam([u,8.34],[u,15.11],17.16,.13,.14,wood);
  for (let i=0;i<11;i++) {
    const u = 6.48+i*.55;
    beam([u,8.3],[u,15.16],17.29,.14,.115,0x754f3d);
  }
  for (const y of [14.32,15.87]) beam([6.64,10.42],[6.64,14.86],y,.091,.11,wood);
  for (let i=0;i<21;i++) upright([6.64,10.46+.21*i],14.29,15.87,.094,i%2?0x754b32:0x82553a);
  for (const u of [7.66,8.61,9.56,10.51]) for (const v of [10.98,13.54]) {
    const back = v<12 ? v-.35 : v+.35;
    beam([u-.39,v],[u+.39,v],lower+.22,.43,.76,0x6d4f40);
    beam([u-.4,v],[u+.4,v],lower+.45,.11,.76,0xd3b292);
    beam([u-.41,back],[u+.41,back],lower+.64,.43,.14,0xb57453);
  }
  beam([8.13,12.26],[10.06,12.26],lower+.25,.48,.78,wood);
  beam([8.09,12.26],[10.1,12.26],lower+.53,.11,.83,0x887260);

  const pavers = pavingMaterial(0xb9977c,9.94,-1.1,.74);
  const baths = waterMaterial(noise,true);
  baths.color.set(0x30b3c2);
  flatMesh(slabs,pavers,'Peak 9 pool · patio');
  flatMesh(water,baths,'Peak 9 pool · water',true);
  batch(pieces,'Peak 9 pool · pergola and stonework').userData.site='peak9pool';
  return pavers;
}
