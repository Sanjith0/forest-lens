import * as THREE from 'three';
import {densify, mapped} from './common.js';

// Test the sightline before labelling or inking a sample. March in larger
// strides where there is a lot of sky between the ray and the terrain.
// In particular, the backs of bowls must not show through the front ridge.
export function behindTerrain(point,eye,exag,heightAt){
  const dx=eye.x-point.x,dz=eye.z-point.z,dy=eye.y/exag-point.y;
  const length=Math.sqrt(dx*dx+dz*dz);
  if(length<5||dy>length*1.25)return false;
  for(let d=Math.min(16,length*.33),i=0;d<length-2&&i<54;i++){
    const t=d/length,y=point.y+dy*t;
    if(y>1430&&dy>0)break;
    const gap=y-heightAt(point.x+t*dx,point.z+t*dz);
    if(gap< -1.4)return true;
    d+=Math.max(12,d*.07,gap*.92);
  }
  return false;
}

// The mountain and the village share one UTM origin. Source elevations are
// not cable heights and can differ from the ground model by several metres.
// Use the rendered ground at every sample, including both sides of a seam.
export function buildMountain({features, projection, meta}, heightAt) {
  const east=meta.origin_utm[0]+meta.size/2, north=meta.origin_utm[1]+meta.size/2;
  function position([e,n],offset=0) {
    const x=e-east,z=north-n;
    return new THREE.Vector3(x,heightAt(x,z)+offset,z);
  }
  const summits=Object.entries(projection.peaks).map(([key,p])=>({peak:+key,point:position(p)}));
  const entries=features.filter(mapped).map(f=>{
    const project=path=>densify(path,8).map(pt=>position(pt,.85));
    const lines=f.lines.map(project), rings=f.polygons.map(project);
    const points=[...lines,...rings].flat();
    const bounds=new THREE.Box3().setFromPoints(points);
    return {f,lines,rings,points,bounds};
  });
  const byId=new Map(entries.map(e=>[e.f.id,e]));
  const byName=new Map(entries.map(e=>[e.f.name,e]));
  const all=entries.flatMap(e=>e.points).concat(summits.map(s=>s.point));
  // A shared lift can serve another mountain, but should not pull that
  // mountain's ski runs to one end of the frame (e.g. the town gondola).
  const runs=new Map(summits.map(({peak})=>[peak,entries
    .filter(e=>e.f.peak===peak).flatMap(e=>e.points)]));

  function pose(camera,view,ids,exag,width,height,steeper=0,safe=false) {
    const top=view==='top', peak=Number(view?.replace('peak',''));
    const points=ids.length?ids.flatMap(id=>byId.get(id).points):runs.get(peak)||all;
    const portrait=camera.aspect<.94;
    let azimuth=-.29, pitch=.49;
    if(top){
      azimuth=Math.PI/2;
      pitch=Math.PI/2-.0001;
    }else if(ids.length){
      // Find the main axis of this particular set of paths. Choose a
      // three-quarter view on wide screens and look uphill on phones.
      const c=new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
      let xx=0,xz=0,zz=0;
      for(const p of points){
        xx+=(p.x-c.x)**2;zz+=(p.z-c.z)**2;xz+=(p.x-c.x)*(p.z-c.z);
      }
      const angle=Math.atan2(2*xz,xx-zz)/2;
      azimuth=angle-(angle>0?1:-1)*(portrait?.19:.72);
      pitch=.56;
    }else if(runs.has(peak)){
      azimuth=({10:-.07,9:-.21,8:.25,7:.45,6:-.42})[peak];
      pitch=.51;
    }
    // Preserve a useful line of sight when the user stretches the terrain.
    if(!top)pitch+=Math.min(.31,(exag-1)*.16);
    pitch=Math.max(steeper,pitch);
    const cos=Math.cos(azimuth),sin=Math.sin(azimuth),flat=Math.cos(pitch);
    const back=new THREE.Vector3(flat*cos,Math.sin(pitch),flat*sin);
    const right=new THREE.Vector3(sin,0,-cos);
    const up=new THREE.Vector3().crossVectors(back,right);
    const tanY=Math.tan(camera.fov*Math.PI/360),tanX=tanY*camera.aspect;
    const compact=width<540;
    const spaceX=Math.min(.24,(compact?(safe?58:34):72)/width);
    const padTop=Math.min(.265,(ids.length?84:width<620?103:125)/height);
    const keyHeight=compact?108:height<550?128:202;
    const padBottom=Math.min(.38,(ids.length?132:safe||compact?keyHeight:85)/height);
    const sx=tanX*(1-2*spaceX), syTop=tanY*(1-2*padTop), syBot=tanY*(1-2*padBottom);
    // Solve the four perspective frustum inequalities in camera space.
    // Unlike fitting a sphere, this keeps both terminals visible even
    // when one is much nearer to the camera or the viewport is very tall.
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,maxD=-Infinity;
    const pt=new THREE.Vector3();
    for(const p of points){
      pt.set(p.x,p.y*exag,p.z);
      const x=right.dot(pt),y=up.dot(pt),d=back.dot(pt);
      minX=Math.min(minX,x-d*sx);maxX=Math.max(maxX,x+d*sx);
      minY=Math.min(minY,y-d*syBot);maxY=Math.max(maxY,y+d*syTop);
      maxD=Math.max(maxD,d);
    }
    const depth=Math.max(maxD+85,(maxX-minX)/(2*sx),(maxY-minY)/(syBot+syTop));
    const p=back.clone().multiplyScalar(depth)
      .addScaledVector(right,(maxX+minX)*.5)
      .addScaledVector(up,(maxY+minY+(syBot-syTop)*depth)*.5);
    // Keep the tightest useful fit. Move the key into a clear corner when
    // one is available; reserve a strip only if both contain a route. On
    // phones the zoom buttons can also overlap the top of a diagonal run.
    let lowerLeft=false,lowerRight=false;
    if(!ids.length||compact&&!safe)for(const point of points){
      pt.set(point.x,point.y*exag,point.z).sub(p);
      const scale=-height/(2*tanY*back.dot(pt));
      const x=width*.5+scale*right.dot(pt),y=height*.5-scale*up.dot(pt);
      if(!ids.length&&y>height-keyHeight){
        if(x<260)lowerLeft=true;
        if(x>width-260)lowerRight=true;
      }
      if(!safe&&((compact&&x>width-57&&y<160)||(lowerLeft&&lowerRight))){
        return pose(camera,view,ids,exag,width,height,steeper,true);
      }
    }
    // Orbit about the first terrain contact on this sightline, not a
    // point in mid-air. Zooming in now reaches the slope in every view.
    let near=0,far=0;
    function above(d){
      pt.copy(p).addScaledVector(back,-d);
      return pt.y-heightAt(pt.x,pt.z)*exag;
    }
    // On the far side of a ridge (especially at 3× vertical exaggeration)
    // raise the camera until it can see the selected paths, rather than
    // drawing the path through the ridge or starting below the terrain.
    if(pitch<1.47&&(above(0)<7||ids.length&&points.some(pt=>behindTerrain(pt,p,exag,heightAt)))){
      return pose(camera,view,ids,exag,width,height,Math.min(1.47,pitch+.18));
    }
    while(far<40000 && above(far)>0){near=far;far+=Math.max(8,far*.045);}
    for(let n=0;n<20;n++){
      const d=(near+far)/2;
      if(above(d)>0)near=d;else far=d;
    }
    return {p,t:p.clone().addScaledVector(back,-far),legendLeft:lowerRight&&!lowerLeft};
  }
  return {entries,byId,byName,summits,position,pose,heightAt};
}
