import * as THREE from 'three';

// Village paving, metres in the plot frame. Traced against the 2023 NAIP
// and 2025 aerials; inside corners stop at the modeled ground-level walls
// of Shavano, Peak 9 Inn, Wetterhorn and Antero (922, 5732, 7770, 5014).
const perimeter = [
  [31,-169],[36.6,-169.7],[43.8,-170.5],[43.8,-171.9],[50.5,-172.7],
  [49.3,-184],[50.7,-190],[54.6,-187],[56,-174.2],[64.8,-175.1],
  [65.7,-180],[67.3,-180],[66.5,-176.6],[75.5,-174.2],[75.6,-172.6],
  [81.4,-171.2],[82.8,-171.5],[81.5,-164],[99.6,-159.4],[98.3,-145.6],
  [96,-145.2],[84,-143.9],[83.5,-145],[78.4,-144.4],[78.5,-143.5],
  [73.6,-142.9],[73.4,-144.5],[67,-143.8],[67.1,-142.2],[64.4,-141.9],
  [65.3,-133.1],[57.7,-132.2],[59.6,-115.8],[50,-110],[40,-119],
  [35.9,-125.9],[36.5,-127.4],[35.7,-134.3],[44.3,-135.4],[45.6,-138.7],
  [44.8,-145.4],[43.5,-145.3],[43,-148.8],[44.8,-149.2],[44.2,-154.4],
  [42.3,-154.3],[40.7,-167.2],[31.6,-166]
];

function margin(x,z) {
  let d2=Infinity, inside=false;
  let [a,b]=perimeter.at(-1);
  for (const [c,d] of perimeter) {
    const dx=c-a, dz=d-b;
    const t=THREE.MathUtils.clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz),0,1);
    d2=Math.min(d2,(x-a-t*dx)**2+(z-b-t*dz)**2);
    if ((z>b)!==(z>d) && x<a+dx*(z-b)/dz) inside=!inside;
    a=c; b=d;
  }
  return (inside?1:-1)*Math.sqrt(d2);
}

// Use the terrain's NE/SW diagonal, including in the four half-size
// subtriangles. This keeps the relief and the feathered margin registered
// through the full range of vertical scales without touching the original DEM.
function pavingGeometry(groundAt,meta) {
  const step=meta.size/(meta.terrain_n-1)/2;
  const cols=1+Math.ceil(72/step), rows=1+Math.ceil(84/step);
  const positions=[], distances=[], indices=[];
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
    const x=30+i*step, z=-192+j*step;
    const y=i%2&&j%2?(groundAt(x+step,z-step)+groundAt(x-step,z+step))*.5:groundAt(x,z);
    positions.push(x,y+.047,z);
    distances.push(margin(x,z));
    if(!i||!j)continue;
    const k=j*cols+i, a=k-cols-1, b=k-1, c=k-cols;
    if(Math.max(distances[a],distances[b],distances[c])>0)indices.push(a,b,c);
    if(Math.max(distances[b],distances[k],distances[c])>0)indices.push(b,k,c);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('margin',new THREE.Float32BufferAttribute(distances,1));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function pavingMaterial() {
  const mat=new THREE.MeshLambertMaterial({transparent:true});
  const snow={value:0};
  mat.onBeforeCompile=shader=>{
    shader.uniforms.snowCover=snow;
    shader.vertexShader='attribute float margin; varying vec3 court;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
      court=vec3(position.xz,margin);`);
    shader.fragmentShader='uniform float snowCover; varying vec3 court;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
      if(court.z<=0.)discard;
      vec2 p=court.xy-vec2(61.62,-153.23);
      vec2 q=mat2(.997,.075,-.075,.997)*p;
      float r=length(p);
      float pixel=max(.012,max(fwidth(q.x),fwidth(q.y)));
      // Thin radial joints in the center roundel, a limestone perimeter
      // and the pale transverse strips visible across the square.
      float band=abs(r-5.45);
      if(r>5.45) {
        vec2 line=abs(q-vec2(4.,-7.05));
        float seam=min(line.x,line.y);
        if(q.y>0.)seam=min(seam,abs(q.y-7.05));
        if(q.x<1.)seam=min(seam,abs(q.x+13.1));
        if(q.x>3.)seam=min(seam,abs(q.x-13.15));
        if(q.y < -7.)seam=min(seam,abs(q.y+19.0));
        if(q.x>4.&&q.y< -7.05)seam=min(seam,abs(.563*q.x-.826*q.y-18.0));
        band=min(band,seam);
      }
      float stripe=1.-smoothstep(.235-pixel*.6,.235+pixel*.6,band);
      float diagonal=abs(abs(q.x)-abs(q.y))*.707;
      float crossLine=1.-smoothstep(.11-pixel*.5,.11+pixel*.5,diagonal);
      stripe=max(stripe,crossLine*.65*(1.-smoothstep(11.,13.,r)));
      vec2 brick=q/vec2(.32,.16);
      brick.x+=mod(floor(brick.y),2.)*.5;
      vec2 bed=.5-abs(fract(brick)-.5);
      float joint=1.-smoothstep(0.,.083,min(bed.x,bed.y));
      float variance=fract(52.982*fract(dot(floor(brick),vec2(.06711,.00584))))-.5;
      float detail=1.+(.18*variance-.22*joint)*(1.-smoothstep(.025,.16,pixel));
      float warmth=.926+.026*sin(.47*q.x)*cos(.27*q.y);
      if(r<5.45)warmth=1.06;
      vec3 inlay=mix(vec3(.619,.546,.459),vec3(.86,.86,.88),snowCover);
      diffuseColor.rgb=mix(diffuseColor.rgb*detail*warmth,inlay,stripe);
      diffuseColor.a*=smoothstep(0.,1.05,court.z);
    `);
  };
  return {mat,snow};
}

