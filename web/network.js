import * as THREE from 'three';
import {color,level,clamp,servesPeak} from './common.js';
import {behindTerrain} from './mountain.js?v=7';

// A screen-space ink layer on the real 3D paths keeps a narrow trail
// readable from the next ridgeline and on high-density phone displays.
const featured=[
  'Silverthorne','Quicksilver SuperChair','Imperial SuperChair','Bliss','Falcon SuperChair',
  'Monte Cristo','BreckConnect Gondola','Colorado SuperChair','Centennial','Columbia','Pioneer',
  'Kensho SuperChair','Peak 8 SuperConnect','Upper Lehman','Crescendo','Reverie','Sawmill',
  'Beaver Run SuperChair','The Burn','Independence SuperChair','Red Rover','Imperial Bowl',
  'Lower 4 O\'Clock','Mercury SuperChair','Zendo Chair','Freedom SuperChair','Crystal',
];
const dash={DoubleBlack:[4,2.8],Extreme:[6,2.3,1,2.3],hike:[1,3.6]};
const within=(x,y,[l,t,r,b])=>x>=l&&x<=r&&y>=t&&y<=b;
function distance2(x,y,line) {
  let min=Infinity;
  for(let i=2;i<line.length;i+=2){
    const a=line[i-2],b=line[i-1],dx=line[i]-a,dy=line[i+1]-b;
    const k=clamp(((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1),0,1);
    min=Math.min(min,(a+k*dx-x)**2+(b+k*dy-y)**2);
  }
  return min;
}

export function buildNetwork(cv,mountain,structures) {
  const g=cv.getContext('2d');
  const projection=new THREE.Matrix4(), pt=new THREE.Vector3();
  const frustum=new THREE.Frustum(), scaleY=new THREE.Matrix4();
  let items=[],labels=[];
  function pick(x,y,r=6){
    const hit=labels.find(o=>within(x,y,o.bounds));
    if(hit)return hit.f;
    let best=null,d2=r*r;
    for(const item of items){
      const [l,t,right,b]=item.box;
      if(x<l-r||x>right+r||y<t-r||y>b+r)continue;
      for(const path of item.segments){
        const ds=distance2(x,y,path);
        if(ds<=d2){best=item.f;d2=ds;}
      }
    }
    if(best)return best;
    // Only closed, fully visible outlines have a selectable interior.
    for(const item of items)if(item.closed&&g.isPointInPath(item.area,x*g.getTransform().a,y*g.getTransform().d))return item.f;
    return null;
  }

  function paint({camera,exag,distance,ids,view,blocked,names,w,h,dpr,enabled}){
    labels=[];items=[];cv.hidden=!enabled;
    if(!enabled)return;
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){
      cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);
    }
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w+1,h+1);
    g.lineJoin=g.lineCap='round';
    const peak=view?.startsWith('peak')?+view.slice(4):0;
    const eye=camera.position;
    const mobile=w<610,focused=ids.length>0;
    const close=distance<400, town=close&&structures.group.visible&&Math.max(Math.abs(eye.x),Math.abs(eye.z))<350;
    const roofOrigin=[eye.x,eye.y/exag,eye.z];
    const ink=clamp(2.85-Math.log2(Math.max(1,distance/900))*.43,1.32,2.85)*(mobile?.84:1);
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(scaleY.makeScale(1,exag,1));
    frustum.setFromProjectionMatrix(projection);
    for(const e of mountain.entries){
      if(!frustum.intersectsBox(e.bounds))continue;
      const f=e.f,lift=f.kind==='lift',hi=ids.includes(f.id);
      const small=f.type==='conveyor'||f.length<170&&lift;
      const path=new Path2D(),area=new Path2D(),segments=[],ends=[];
      let closed=false,total=0,largest=0,anchor=null;
      const box=[Infinity,Infinity,-Infinity,-Infinity];
      function trace(points,ring){
        let stroke=null,length=0,complete=true;
        const write=ring?area:path;
        let sx=-Infinity,sy=-Infinity;
        for(let i=0;i<points.length;i++){
          const p=points[i];
          pt.copy(p).applyMatrix4(projection);
          const x=(1+pt.x)*w*.5,y=(1-pt.y)*h*.5;
          const end=i===0||i===points.length-1;
          if(!end&&stroke&&(sx-x)**2+(sy-y)**2<2.1)continue;
          // Do not create a chord across a horizon, the near plane, or
          // the gap between any two separately mapped pieces of a run.
          if(!(pt.z>=-1&&pt.z<=1&&x>=-85&&x<=w+85&&y>=-85&&y<=h+85)||
             behindTerrain(p,eye,exag,mountain.heightAt)||
             (town&&structures.occluded(roofOrigin,pt.set(p.x,p.y*exag,p.z),exag))){
            stroke=null;complete=false;continue;
          }
          if(stroke){
            const delta=Math.hypot(x-sx,y-sy);
            length+=delta;total+=delta;
            write.lineTo(x,y);
          }else{
            stroke=[];segments.push(stroke);length=0;write.moveTo(x,y);
          }
          stroke.push(x,y);
          sx=x;sy=y;
          if(length>largest){largest=length;anchor=stroke;}
          if(end&&!ring&&(lift||hi))ends.push([x,y]);
          box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
          box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
        }
        if(complete&&ring){write.closePath();closed=true;}
      }
      for(const line of e.lines)trace(line,false);
      for(const ring of e.rings)trace(ring,true);
      if(!anchor||total<.4)continue;
      const otherPeak=peak&&!servesPeak(f,peak);
      const alpha=hi?1:focused?.19:otherPeak?.42:small?.73:.94;
      const size=hi?(mobile?3.7:4.6):(ink+(lift?.46:0))*(small?.73:1);
      const idx=featured.indexOf(f.name);
      const priority=(hi?300:0)+(otherPeak?-120:0)+(idx<0?0:100-idx*2.6)+Math.min(largest*.08,48);
      items.push({f,path,area,closed,segments,box,ends,largest,anchor,alpha,size,priority,hi,lift});
    }
    const stroke=(path,width,tint,pattern=[])=>{
      g.setLineDash(pattern);g.strokeStyle=tint;g.lineWidth=width;g.stroke(path);
    };
    // Print outlines below tracks. An area has no fabricated centerline.
    // Stagger the casings so connected portions of one run read as one.
    for(const hi of [false,true]){
      const pass=items.filter(e=>e.hi===hi);
      for(const e of pass)if(e.f.polygons.length){
        if(e.closed){
          g.globalAlpha=e.alpha*(hi?.23:.065);g.fillStyle=color(e.f);g.fill(e.area);
        }
        g.globalAlpha=e.alpha*(hi?.95:.62);
        stroke(e.area,e.size+1.1,'#ffffffbc',[4,3.5]);
        stroke(e.area,e.size*.82,color(e.f),[4,3.5]);
      }
      for(const lift of [false,true]){
        const part=pass.filter(e=>e.lift===lift&&e.f.lines.length);
        for(const e of part){
          if(hi){g.globalAlpha=.31;stroke(e.path,e.size+5.5,'#162621');}
          g.globalAlpha=e.alpha*(hi?.98:.78);
          stroke(e.path,e.size+(hi?3:1.62),'#fff');
        }
        for(const e of part){
          g.globalAlpha=e.alpha;
          stroke(e.path,e.size,color(e.f),dash[level(e.f)]);
        }
        g.setLineDash([]);
        for(const e of part)if(e.largest>18||hi)for(const [x,y] of e.ends){
          g.globalAlpha=e.alpha;g.beginPath();
          g.arc(x,y,hi?5:e.size+1,0,Math.PI*2);
          g.fillStyle=color(e.f);g.fill();g.strokeStyle='#fff';g.lineWidth=hi?2:1.2;g.stroke();
        }
      }
    }
    g.setLineDash([]);g.globalAlpha=1;
    if(!names)return;
    const limit=focused?ids.length:Math.min(close?3:10,Math.max(3,Math.round(w*h/(mobile?66000:94000))));
    g.textAlign='center';g.textBaseline='middle';
    const occupied=[...blocked];
    for(const item of [...items].sort((a,b)=>b.priority-a.priority)){
      const {f,largest,anchor,hi,lift}=item;
      if(labels.length>=limit)break;
      if(!hi&&(focused||largest<76||peak&&!servesPeak(f,peak)))continue;
      const name=f.name.replace(' SuperChair','');
      g.font=(hi?'600 ':'500 ')+(hi?13:mobile?11:12)+'px Switzer,system-ui,sans-serif';
      const width=g.measureText(name).width+23,hh=hi?13:11;
      const gap=mobile?13:width*.26;
      for(const fraction of [.5,.34,.67,.2,.8,.093,.91]){
        const i=2*Math.round((anchor.length/2-1)*fraction);
        const x=anchor[i],y=anchor[i+1]-hh-4;
        const l=x-width*.5,r=l+width,t=y-hh,b=y+hh;
        if(l<12||r>w-12||t<12||b>h-41||occupied.some(([a,c,d,e])=>a<r+4&&d>l-4&&c<b+5&&e>t-4))continue;
        const bright=hi&&!lift;
        g.beginPath();g.roundRect(l,t,width,2*hh,5);
        g.fillStyle=bright?'#fffffffb':'#112723ef';g.fill();
        g.lineWidth=hi?1.5:1;g.strokeStyle=hi?color(f):'#ffffff5f';g.stroke();
        g.fillStyle=bright?'#13251f':'#fff';g.fillText(name,x+4,y+.3);
        g.beginPath();g.arc(l+8,y,3.3,0,2*Math.PI);
        g.fillStyle=color(f);g.fill();g.strokeStyle='#ffffffd0';g.lineWidth=.9;g.stroke();
        labels.push({f,bounds:[l,t,r,b]});
        occupied.push([l-gap,t-24,r+gap,b+24]);break;
      }
    }
  }
  return {paint,pick,get items(){return items;},get labels(){return labels;}};
}
