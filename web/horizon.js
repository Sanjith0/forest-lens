import * as THREE from 'three';
import {loadOutskirts,buildOutskirts} from './outskirts.js?v=range2';

// Full-resort relief from geo/structures/range.py. Local units are metres,
// +X east, +Z south. Vertical exaggeration belongs to the parent world only.
const asset=name=>'data/site/'+name+'?v=range1';
async function photo(name){
  const tex=await new THREE.TextureLoader().setCrossOrigin('anonymous')
    .loadAsync(asset('distance-'+name+'.webp'));
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  return tex;
}

export async function loadHorizon(){
  const [raw,dry,snow,neighbors]=await Promise.all([
    fetch(asset('ranges.bin')).then(r=>{
      if(!r.ok)throw new Error('Unable to load mountain terrain');
      return r.arrayBuffer();
    }),photo('summer'),photo('winter'),
    loadOutskirts().catch(e=>{console.warn(e);return null;})
  ]);
  const [magic,nx,nz,cx,cz,span,nU,nV]=new Uint32Array(raw,0,8);
  if(magic!==0x324b5242 || raw.byteLength!==32+4*(nx+nz+2*nU+2*nV+37)+2*(4*35*176+nx*nz))
    throw new Error('Incompatible mountain surface');
  let cursor=32;
  const take=(T,n)=>{
    const a=new T(raw,cursor,n);
    cursor+=a.byteLength;
    return a;
  };
  return {
    dry,snow,neighbors,cx,cz,span,
    xKnots:take(Float32Array,nU),u:take(Float32Array,nU),
    zKnots:take(Float32Array,nV),v:take(Float32Array,nV),
    xs:take(Float32Array,nx),zs:take(Float32Array,nz),radii:take(Float32Array,37),
    rings:take(Uint16Array,4*35*176),sample:take(Uint16Array,nx*nz)
  };
}

function cell(a,value){
  let i=0,j=a.length-1;
  while(j-i>1){
    const k=(i+j)>>>1;
    if(a[k]<=value)i=k; else j=k;
  }
  return i;
}
function warp(x,knots,uv){
  const i=cell(knots,x);
  return (uv[i]+(x-knots[i])/(knots[i+1]-knots[i])*(uv[i+1]-uv[i]))/4096;
}