export function buildPlaza({groundAt,meta}) {
  const group=new THREE.Group();
  group.name='Village plaza';
  const {mat,snow}=pavingMaterial();
  const ground=new THREE.Mesh(pavingGeometry(groundAt,meta),mat);
  ground.name='Village plaza · pavers';
  ground.receiveShadow=true;
  group.add(ground);

  // Furniture is representative, not a measured fixture inventory. The lamp
  // heads are unpowered models; no extra scene lights or shadow maps.
  const pieces=[];
  function block(x,y,z,w,h,d,color,angle=0) {
    const m=new THREE.Matrix4().makeRotationY(angle);
    m.scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    pieces.push([m,color]);
  }
  const bronze=0x302d2a;
  for(const [x,z] of [[49.1,-159.45],[61,-160.4],[71.8,-161.95]]) {
    const y=groundAt(x,z);
    block(x,y+.32,z,.91,.81,.91,0x987961,.075);
    block(x,y+.77,z,1.04,.14,1.04,0xc8b8a4,.075);
    block(x,y+.99,z,.24,.34,.24,bronze);
    block(x,y+2.29,z,.103,2.56,.103,bronze);
    block(x,y+3.54,z,.32,.12,.32,bronze);
    block(x,y+3.79,z,.37,.41,.37,0xe2d8bc,.075);
    for(const k of [-.19,.19])for(const l of [-.19,.19])block(x+k,y+3.79,z+l,.042,.42,.042,bronze);
    block(x,y+4.04,z,.64,.10,.64,bronze,.075);
    block(x,y+4.13,z,.46,.095,.46,0x4d4942,.075);
  }
  for(const [x,z] of [[53.6,-153.5],[81.7,-154.3]]) {
    const y=groundAt(x,z);
    block(x,y+.24,z,.83,.49,2.7,0x59544c,.31);
    for(let i=-2;i<=2;i++)block(x+.163*i,y+.52,z-.052*i,.155,.09,2.77,0xa57b5d,.31);
  }
  const fixtures=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),pieces.length);
  const shade=new THREE.Color();
  pieces.forEach(([m,color],i)=>{
    fixtures.setMatrixAt(i,m);
    fixtures.setColorAt(i,shade.set(color));
  });
  fixtures.name='Village plaza · lamps and benches';
  fixtures.castShadow=fixtures.receiveShadow=true;
  group.add(fixtures);
  function updateSeason(s) {
    snow.value=s==='winter'?.57:0;
    mat.color.set(s==='winter'?0xcfc2b1:0xc09d7e);
  }
  updateSeason('summer');
  return {group,updateSeason};
}
