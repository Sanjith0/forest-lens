import * as THREE from 'three';
import {loadOutskirts,buildOutskirts} from './outskirts.js?v=6';

// The close camera sees beyond the edge of the survey. Stitch a wider,
// coarser 3DEP relief ring around the central LiDAR tile rather than extending
// the plot with repeated imagery. See geo/structures/horizon.py.
const BASE = 'data/site/';
const loadPhoto = async name=>{
  const tex=await new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(BASE+'distance-'+name+'.webp?v=4');
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  return tex;
};
export async function loadHorizon(){
  const [alt,dry,snow,neighbors]=await Promise.all([
    fetch(BASE+'ranges.bin?v=4').then(r=>{
      if(!r.ok)throw new Error('Unable to load terrain context');
      return r.arrayBuffer();
    }),loadPhoto('summer'),loadPhoto('winter'),loadOutskirts().catch(e=>{console.warn(e);return null;})
  ]);
  const heights=new Uint16Array(alt);
  if(heights.length!==4*121*176)throw new Error('Incomplete terrain context');
  return {heights,dry,snow,neighbors};
}

function surround(heights,groundAt,datum){
  const pos=[],uv=[],indices=[], hs=Math.asinh(6300/490);
  const tex=u=>.5+.5*Math.asinh(u/490)/hs;
  for(let face=0;face<4;face++) {
    const base=pos.length/3;
    // First ring: match every edge vertex of the local terrain exactly.
    // Downsample 2:1 after this first strip, never on the shared boundary.
    for(let j=0;j<=120;j++){
      const n=j?175:350;
      const radius=350*18**(j/120);
      const start=pos.length/3;
      for(let i=0;i<=n;i++){
        const a=(i*2/n-1)*radius;
        const x=[a,radius,-a,-radius][face],z=[-radius,a,radius,-a][face];
        const delta=heights[(face*121+j)*176+Math.min(175,i)]/10-datum;
        const y=j===0?groundAt(x,z):delta;
        pos.push(x,y,z);
        uv.push(tex(x),1-tex(z));
        if(!i||!j)continue;
        const b=start+i;
        if(j===1){
          const p=base+i*2;
          indices.push(p-2,p-1,b-1, p-1,b,b-1, p-1,p,b);
        }else{
          indices.push(b-177,b-176,b-1, b-176,b,b-1);
        }
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}
export function buildHorizon(input,groundAt,meta){
  const group=new THREE.Group();
  group.name='Surrounding USGS terrain';
  const alpha={value:1}, ice={value:0}, tint={value:new THREE.Color(0xd5e4e7)};
  // Keep lower-contrast surroundings distinct from the building reconstruction.
  // They fade away when the camera pulls back to see the 700 m sample boundary.
  const mat=new THREE.ShaderMaterial({
    uniforms:{alpha,ice,tint,summer:{value:input.dry},winter:{value:input.snow}},
    transparent:true,depthWrite:true,
    vertexShader:`
      varying vec3 vLocal, vNormal;
      varying vec2 tex;
      void main(){
        vec4 local=modelMatrix*vec4(position,1.);
        vLocal=local.xyz;
        vNormal=normal;
        tex=uv;
        gl_Position=projectionMatrix*viewMatrix*local;
      }`,
    fragmentShader:`
      uniform sampler2D summer,winter;
      uniform float alpha,ice;
      uniform vec3 tint;
      varying vec3 vLocal,vNormal;
      varying vec2 tex;
      void main(){
        float distanceToEye=length(vLocal-cameraPosition);
        float r=max(abs(vLocal.x),abs(vLocal.z));
        float slopeLight=dot(normalize(vNormal),normalize(vec3(.48,.70,.51)));
        vec3 c=mix(texture2D(summer,tex).rgb,texture2D(winter,tex).rgb,ice);
        c*=.58+.57*max(slopeLight,0.);
        float haze=1.-exp(-max(0.,distanceToEye-175.)*.00017);
        float edge=smoothstep(5300.,6290.,r);
        // Atmospheric scattering rises gently into the distant ridges.
        vec3 blue=mix(vec3(.23,.375,.485),vec3(.415,.53,.63),ice);
        c=mix(mix(c,blue,haze),tint,edge*.78);
        gl_FragColor=vec4(c,alpha);
        #include <colorspace_fragment>
      }`
  });
  const ground=new THREE.Mesh(surround(input.heights,groundAt,meta.zmin),mat);
  ground.renderOrder=-2;
  group.add(ground);
  const context=input.neighbors&&buildOutskirts(input.neighbors);
  if(context)group.add(context.group);
  // A camera-centred daylight gradient, rendered behind the far boundary.
  const sky=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.ShaderMaterial({
    side:THREE.BackSide,transparent:true,depthWrite:false,uniforms:{alpha,tint,ice},
    vertexShader:`
      varying vec3 dir;
      void main(){
        dir=position;
        vec4 q=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=q.xyww;
      }`,
    fragmentShader:`
      uniform vec3 tint;
      uniform float alpha,ice;
      varying vec3 dir;
      void main(){
        vec3 unit=normalize(dir);
        float y=pow(max(unit.y,0.),.65);
        vec3 deep=mix(vec3(.13,.36,.68),vec3(.126,.30,.64),ice);
        vec3 color=mix(tint,deep,clamp(y*1.38,0.,1.));
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;sky.renderOrder=-3;group.add(sky);
  return {
    group,
    updateSeason(s){
      ice.value=s==='winter'?1:0;
      context?.updateSeason(s);
      tint.value.set(s==='winter'?0xd4e6f6:0xd2e4ec);
    },
    frame(d,visible,buildings,trees){
      alpha.value=1-THREE.MathUtils.smoothstep(d,575,835);
      group.visible=visible&&alpha.value>.01;
      if(context&&group.visible){
        context.group.userData.alpha.value=alpha.value;
        context.buildings.visible=buildings;
        context.trees.visible=trees;
      }
    }
  };
}