function surface(input,groundAt,datum){
  const {cx,cz,span,xs,zs,radii,rings,sample,xKnots,zKnots,u,v}=input;
  const nx=xs.length,nz=zs.length;
  const count=nx*nz+4*(351+35*176);
  const xyz=new Float32Array(count*3),uv=new Float32Array(count*2);
  const faces=2*((nx-1)*(nz-1)-span*span)+4*(350+70*175+span);
  const indices=new Uint32Array(faces*3);
  const strips=[];
  let id=0,t=0;
  function add(x,y,z){
    xyz[id*3]=x; xyz[id*3+1]=y; xyz[id*3+2]=z;
    uv[id*2]=warp(x,xKnots,u); uv[id*2+1]=1-warp(z,zKnots,v);
    return id++;
  }
  function triangle(a,b,c){
    indices[t++]=a; indices[t++]=b; indices[t++]=c;
  }
  // 19–20 m across the ski terrain, gradually coarser in distant context.
  // The opening is a real mesh boundary, not a second surface over the town.
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const k=add(xs[i],sample[j*nx+i]*.1-datum,zs[j]);
    if(!i||!j||(i>cx&&i<=cx+span&&j>cz&&j<=cz+span))continue;
    triangle(k-nx-1,k-1,k-nx);
    triangle(k-nx,k-1,k);
  }

  // Join successive square contours with a monotone triangle strip. The
  // first 35 panels reproduce the previous LiDAR → 3DEP mesh, so all close
  // context remains registered. The last strip shares the outer grid IDs.
  // Each pair in 'links' is a bridge between rows. Its projected position at
  // a given radius is used by the height sampler to locate the exact face.
  for(let face=0;face<4;face++){
    const panels=[];
    let prev;
    const coord=face%2===0?0:2;
    const sign=face<2?1:-1;
    for(let j=0;j<=36;j++){
      const n=j===0?350:j===36?span:175;
      const radius=radii[j];
      const current=new Uint32Array(n+1);
      for(let i=0;i<=n;i++){
        if(j===36){
          const col=cx+[i,span,span-i,0][face],row=cz+[0,i,span,span-i][face];
          current[i]=row*nx+col;
        }else{
          const a=radius*(i*2/n-1);
          const x=face%2 ? sign*radius : sign*a;
          const z=face%2 ? sign*a : -sign*radius;
          const y=j===0?groundAt(x,z):rings[(face*35+j-1)*176+i]*.1-datum;
          current[i]=add(x,y,z);
        }
      }
      if(j>0){
        const m=prev.length-1;
        const links=new Uint32Array(2*(m+n+1));
        let a=0,b=0;
        for(let k=0;k<=m+n;k++){
          links[2*k]=prev[a]*3;
          links[2*k+1]=current[b]*3;
          if(k===m+n)break;
          if((a+.5)*n<=(b+.5)*m){
            triangle(prev[a],prev[a+1],current[b]); a++;
          }else{
            triangle(prev[a],current[b+1],current[b]); b++;
          }
        }
        panels.push({links,coord,sign});
      }
      prev=current;
    }
    strips.push(panels);
  }
  if(t!==indices.length||id!==count)throw new Error('Incomplete mountain mesh');
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  // Same triangles used for the GPU and CPU: NOT bilinear DEM interpolation.
  // The measured 700 m plot keeps its own groundAt convention. Clamp queries
  // beyond the supplied mosaic instead of extrapolating an infinite slope.
  function heightAt(x,z){
    const radius=Math.max(Math.abs(x),Math.abs(z));
    if(radius<=350)return groundAt(x,z);
    if(radius>=radii[36]){
      const i=cell(xs,x),j=cell(zs,z);
      const fx=Math.max(0,Math.min(1,(x-xs[i])/(xs[i+1]-xs[i])));
      const fz=Math.max(0,Math.min(1,(z-zs[j])/(zs[j+1]-zs[j])));
      const a=3*(j*nx+i)+1,b=a+3,c=a+3*nx,d=c+3;
      return fx+fz<=1
        ? xyz[a]+fx*(xyz[b]-xyz[a])+fz*(xyz[c]-xyz[a])
        : xyz[d]+(1-fx)*(xyz[c]-xyz[d])+(1-fz)*(xyz[b]-xyz[d]);
    }
    const f=Math.abs(x)>Math.abs(z)?(x>0?1:3):(z>0?2:0);
    const j=cell(radii,radius);
    const {links,coord,sign}=strips[f][j];
    const along=sign*(coord?z:x);
    const w=(radius-radii[j])/(radii[j+1]-radii[j]);
    let lo=0,hi=(links.length>>1)-1,left=-radius,right=radius;
    while(hi-lo>1){
      const k=(lo+hi)>>>1;
      const p=sign*((1-w)*xyz[links[k*2]+coord]+w*xyz[links[k*2+1]+coord]);
      if(p<=along){left=p;lo=k;}else{right=p;hi=k;}
    }
    const yl=(1-w)*xyz[links[lo*2]+1]+w*xyz[links[lo*2+1]+1];
    const yr=(1-w)*xyz[links[hi*2]+1]+w*xyz[links[hi*2+1]+1];
    return right>left?yl+(yr-yl)*(along-left)/(right-left):yl;
  }
  return {geometry,heightAt};
}

