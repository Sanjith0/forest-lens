import * as THREE from 'three';

// Display only. geo/structures/alpine.py samples vegetation patches, not
// individual observations. Nothing here participates in picks or counts.
export async function loadAlpine(){
  const r=await fetch('data/site/alpine.bin?v=1');
  if(!r.ok)throw new Error('Unable to load mountain forest');
  return r.arrayBuffer();
}

const NEAR=360;

function foliage(range,ice,tint){
  return new THREE.ShaderMaterial({
    uniforms:{range:{value:range},nearLimit:{value:NEAR},ice,tint},
    side:THREE.DoubleSide,
    vertexShader:`
      uniform float range,nearLimit,ice;
      uniform vec3 tint;
      attribute vec4 stem;
      attribute vec4 crown;
      varying vec3 colorLinear;
      void main(){
        vec3 root=stem.xyz/vec3(5.,16.,5.);
        vec3 base=(modelMatrix*vec4(root,1.)).xyz;
        float d=distance(cameraPosition,base);
        // Continuous per-stem thinning within the conservative CPU prefix.
        // Use actual camera distance, never distance to the look-at point.
        float k=d/range;
        float limit=1.24/(1.+k*k)*(1.-smoothstep(3150.,5400.,d));
        float rank=crown.w/32767.;
        bool silhouette=position.z>1.5;
        if(rank>=limit || (silhouette ? d<=nearLimit*.6 : d>=nearLimit)){
          gl_Position=vec4(2.,2.,2.,1.);
          colorLinear=vec3(0.);
          return;
        }
        float grow=smoothstep(0.,.13,1.-rank/limit);
        float blend=smoothstep(nearLimit*.6,nearLimit,d);
        float farView=smoothstep(340.,2650.,d);
        vec2 ray;
        float tip,light;
        float h=.1*stem.w*grow*(1.+.22*farView);
        if(silhouette){
          // One axial triangle, not a cross. Lift the tip away from the
          // camera on steep views so the crown still reads from above.
          vec2 right=vec2(viewMatrix[0].x,viewMatrix[2].x);
          float r=length(crown.xy)/1024.*(1.+.37*farView)*grow;
          tip=position.y;
          float lean=smoothstep(.48,.97,(cameraPosition.y-base.y)/max(d,1.));
          ray=right*(position.x*r)+vec2(right.y,-right.x)*(tip-.32)*lean*r*1.72;
          light=.86+.12*position.x;
          ray*=blend;
          h*=blend;
        }else{
          ray=mat2(crown.xy,vec2(-crown.y,crown.x))*position.xz/1024.;
          light=.86+.19*dot(ray,vec2(.68,.74))/max(.1,length(ray));
          tip=1.-step(.01,length(position.xz));
          ray*=grow*(1.-smoothstep(.64,1.,blend));
          h*=1.-smoothstep(.64,1.,blend);
        }
        vec3 p=root+vec3(ray.x,position.y*h,ray.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);

        // Same palette as the surrounding Peak 9 stand. Snow accumulates
        // on the upper branches; retain cool shadows in the winter forest.
        float brightness=(crown.z/1024.)*light*mix(.83,1.18,tip);
        vec3 rgb=vec3(77.,104.,68.)/255.*tint*brightness;
        vec3 shaded=pow(rgb,vec3(2.2));
        shaded=mix(shaded,vec3(.55,.65,.68),ice*mix(.014,.196,tip));
        float haze=.027*(1.-exp(-max(0.,d-150.)*.00042));
        colorLinear=mix(shaded,mix(vec3(.23,.375,.485),vec3(.415,.53,.63),ice),haze);
      }`,
    fragmentShader:`
      varying vec3 colorLinear;
      void main(){
        gl_FragColor=vec4(colorLinear,1.);
        #include <colorspace_fragment>
      }`
  });
}

// The initial three indices form the distant silhouette. Near tiles also
// draw the two 3D whorls, with an overlapping transition per individual tree.
function whorls(){
  const pos=[-1,0,2, 1,0,2, 0,1,2],indices=[0,1,2];
  for(const [r,b,t,angle] of [[1,-.11,.69,0],[.78,.29,1,Math.PI/4]]){
    const j=pos.length/3;
    pos.push(0,t,0);
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2+angle;
      pos.push(Math.cos(a)*r,b,Math.sin(a)*r);
      indices.push(j,j+1+(i+1)%4,j+1+i);
    }
  }
  return {
    position:new THREE.Float32BufferAttribute(pos,3),
    index:new THREE.Uint16BufferAttribute(indices,1)
  };
}

