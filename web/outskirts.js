import * as THREE from 'three';

// Display context only. See geo/structures/neighbors.py for the Summit County
// footprint query, DEM sampling, inferred roof heights and NAIP canopy mask.
export async function loadOutskirts(){
  const r=await fetch('data/site/outskirts.bin?v=6');
  if(!r.ok)throw new Error('Unable to load Peak 9 surroundings');
  return r.arrayBuffer();
}

export function buildOutskirts(input){
  const file=new DataView(input);
  const count=i=>file.getUint32(i,true);
  const flags=count(4),walls=count(8),roofs=count(12),trees=count(16);
  if(count(0)!==0x324e3950 || input.byteLength!==20+20*walls+22*roofs+10*trees)
    throw new Error('Invalid Peak 9 surroundings');
  const group=new THREE.Group(),alpha={value:1},ice={value:0};
  group.name='Context beyond the survey';
  group.userData={alpha,inferredHeights:!!(flags&1),illustrativeTrees:!!(flags&2)};
  let offset=20;
  const m=()=>file.getInt16((offset+=2)-2,true)/32;
  const byte=()=>file.getUint8(offset++);

  // The same daylight and blue distance falloff as horizon.js. Building color
  // and sun-facing shade are baked per face; only snow and haze change live.
  function material(woodland=false){
    return new THREE.ShaderMaterial({
      side:THREE.DoubleSide,transparent:true,forceSinglePass:true,depthWrite:true,
      uniforms:{alpha,ice},
      defines:woodland?{CONIFER:1}:{},
      vertexShader:`
        attribute vec4 tone;
        varying vec4 vTone;
        varying vec3 world;
        varying vec2 facade;
        varying float localY;
        void main(){
          vec4 p=vec4(position,1.);
          vTone=tone;
          facade=uv;
          localY=position.y;
          #ifdef USE_INSTANCING
            p=instanceMatrix*p;
            vTone.rgb*=instanceColor;
          #endif
          vec4 w=modelMatrix*p;
          world=w.xyz;
          gl_Position=projectionMatrix*viewMatrix*w;
        }`,
      fragmentShader:`
        uniform float ice,alpha;
        varying vec4 vTone;
        varying vec3 world;
        varying vec2 facade;
        varying float localY;
        float grain(vec2 p){
          vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
          h+=dot(h,h.yzx+33.33);
          return fract((h.x+h.y)*h.z);
        }
        void main(){
          float d=length(world-cameraPosition);
          vec3 rgb=vTone.rgb;
          float radius=max(abs(world.x),abs(world.z));
          float edge=smoothstep(354.,650.,radius);
          vec3 color;
          #ifdef CONIFER
            // Keep the nearby winter stand as dark as the survey crowns.
            // Snow catches tips rather than coating the entire stand.
            float needles=grain(floor(world.xz*1.4+localY*31.));
            rgb*=.88+.23*needles;
            rgb=mix(rgb,rgb*mix(vec3(.65,.73,.93),vec3(.91,.94,1.12),edge),ice);
            color=pow(rgb,vec3(2.2));
            color=mix(color,vec3(.55,.65,.68),ice*vTone.a*(.13+.83*edge));
          #else
            if(vTone.a<.02){
              bool lodge=vTone.a>.002 && vTone.a<.006;
              vec2 p=facade/(lodge ? vec2(4.05,3.40) : vec2(3.15,3.20));
              vec2 cell=fract(p);
              vec2 box=abs(cell-.5);
              float grainCell=grain(floor(p)+floor(localY+facade.y+.001));
              float glass=1.-smoothstep(lodge ? .37 : .22,lodge ? .445 : .34,box.x);
              glass*=1.-smoothstep(lodge ? .25 : .17,lodge ? .34 : .27,box.y);
              float fade=1.-smoothstep(.32,.72,length(fwidth(p)));
              float sill=smoothstep(.73,.84,cell.y)*(1.-smoothstep(.88,.97,cell.y));
              float reveal=1.-smoothstep(.00,.34,cell.y);
              float beam=lodge ? 1.-smoothstep(.02,.095,abs(cell.x-.5)) : 0.;
              float windowed=step(0.,facade.y)*fade;
              vec3 glassTone=mix(vec3(.075,.108,.135),vec3(.27,.35,.37),grainCell);
              rgb=mix(rgb,glassTone,glass*windowed*(lodge ? .94 : .90));
              rgb*=1.-windowed*(lodge ? .46 : .17)*(sill+.5*reveal+.72*beam);
              rgb*=.69+.31*smoothstep(.0,.76,abs(facade.y));
              if(lodge)rgb+=vec3(.074,.048,.031)*sill;
              color=pow(rgb,vec3(2.2));
            } else {
              float detail=grain(floor(world.xz*.70));
              float seam=1.-smoothstep(.02,.10,abs(fract(dot(world.xz,vec2(.24,.63)))-.5));
              rgb*=.90+detail*.20-.12*seam;
              color=pow(rgb,vec3(2.2));
              vec3 snow=vec3(.70,.76,.84)*(.37+.79*vTone.a);
              color=mix(color,snow*(.95+.08*detail),ice*.86);
            }
          #endif
          // Village views retain the local depth cue. At mountain scales use
          // the *same* atmosphere as the surrounding terrain and alpine trees:
          // a distance-scaled local fog otherwise exposes the survey rectangle.
          float townHaze=1.-exp(-max(0.,d-175.)*(.000065+.000105*edge));
          float rangeHaze=.027*(1.-exp(-max(0.,d-150.)*.00042));
          float haze=mix(townHaze,rangeHaze,smoothstep(565.,1250.,d));
          color=mix(color,mix(vec3(.23,.375,.485),vec3(.415,.53,.63),ice),haze);
          gl_FragColor=vec4(color,alpha);
          #include <colorspace_fragment>
        }`
    });
  }
  function geometry(n){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(n*3),3));
    g.setAttribute('tone',new THREE.BufferAttribute(new Uint8Array(n*4),4,true));
    g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(n*2),2));
    return g;
  }
  function attach(mesh){
    mesh.renderOrder=-1;
    mesh.raycast=()=>{};
    group.add(mesh);
  }
  const town=geometry(walls*6+roofs*3);
  let vertex=0;
  function put(x,y,z,r,g,b,snow,u=0,v=0){
    town.attributes.position.setXYZ(vertex,x,y,z);
    town.attributes.uv.setXY(vertex,u,v);
    town.attributes.tone.array.set([r,g,b,snow],vertex++*4);
  }
  for(let i=0;i<walls;i++){
    const x=m(),z=m(),X=m(),Z=m(),base=m(),top=m(),end=m(),eave=m();
    const r=byte(),g=byte(),b=byte(),style=byte();
    const width=Math.hypot(X-x,Z-z), w=width<2.5?0:width;
    put(x,base,z,r*.67,g*.67,b*.67,style,0,eave-base);
    put(x,top,z,r,g,b,style,0,eave-top);
    put(X,top,Z,r,g,b,style,w,eave-end);
    put(x,base,z,r*.67,g*.67,b*.67,style,0,eave-base);
    put(X,top,Z,r,g,b,style,w,eave-end);
    put(X,base,Z,r*.67,g*.67,b*.67,style,w,eave-base);
  }
  for(let i=0;i<roofs;i++){
    const p=offset+18,r=file.getUint8(p),g=file.getUint8(p+1),b=file.getUint8(p+2);
    const snow=file.getUint8(p+3);
    for(let j=0;j<3;j++)put(m(),m(),m(),r,g,b,snow);
    offset+=4;
  }
  const buildings=new THREE.Mesh(town,material());
  buildings.name='Context · inferred building envelopes';
  attach(buildings);

  // The same positions, sizes and tints at both levels of detail.
  function spruceShape(tiers,sides){
    const spruce=geometry(tiers.length*sides*3);
    let k=0;
    for(const [radius,base,tip] of tiers){
      for(let i=0;i<sides;i++){
        const a=2*Math.PI*i/sides+base,b=2*Math.PI*(i+1)/sides+base;
        const light=.86+.17*Math.cos((a+b)/2-.85);
        for(const [angle,rad,h] of [[a,radius,base],[b,radius,base],[0,0,tip]]){
          spruce.attributes.position.setXYZ(k,Math.cos(angle)*rad,h,Math.sin(angle)*rad);
          const f=light*(rad ? .83 : 1.19);
          spruce.attributes.tone.array.set([77*f,104*f,68*f,rad?4:54],k++*4);
        }
      }
    }
    return spruce;
  }
  const spruce=spruceShape([[1,-.10,.57],[.89,.175,.755],[.67,.40,1]],6);
  const silhouette=spruceShape([[1.12,-.10,1]],4);
  const forest=new THREE.InstancedMesh(spruce,material(true),trees);
  const matrix=new THREE.Matrix4(),tint=new THREE.Color();
  for(let i=0;i<trees;i++){
    const x=m(),y=m(),z=m(),h=byte()/10,r=byte()/50,angle=byte()*.02454,f=.82+byte()*.0014;
    const c=r*Math.cos(angle),s=r*Math.sin(angle);
    matrix.set(c,0,s,x, 0,h,0,y, -s,0,c,z, 0,0,0,1);
    forest.setMatrixAt(i,matrix);
    forest.setColorAt(i,tint.setRGB(f,f,.85*f+.14));
  }
  forest.name='Context · illustrative conifers';
  attach(forest);
  return {group,buildings,trees:forest,
    setDistant(distant){forest.geometry=distant?silhouette:spruce;},
    updateSeason(season){ice.value=season==='winter'?1:0;}
  };
}