// The far boundary matches the exact gradient behind it from every camera
// direction, even when the terrain is viewed vertically or exaggerated.
const daylight=`
  uniform float ice;
  vec3 atmosphere(vec3 ray){
    float up=pow(max(normalize(ray).y,0.),.65);
    vec3 low=mix(vec3(.645,.757,.814),vec3(.659,.791,.918),ice);
    vec3 high=mix(vec3(.13,.36,.68),vec3(.126,.30,.64),ice);
    return mix(low,high,clamp(up*1.38,0.,1.));
  }
`;
export function buildHorizon(input,groundAt,meta){
  const group=new THREE.Group();
  group.name='Breckenridge · continuous USGS terrain';
  const {geometry,heightAt}=surface(input,groundAt,meta.zmin);
  const ice={value:0};
  const mat=new THREE.ShaderMaterial({
    uniforms:{ice,summer:{value:input.dry},winter:{value:input.snow}},
    vertexShader:`
      varying vec3 vWorld,vNormal;
      varying float elevation;
      varying vec2 tex;
      void main(){
        vec4 w=modelMatrix*vec4(position,1.);
        vWorld=w.xyz;
        vNormal=normal;
        elevation=position.y;
        tex=uv;
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader:daylight+`
      uniform sampler2D summer,winter;
      varying vec3 vWorld,vNormal;
      varying float elevation;
      varying vec2 tex;
      void main(){
        vec3 ray=vWorld-cameraPosition;
        float d=length(ray);
        vec3 n=normalize(vNormal);
        // Slightly favour a finer mip when looking along the piste. Above
        // treeline retain small ridges from the source, not procedural noise.
        float bias=-.40*smoothstep(650.,2800.,d);
        vec3 c=ice>.5 ? texture2D(winter,tex,bias).rgb : texture2D(summer,tex,bias).rgb;
        float alpine=ice*smoothstep(510.,790.,elevation);
        if(ice>.5){
          vec3 coarse=texture2D(winter,tex,1.45).rgb;
          vec3 relief=clamp(c-coarse,vec3(-.17),vec3(.17));
          c=max(c+relief*alpine*.42,vec3(0.));
        }
        // Match the town's original daylight. High-frequency self-shadow
        // and crest relief have already been baked into the alpine texture.
        float r=max(abs(vWorld.x),abs(vWorld.z));
        float light=max(0.,dot(n,normalize(vec3(.48,.70,.51))));
        float ridge=max(0.,dot(n,normalize(vec3(.26,.65,.74))));
        float side=max(0.,dot(n,normalize(vec3(.20,.55,.81))));
        float slopes=mix(.74+.39*ridge,.605+.51*side,alpine*.78);
        c*=mix(.58+.57*light,slopes,smoothstep(900.,1500.,r));
        float haze=.027*(1.-exp(-max(0.,d-150.)*.00042));
        c=mix(c,mix(vec3(.23,.375,.485),vec3(.415,.53,.63),ice),haze);
        // Rounded fading perimeter, anchored to genuine mosaic bounds.
        vec2 a=abs((vWorld.xz-vec2(-1712.,36.))/8188.);
        float edge=pow(pow(a.x,6.)+pow(a.y,6.),1./6.);
        float mist=smoothstep(.73,.998,edge);
        gl_FragColor=vec4(mix(c,atmosphere(ray),mist),1.);
        #include <colorspace_fragment>
      }`
  });
  const ground=new THREE.Mesh(geometry,mat);
  ground.name='Tenmile Range · 3DEP mesh';
  ground.renderOrder=-2;
  group.add(ground);
  const context=input.neighbors&&buildOutskirts(input.neighbors);
  if(context)group.add(context.group);
  const sky=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms:{ice},
    vertexShader:`
      varying vec3 dir;
      void main(){
        dir=position;
        vec4 q=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=q.xyww;
      }`,
    fragmentShader:daylight+`
      varying vec3 dir;
      void main(){
        gl_FragColor=vec4(atmosphere(dir),1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;
  // Test the depth left by the mountains before shading the visible sky.
  sky.renderOrder=1;
  sky.raycast=()=>{};
  group.add(sky);
  return {
    group,ground,heightAt,
    updateSeason(s){
      ice.value=s==='winter'?1:0;
      context?.updateSeason(s);
    },
    frame(distant,visible,buildings,trees){
      group.visible=!!visible;
      if(context){
        context.buildings.visible=!!buildings;
        context.trees.visible=!!trees;
        context.setDistant(distant);
      }
    }
  };
}