export function buildAlpine(input,heightAt){
  const file=new DataView(input);
  const read=i=>file.getUint32(i,true);
  const n=read(4),total=read(8),wide=read(12);
  if(read(0)!==0x31504c41 || wide>n || input.byteLength!==16+4*n+6*total)
    throw new Error('Invalid mountain forest');
  const group=new THREE.Group(),tiles=[];
  group.name='Mountain forest · illustrative tree cover';
  const mobile=globalThis.matchMedia?.('(pointer: coarse)').matches ||
    (globalThis.navigator?.hardwareConcurrency || 8)<=4;
  const range=mobile?925:1320;
  const tint={value:new THREE.Vector3(1,1,1)},ice={value:0};
  const material=foliage(range,ice,tint),shape=whorls();
  const point=new THREE.Vector3();
  const view=new THREE.Matrix4(),frustum=new THREE.Frustum(),scale=new THREE.Vector3(1,1,1);
  let offset=16+4*n;
  for(let tile=0;tile<n;tile++){
    const count=read(16+4*tile);
    if(!count || offset+count*6>input.byteLength)throw new Error('Invalid forest tile');
    const low=tile<wide ? 0 : .05,span=tile<wide ? .05 : .95;
    const g=new THREE.InstancedBufferGeometry(),box=new THREE.Box3();
    // 16 bytes per tree on the GPU. Ground contact follows the exact
    // stitched terrain triangles, including during vertical exaggeration.
    const a=new Int16Array(8*count);
    for(let i=0,j=0;i<count;i++,offset+=6){
      const x=file.getInt16(offset,true),z=file.getInt16(offset+2,true);
      const h=file.getUint8(offset+4),s=file.getUint8(offset+5);
      const y=heightAt(x/5,z/5);
      box.expandByPoint(point.set(x/5,y,z/5));
      const angle=s*(Math.PI/128);
      const radius=1024*Math.min(3.5,h*(.0165+.000039*((s*67)&255)));
      a[j++]=x;
      a[j++]=Math.round(y*16);
      a[j++]=z;
      a[j++]=h;
      a[j++]=Math.round(radius*Math.cos(angle));
      a[j++]=Math.round(radius*Math.sin(angle));
      a[j++]=840+(((s*103)&255)*1.44);
      a[j++]=Math.ceil(32767*(low+(i+.5)*span/count));
    }
    const data=new THREE.InstancedInterleavedBuffer(a,8);
    g.setAttribute('position',shape.position);
    g.setIndex(shape.index);
    g.setAttribute('stem',new THREE.InterleavedBufferAttribute(data,4,0));
    g.setAttribute('crown',new THREE.InterleavedBufferAttribute(data,4,4));
    box.min.addScalar(-8);
    box.max.add(point.set(8,26,8));
    g.boundingBox=box;
    g.instanceCount=0;
    const mesh=new THREE.Mesh(g,material);
    mesh.frustumCulled=false; // frame checks tighter tile boxes, not bounding spheres
    mesh.raycast=()=>{};
    mesh.visible=false;
    group.add(mesh);
    tiles.push({mesh,count,low,span,min:box.min,max:box.max});
  }
  if(offset!==input.byteLength)throw new Error('Incomplete forest tiles');
  return {
    group,
    updateSeason(season){
      ice.value=season==='winter'?1:0;
      if(ice.value)tint.value.set(.91,.94,1.12);
      else if(season==='fall')tint.value.set(1.10,1,.92);
      else if(season==='spring')tint.value.set(1.03,1.06,1.02);
      else tint.value.set(1,1,1);
    },
    frame(camera,target,exag=1){
      if(!group.visible)return;
      const {x,y,z}=camera.position;
      // Test the unscaled bounds against the camera's local-space frustum.
      // No per-tree matrix updates, sorting or uploads.
      camera.updateMatrixWorld();
      scale.y=exag;
      view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).scale(scale);
      frustum.setFromProjectionMatrix(view);
      for(const {mesh,count,low,span,min,max} of tiles){
        if(!frustum.intersectsBox(mesh.geometry.boundingBox)){
          mesh.visible=false;
          continue;
        }
        const dx=Math.max(0,min.x-x,x-max.x);
        const dy=Math.max(0,min.y*exag-y,y-max.y*exag);
        const dz=Math.max(0,min.z-z,z-max.z);
        const d2=dx*dx+dy*dy+dz*dz;
        const limit=1.24/(1+d2/(range*range))*
          (1-THREE.MathUtils.smoothstep(Math.sqrt(d2),3150,5400));
        const instances=Math.ceil(count*Math.min(1,Math.max(0,(limit-low)/span)));
        mesh.visible=instances>0;
        mesh.geometry.instanceCount=instances;
        mesh.geometry.setDrawRange(0,d2<NEAR*NEAR ? shape.index.count : 3);
      }
    }
  };
}
