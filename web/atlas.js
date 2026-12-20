import {$,$$,boundsFor,clamp,color,densify,dist,escape,grades,gradeIcon,icon,interp,level,mapped,publishedHeight,reduced,servesPeak,unit} from './common.js';

const D=Math.PI/180;
const mainNames=[
  'Silverthorne','Reverie','Centennial','Monte Cristo','Crescendo','Bonanza',
  'Peak 8 SuperConnect','Imperial Bowl','The Burn','Pioneer','Bliss','Columbia',
  'BreckConnect Gondola','Independence SuperChair','Imperial SuperChair','Kensho SuperChair',
  'Quicksilver SuperChair','Falcon SuperChair','Beaver Run SuperChair','Peak 7 Bowl',
  'Sawmill','Claimjumper','Red Rover','Crystal','Dyersville','Lower 4 O\'Clock',
  'Colorado SuperChair','Lincoln Meadows','Mercury SuperChair','The Back 9',
  'Lake Chutes','Zendo Chair','Rocky Mountain SuperChair','Freedom SuperChair'
];
const namedBase=[
  ['The Village',9,'Quicksilver SuperChair','right',0],
  ['Beaver Run',9,'Beaver Run SuperChair','left',0],
  ['Peak 8 Base',8,'Peak 8 Station','left',0],
  ['Peak 7 Base',7,'Peak 7 Station','right',0],
  ['Breckenridge Station',0,'Breckenridge Station','right',.11],
  ['Shock Hill',0,'Shock Hill Station','right',.29],
];
const byLength=(a,b)=>b.length-a.length;
const intersects=(b,c,p=0)=>!(b[2]+p<c[0] || c[2]+p<b[0] || b[3]+p<c[1] || c[3]+p<b[1]);
function pathInfo(points) {
  const cumulative = [0]; let total = 0;
  for(let j=1;j<points.length;j++) {
    total+=dist(points[j],points[j-1]);cumulative.push(total);
  }
  const at=frac=>{
    const d=clamp(frac,0,1)*total;
    const j=Math.max(1,cumulative.findIndex(v=>v>=d));
    return interp(points[j-1],points[j], (d-cumulative[j-1])/(cumulative[j]-cumulative[j-1]||1));
  };
  return {points,at,length:total};
}
function makePath(arrays) {
  const path=new Path2D();
  for(const points of arrays){
    path.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)path.lineTo(...points[i]);
  }
  return path;
}
function sqSeg(x,y,a,b) {
  const u=b[0]-a[0],v=b[1]-a[1];
  const t=clamp(((x-a[0])*u+(y-a[1])*v)/(u*u+v*v||1),0,1);
  return (x-a[0]-t*u)**2+(y-a[1]-t*v)**2;
}

// These formulae exactly match geo/render_atlas.py. Re-sample the 3DEP ground
// rather than treating the elevation at a lift terminal as the whole cable.
export class TerrainMap {
  constructor({projection,heights,features,stations,meta,guide}, handlers) {
    this.config=projection; this.heights=heights; this.features=features;this.stations=stations;
    this.handlers=handlers;
    this.cv=$('#mapCanvas');this.ctx=this.cv.getContext('2d',{alpha:false});
    this.w=0;this.h=0;this.scale=1;this.cx=0;this.cy=0;
    this.dpr=Math.min(devicePixelRatio||1,2.5);
    this.c=Math.cos(projection.angle*D);this.s=Math.sin(projection.angle*D);
    this.t=Math.sin(projection.tilt*D);this.v=projection.vertical*Math.cos(projection.tilt*D);
    this.season='winter';this.flat=false;this.images=new Map();
    this.layers={runs:true,lifts:true,hikes:true,labels:true,plot:false};
    this.state={peak:0,level:'',kind:'',picks:[],matches:null};
    this.pointers=new Map();this.sprites=[];this.screenLabels=[];
    this.peakLabels=Object.entries(projection.peaks).map(([pk,point])=>{
      const b=document.createElement('button'); b.className='summit';
      b.setAttribute('aria-label','Peak '+pk+' guide');
      b.innerHTML=`<span>${icon('mountain',15)}Peak ${pk}</span><small></small>`;
      b.onclick=()=>this.handlers.onPeak(+pk);
      $('#summits').append(b);
      return {b,peak:+pk,point,summit:guide.peaks.find(p=>p.peak===+pk).summit};
    });
    const [x,y]=meta.origin_utm,k=meta.size;
    this.plot=[[x,y],[x+k,y],[x+k,y+k],[x,y+k],[x,y]];
    this.baseLabels=namedBase.map(([name,pk,anchor,side,min])=>{
      const point=pk===9 ? features.find(f=>f.kind==='lift' && f.name===anchor).lines[0][0]
                          : stations.find(s=>s.name===anchor).point;
      const b=document.createElement('button');
      b.className='base-label '+side;
      b.innerHTML=`${icon(pk?'lodge':'cable',13)}<span>${name}</span>`;
      b.onclick=()=>pk?this.handlers.onPeak(pk,name):this.handlers.onFeature(features.find(f=>f.name==='BreckConnect Gondola'));
      $('#baseMarkers').append(b);
      return {b,peak:pk,point,side,min,anchor};
    });
    this.plotBtn=document.createElement('button');
    this.plotBtn.className='plot-marker';this.plotBtn.innerHTML=icon('tree',15)+'Peak 9 plot';
    this.plotBtn.onclick=handlers.onPlot;$('#baseMarkers').append(this.plotBtn);
    this.reproject(); this.bind();
    this.resize(true);
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe($('#mountain'));
    this.loadLayer();
    document.fonts.ready.then(()=>this.paint());
  }
  height([x,y]) {
    const {left,top,step,n,m}=this.config.height;
    const col=clamp((x-left)/step,0,n-1.0001), row=clamp((top-y)/step,0,m-1.0001);
    const c=Math.floor(col),r=Math.floor(row),p=r*n+c,h=this.heights,dx=col-c,dy=row-r;
    return ((h[p]*(1-dx)+h[p+1]*dx)*(1-dy)+(h[p+n]*(1-dx)+h[p+n+1]*dx)*dy)/10;
  }
  project(p) {
    const [x0,y0,z0]=this.config.center,e=p[0]-x0,n=p[1]-y0;
    if(this.flat)return [e,-n];
    return [n*this.c-e*this.s,(e*this.c+n*this.s)*this.t-(this.height(p)-z0)*this.v];
  }
  reproject() {
    this.ext=this.flat?this.config.flat:this.config.oblique;
    const conv=l=>densify(l).map(p=>this.project(p));
    this.entries=this.features.filter(mapped).map(f=>{
      const lines=f.lines.map(conv),polys=f.polygons.map(conv),all=[...lines,...polys].flat();
      const idx=mainNames.indexOf(f.name);
      return {f,path:makePath(lines),area:makePath(polys),lines:lines.map(pathInfo).sort(byLength),
        poly:polys, box:boundsFor(all),priority:idx<0?10000-f.length:idx};
    }).sort((a,b)=>a.priority-b.priority);
    this.byId=new Map(this.entries.map(e=>[e.f.id,e]));
    this.plotPoints=conv(this.plot);this.plotPath=makePath([this.plotPoints]);
    for(const l of this.peakLabels.concat(this.baseLabels))l.where=this.project(l.point);
    const points=this.entries.flatMap(e=>[[e.box[0],e.box[1]],[e.box[2],e.box[3]]]);
    this.allBounds=boundsFor(points.concat(this.peakLabels.map(l=>l.where)));
  }
  async loadLayer() {
    const key=this.season+(this.flat?'-top':'');this.wanted=key;
    const read=async name=>{
      if(!this.images.has(name)){
        const img=new Image();
        img.crossOrigin='anonymous';
        img.src='resort/'+name+'.webp';
        this.images.set(name,img.decode().then(()=>img));
      }
      return this.images.get(name);
    };
    const display=img=>{
      if(this.wanted!==key)return;
      this.img=img;this.imgKey=key;
      $('#mapWait').hidden=true;this.paint();
    };
    if(!this.flat && !this.images.has(key)) {
      read(key+'-preview').then(img=>{if(this.imgKey!==key)display(img);}).catch(()=>{});
    }
    if(!this.img || this.imgKey?.endsWith('-top')!==this.flat){
      this.img=null;$('#mapWait').hidden=false;
    }
    try{display(await read(key));}
    catch{
      this.images.delete(key);
      if(this.wanted===key && this.imgKey!==key) {
        $('#mapWait').hidden=false;
        $('#mapWait').innerHTML='Map image unavailable. <button>Retry</button>';
        $('#mapWait button').onclick=()=>this.loadLayer();
      }
    }
  }
  resize(force=false) {
    const {width:w,height:h}=this.cv.getBoundingClientRect();
    if(!w||!h||(!force && w===this.w && h===this.h))return;
    const didZoom=this.manual,oldMin=this.baseZoom;
    this.w=w;this.h=h;this.mobile=w<585;
    this.cv.width=Math.round(w*this.dpr);this.cv.height=Math.round(h*this.dpr);
    this.baseZoom=this.framing(this.allBounds,true)[2];
    this.minZoom=Math.min(this.baseZoom,Math.max(w/(this.ext[2]-this.ext[0]),h/(this.ext[3]-this.ext[1]),this.baseZoom*.85));
    this.maxZoom=Math.max(this.baseZoom*11,1.25);
    if(didZoom && oldMin){
      this.scale*=this.baseZoom/oldMin;this.restrict();this.paint();
    }else this.fit(false);
  }
  framing(box,overview=false) {
    const [a,b,c,d]=box, w=this.w,h=this.h, m=this.mobile;
    const compact=h<545;
    const topPad=m?(overview?83:65):compact?(overview?111:83):(overview?128:101);
    const bottomPad=m?(overview?51:75):compact?87:112;
    const usableH=Math.max(h*.57,h-topPad-bottomPad);
    const side=m?(overview?52:93):overview?134:200;
    const z=Math.min((w-side)/Math.max(140,c-a),usableH/Math.max(145,d-b),1.26);
    return [(a+c)/2+(m?7:10)/z,(b+d)/2-(topPad-bottomPad)/2/z,z];
  }
  toScreen([u,v]) {return [(u-this.cx)*this.scale+this.w/2,(v-this.cy)*this.scale+this.h/2];}
  at(x,y){return [this.cx+(x-this.w/2)/this.scale,this.cy+(y-this.h/2)/this.scale];}
  restrict(){
    this.scale=clamp(this.scale,this.minZoom,this.maxZoom);
    const lim=(x,lo,hi)=>lo<=hi?clamp(x,lo,hi):(lo+hi)/2;
    const [l,t,r,b]=this.ext,dx=this.w/(2*this.scale),dy=this.h/(2*this.scale);
    const [al,at,ar,ab]=this.allBounds;
    this.cx=lim(this.cx,Math.max(l+dx,al-200),Math.min(r-dx,ar+200));
    this.cy=lim(this.cy,Math.max(t+dy,at-180),Math.min(b-dy,ab+180));
  }
  fit(animate=true,whole=false) {
    this.manual=false;const {picks,peak}=this.state;
    const valid=whole?[]:picks.map(f=>this.byId.get(f.id)).filter(Boolean);
    let bounds=this.allBounds;
    const entries=valid.length?valid:peak&&!whole?this.entries.filter(e=>e.f.peak===peak && e.f.name!=='BreckConnect Gondola'):[];
    if(entries.length)bounds=boundsFor(entries.flatMap(e=>[[e.box[0],e.box[1]],[e.box[2],e.box[3]]]));
    const dest=this.framing(bounds,!entries.length);
    this.move(dest,animate);
  }
  move(dest,animate=true) {
    this.stop();const origin=[this.cx,this.cy,this.scale],start=performance.now();
    const tick=t=>{
      const p=animate&&!reduced.matches?clamp((t-start)/420,0,1):1;
      const u=p<.5?4*p*p*p:1-(-2*p+2)**3/2;
      [this.cx,this.cy,this.scale]=interp(origin,dest,u);
      this.restrict();this.paint();
      this.flight=p<1?requestAnimationFrame(tick):null;
    };
    tick(start);
  }
  stop(){cancelAnimationFrame(this.flight);this.flight=null;}
  zoom(factor,x=this.w/2,y=this.h/2) {
    this.stop();const a=this.at(x,y);
    this.scale=clamp(this.scale*factor,this.minZoom,this.maxZoom);
    const b=this.at(x,y);this.cx+=a[0]-b[0];this.cy+=a[1]-b[1];
    this.manual=true;this.restrict();this.paint();this.hover(null);
  }
  setState(state,refit=false) {
    this.state=state;this.hover(null);this.marker=null;
    if(refit)this.fit(true);else this.paint();
  }
  markerAt(point){this.marker=point;this.paint();}
  switchProjection(){
    this.flat=!this.flat;this.hover(null);this.manual=false;
    $('#projection').textContent=this.flat?'3D':'2D';
    const txt=this.flat?'Switch to 3D relief':'Switch to top-down view';
    $('#projection').setAttribute('aria-label',txt);$('#projection').title=txt;
    $('#compass').title=this.flat?'Return to relief':'Switch to north-up map';
    $('#compass').setAttribute('aria-label',$('#compass').title);
    $('#compass span').style.transform=`rotate(${this.flat?0:90+Math.atan2(this.s*this.t,this.c)/D}deg)`;
    this.reproject();this.loadLayer();this.resize(true);
  }
  setExpanded(expand) {
    $('#ski').classList.toggle('full-map',expand);
    $('#expand').innerHTML=icon(expand?'collapse':'expand');
    $('#expand').title=expand?'Show trail explorer':'Expand map';
    $('#expand').setAttribute('aria-label',$('#expand').title);
    this.resize();
  }
  showLayers(show){
    $('#mapLayers').hidden=!show;
    $('#mapLayersBtn').setAttribute('aria-expanded',String(show));
  }
  bind(){
    const cv=this.cv;const local=e=>{const r=cv.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
    const capture=()=>{
      const a=[...this.pointers.values()];
      this.drag={pos:a[0],center:[this.cx,this.cy],s:this.scale,dist:a.length>1?dist(a[0],a[1]):0};
      if(a.length>1)this.drag.mid=interp(a[0],a[1],.5);
    };
    cv.addEventListener('pointerdown',e=>{
      if(e.button>0)return;
      this.showLayers(false);this.stop();cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId,local(e));this.skipTap=this.pointers.size>1;
      this.hover(null);cv.classList.add('panning');capture();
    });
    cv.addEventListener('pointermove',e=>{
      const xy=local(e);
      if(!this.pointers.has(e.pointerId)){
        if(e.pointerType!=='touch'&&!this.flight)this.hover(this.hit(...xy),...xy);
        return;
      }
      this.pointers.set(e.pointerId,xy);
      const a=[...this.pointers.values()],dr=this.drag;
      if(a.length>1){
        const mid=interp(a[0],a[1],.5);
        this.scale=clamp(dr.s*dist(a[0],a[1])/Math.max(dr.dist,4),this.minZoom,this.maxZoom);
        this.cx=dr.center[0]+(dr.mid[0]-this.w/2)/dr.s-(mid[0]-this.w/2)/this.scale;
        this.cy=dr.center[1]+(dr.mid[1]-this.h/2)/dr.s-(mid[1]-this.h/2)/this.scale;
      }else{
        if(dist(xy,dr.pos)>4)this.skipTap=true;
        if(!this.skipTap)return;
        this.cx=dr.center[0]-(xy[0]-dr.pos[0])/dr.s;
        this.cy=dr.center[1]-(xy[1]-dr.pos[1])/dr.s;
      }
      this.manual=true;this.restrict();this.paint();
    });
    const end=e=>{
      if(!this.pointers.has(e.pointerId))return;
      this.pointers.delete(e.pointerId);
      if(this.pointers.size)return capture();
      cv.classList.remove('panning');
      if(!this.skipTap && e.type==='pointerup'){
        const f=this.hit(...local(e),e.pointerType==='touch'?12:7);
        if(f)this.handlers.onFeature(f);
      }
    };
    cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
    cv.addEventListener('lostpointercapture',end);cv.addEventListener('pointerleave',()=>this.hover(null));
    cv.addEventListener('dblclick',e=>{if(!this.hit(...local(e)))this.zoom(1.55,...local(e));});
    cv.addEventListener('wheel',e=>{e.preventDefault();this.zoom(Math.exp(-clamp(e.deltaY,-180,180)*.0024),...local(e));},{passive:false});
    cv.addEventListener('keydown',e=>{
      const move={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
      if(move){
        e.preventDefault();this.stop();this.manual=true;
        this.cx+=move[0]*52/this.scale;this.cy+=move[1]*52/this.scale;this.restrict();this.paint();
      }else if(['+','=','-'].includes(e.key)){this.zoom(e.key==='-'?1/1.35:1.35);e.preventDefault();}
      else if(e.key==='Home')this.fit();
    });
    $('#zoomPlus').onclick=()=>this.zoom(1.42);
    $('#zoomMinus').onclick=()=>this.zoom(1/1.42);
    $('#mapReset').onclick=()=>this.fit();
    $('#projection').onclick=$('#compass').onclick=()=>this.switchProjection();
    $('#compass span').style.transform=`rotate(${90+Math.atan2(this.s*this.t,this.c)/D}deg)`;
    $('#expand').onclick=()=>this.setExpanded(!$('#ski').classList.contains('full-map'));
    $('#mapLayersBtn').onclick=()=>this.showLayers($('#mapLayers').hidden);
    $('#closeLayers').onclick=()=>this.showLayers(false);
    document.addEventListener('pointerdown',e=>{
      if(!e.target.closest('#mapLayers,#mapLayersBtn'))this.showLayers(false);
    });
    $$('[data-layer]').forEach(b=>b.onchange=()=>{
      this.layers[b.dataset.layer]=b.checked;
      if(b.dataset.layer==='plot' && b.checked) {
        const ext=boundsFor(this.plotPoints);
        this.move(this.framing([ext[0]-550,ext[1]-700,ext[2]+400,ext[3]+280]));
        this.manual=true;this.showLayers(false);
      }
      this.paint();
    });
    $$('[data-season]').forEach(b=>b.onclick=()=>{
      this.season=b.dataset.season;
      $$('[data-season]').forEach(c=>{
        c.classList.toggle('active',c===b);c.setAttribute('aria-pressed',String(b===c));
      });
      this.loadLayer();
    });
  }
  visible(f) {
    const {picks,peak,level:grade,kind,matches}=this.state;
    if(picks.includes(f))return true;
    if(!this.layers[f.kind==='trail'?'runs':f.kind==='lift'?'lifts':'hikes'])return false;
    if(!servesPeak(f,peak))return false;
    if(matches && !matches.has(f.id))return false;
    if(kind && (kind==='parks'?f.difficulty!=='TerrainPark':f.kind!==kind))return false;
    if(grade && f.kind!=='lift' && grade!==f.difficulty)return false;
    return true;
  }
  hit(x,y,pad=6) {
    // Test the rotated lettering, not the corners of its larger collision
    // box. Several downhill trails run closely alongside another lift.
    for(const l of this.screenLabels){
      const dx=x-l.x,dy=y-l.y;
      if(Math.abs(dx*l.cos+dy*l.sin)<=l.w && Math.abs(dy*l.cos-dx*l.sin)<=l.h)return l.feature;
    }
    const [u,v]=this.at(x,y),p=pad/this.scale,box=[u-p,v-p,u+p,v+p];
    let best=p*p,found=null;
    const g=this.ctx;
    for(const e of this.sprites){
      if(!intersects(e.box,box))continue;
      if(!found&&e.poly.length && g.isPointInPath(e.area,u,v))found=e.f;
      for(const {points} of e.lines)for(let k=1;k<points.length;k++){
        const d=sqSeg(u,v,points[k-1],points[k]);
        if(d<best){found=e.f;best=d;}
      }
    }
    return found;
  }
  hover(f,x=0,y=0){
    const tip=$('#mapHover');
    if(f!==this.hovered){
      this.hovered=f;this.paint();tip.hidden=!f;
      this.cv.style.cursor=f?'pointer':'';
      if(f)tip.innerHTML=`<b>${gradeIcon(level(f),15)}${escape(f.name)}</b><small>Peak ${f.peak} · ${grades[level(f)]?.name||'Access'}${f.extra?' · Reference':''}</small>`;
    }
    if(f) {
      tip.style.left=clamp(x+15,4,this.w-tip.offsetWidth-8)+'px';
      tip.style.top=(y>tip.offsetHeight+16?y-tip.offsetHeight-14:y+16)+'px';
    }
  }
  paint(){
    if(this.raf)return;
    this.raf=requestAnimationFrame(()=>{this.raf=0;this.draw();});
  }
  draw(){
    if(!this.w||!this.h||!$('#ski').classList.contains('on'))return;
    const g=this.ctx,z=this.scale,w=this.w,h=this.h,d=this.dpr;
    const [x0,y0,x1,y1]=this.ext,[x,y]=this.toScreen([x0,y0]);
    const [u,v]=this.toScreen([0,0]);
    g.setTransform(d,0,0,d,0,0);
    g.fillStyle=this.season==='winter'?'#bbd2e4':'#bfd4d9';g.fillRect(0,0,w,h);
    if(this.img) {
      g.imageSmoothingEnabled=true;g.imageSmoothingQuality=this.pointers.size||this.flight?'low':'high';
      g.drawImage(this.img,x,y,(x1-x0)*z,(y1-y0)*z);
    }
    const picks=this.state.picks.filter(mapped);
    if(picks.length){g.fillStyle='rgba(16,36,46,.17)';g.fillRect(0,0,w,h);}
    const box=[...this.at(0,0),...this.at(w,h)];
    this.sprites=this.entries.filter(e=>intersects(box,e.box)&&this.visible(e.f));
    const highlight=e=>picks.includes(e.f)||this.hovered===e.f;
    const others=this.sprites.filter(e=>!highlight(e)), main=this.sprites.filter(highlight);
    g.setTransform(d*z,0,0,d*z,u*d,v*d);
    g.lineCap='round';g.lineJoin='round';
    const sw=clamp(z*2.4+.98,1.16,3.45)*(this.mobile?.86:1);
    const stroke=(path,width,paint,dash=[])=>{
      g.lineWidth=width/z;g.strokeStyle=paint;g.setLineDash(dash.map(a=>a/z));g.stroke(path);
    };
    const drawGroup=(group,hi)=>{
      const lift=group.filter(e=>e.f.kind==='lift'),runs=group.filter(e=>e.f.kind!=='lift');
      const lw=hi?4.35:sw+.75,rw=hi?4.5:sw+.25;
      const faded=!hi&&picks.length;
      const alpha=faded?.24:hi?1:.90;
      for(const e of runs)if(e.poly.length){
        g.globalAlpha=faded?.035:hi?.34:.075;g.fillStyle=color(e.f);g.fill(e.area);
        g.globalAlpha=faded?.14:hi?1:.65;
        stroke(e.area,rw+1.5,'#ffffffa6');
        stroke(e.area,rw,color(e.f),hi?[]:[4,3]);
      }
      if(hi){
        g.globalAlpha=.36;
        for(const e of group)stroke(e.path,10,'#0b2028');
      }
      g.globalAlpha=faded?.16:hi?1:.82;
      for(const e of runs)stroke(e.path,rw+(hi?3.1:1.6),'#fffeff');
      for(const e of runs){
        g.globalAlpha=alpha;
        const grade=level(e.f);
        const dash=grade==='hike'?[2,4]:grade==='DoubleBlack'?[5,2.7]:grade==='Extreme'?[7,2,1,2]:[];
        stroke(e.path,rw,color(e.f),dash);
      }
      for(const e of lift) {
        g.globalAlpha=alpha;
        stroke(e.path,lw+(hi?3.1:1.9),'#fffaf7');
        stroke(e.path,lw,color(e.f));
        for(const l of e.lines)if(l.length*z>18||hi) {
          for(const pt of [l.points[0],l.points.at(-1)]){
            g.beginPath();g.arc(...pt,(hi?5:sw+1.35)/z,0,Math.PI*2);
            g.fillStyle='#cb3026';g.fill();
            g.setLineDash([]);g.lineWidth=(hi?1.7:1.2)/z;g.strokeStyle='white';g.stroke();
          }
        }
      }
      if(hi||(!faded&&z>.33)){
        g.globalAlpha=1;
        for(const e of group)for(const p of e.lines){
          const length=p.length*z;
          if(length<85)continue;
          const n=Math.ceil(length/(hi?135:205));
          for(let j=0;j<n;j++){
            const t=(j+.57)/n,q=p.at(t),r=p.at(t-.035);
            g.save();g.translate(...q);g.rotate(Math.atan2(q[1]-r[1],q[0]-r[0]));
            const a=(hi?5.8:3.8)/z;
            g.beginPath();g.moveTo(a,0);g.lineTo(-a,-a*.79);g.lineTo(-a*.26,0);g.lineTo(-a,a*.79);g.closePath();
            g.fillStyle=color(e.f);g.strokeStyle='#ffffff';g.lineWidth=1/z;g.setLineDash([]);g.stroke();g.fill();g.restore();
          }
        }
      }
      g.setLineDash([]);g.globalAlpha=1;
    };
    drawGroup(others,false);
    if(this.layers.plot){
      g.fillStyle='rgba(159,250,217,.18)';g.fill(this.plotPath);
      stroke(this.plotPath,4,'#143833');stroke(this.plotPath,2,'#a4ffd7',[6,4]);g.setLineDash([]);
    }
    drawGroup(main,true);
    g.setTransform(d,0,0,d,0,0);
    const m=$('#map-scale');
    m.hidden=!this.flat;
    if(this.flat) {
      const units=unit.metric?[2000,1000,500,250,100,50,25,10]:[5280,2640,1320,500,250,100,50,25];
      const step=z*(unit.metric?1:.3048);
      const n=units.find(n=>n*step<95)||units.at(-1);
      m.style.width=n*step+'px';
      m.textContent=unit.metric?(n>=1000?n/1000+' km':n+' m'):(n>=1320?n/5280+' mi':n+' ft');
    }
    const occupied=this.landmarks();
    // Hover changes the line and the tooltip, not the label layout. Moving
    // the hit target under the cursor could open an adjacent run on click.
    this.drawNames(main.filter(e=>picks.includes(e.f)),this.sprites,occupied,picks);
    if(this.marker){
      const [mx,my]=this.toScreen(this.project(this.marker));
      g.save();g.shadowColor='#11292399';g.shadowBlur=8;
      g.fillStyle='#152e29';g.beginPath();g.arc(mx,my,8,0,2*Math.PI);g.fill();
      g.strokeStyle='white';g.lineWidth=2;g.stroke();g.restore();
      g.fillStyle='#baf2ca';g.beginPath();g.arc(mx,my,3.5,0,2*Math.PI);g.fill();
    }
    g.resetTransform();
  }
  landmarks(){
    const occupied=[],w=this.w,h=this.h,m=this.mobile,g=this.ctx;
    const {peak,picks}=this.state;
    const frame=this.cv.getBoundingClientRect();
    for(const el of $$('#peakSwitch,.map-edit,.map-right,#mapLegend,#mapCredit,#map-scale')){
      const r=el.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      const p=m?3:6;
      occupied.push([r.left-frame.left-p,r.top-frame.top-p,r.right-frame.left+p,r.bottom-frame.top+p]);
    }
    const boxes=new Map([...this.peakLabels,...this.baseLabels,{b:this.plotBtn}].map(({b})=>[b,[b.offsetWidth,b.offsetHeight]]));
    const fits=(box,pad)=>box[0]>=4&&box[1]>=4&&box[2]<=w-4&&box[3]<=h-4 &&
      !occupied.some(o=>intersects(o,box,pad));
    const put=(b,x,y,choices,base=false)=>{
      const [bw,bh]=boxes.get(b);
      const anchor=[x-2,y-2,x+2,y+2];
      if(!bw||!bh||!fits(anchor,0))return;
      for(const [left,top] of choices){
        const a=Math.round(left),c=Math.round(top),box=[a,c,a+bw,c+bh];
        if(!fits(box,m?2:4))continue;
        // The artwork follows the button, but the dot never moves away
        // from the surveyed point when adjacent labels swap sides.
        b.hidden=false;
        b.style.transform=`translate3d(${a}px,${c}px,0)`;
        const tx=clamp(x,a+4,a+bw-4),ty=clamp(y,c+2,c+bh-2);
        g.save();g.beginPath();g.moveTo(x,y);g.lineTo(tx,ty);
        g.strokeStyle='#ffffffcb';g.lineWidth=3;g.stroke();
        g.strokeStyle='#183833';g.lineWidth=1.35;g.stroke();
        g.beginPath();g.arc(x,y,base?2.35:3,0,2*Math.PI);
        g.fillStyle='#142c29';g.fill();g.strokeStyle='#fff';g.lineWidth=1.25;g.stroke();
        g.restore();
        occupied.push(box,anchor);return;
      }
    };
    for(const l of this.peakLabels){
      const [x,y]=this.toScreen(l.where),b=l.b;
      const elev=publishedHeight(l.summit);
      if($('small',b).textContent!==elev)$('small',b).textContent=elev;
      b.classList.toggle('chosen',!!peak&&l.peak===peak);
      b.hidden=true;
      if(!this.layers.labels || (peak && l.peak!==peak && !(this.flat&&this.scale<this.baseZoom*1.4)))continue;
      const [bw,bh]=boxes.get(b),gap=m?7:13,mid=x-bw/2,top=y-gap-bh;
      const dx=l.peak===7?1:-1;
      const options=[0,.18,-.18,.35,-.35].map(t=>[mid+dx*bw*t,top]);
      put(b,x,y,[...options,[mid,y-bh-6],[x-bw-gap,y-bh/2],[x+gap,y-bh/2],[mid,y+gap]]);
    }
    this.plotBtn.hidden=true;
    if(this.layers.plot) {
      const b=boundsFor(this.plotPoints),[x,y]=this.toScreen([(b[0]+b[2])/2,b[1]]);
      const [bw,bh]=boxes.get(this.plotBtn);
      put(this.plotBtn,x,y,[[x-bw/2,y-bh-8],[x-bw/2,y+7],[x+8,y-bh/2],[x-bw-8,y-bh/2]]);
    }
    const selectedNames=new Set(picks.map(f=>f.name));
    const nearVillage=['Quicksilver SuperChair','Silverthorne','Red Rover'].some(n=>selectedNames.has(n));
    const nearBeaver=['Beaver Run SuperChair','Columbia','Lower Sawmill'].some(n=>selectedNames.has(n));
    for(const l of this.baseLabels){
      const [x,y]=this.toScreen(l.where),b=l.b;
      b.hidden=true;
      if(!this.layers.labels || this.scale<l.min || (peak && l.peak && l.peak!==peak && !picks.length))continue;
      if(!l.peak && m && !selectedNames.has('BreckConnect Gondola') && this.scale<this.baseZoom*1.65)continue;
      if(l.peak===9 && l.side==='left' && (nearVillage&&!nearBeaver || (m&&!peak&&!picks.length&&this.scale<this.baseZoom*1.45)))continue;
      if(l.peak===9 && l.side==='right' && nearBeaver && !nearVillage)continue;
      if(picks.length && !selectedNames.has('BreckConnect Gondola') && !picks.some(f=>servesPeak(f,l.peak)))continue;
      const [bw,bh]=boxes.get(b),gap=m?5:7;
      const a=x+gap,other=x-gap-bw,[first,second]=l.side==='right'?[a,other]:[other,a];
      const below=y+gap,above=y-gap-bh,center=y-bh/2,mid=x-bw/2;
      put(b,x,y,[[first,below],[first,above],[first,center],[second,below],[second,above],[second,center],
        [mid,below],[mid,above],[x-.25*bw,above],[x-.75*bw,above]],true);
    }
    return occupied;
  }
  drawNames(hi,low,occupied,picks) {
    const g=this.ctx,z=this.scale,w=this.w,h=this.h;
    this.screenLabels=[];
    if(!this.layers.labels)return;
    const drawLabel=(e,highlight)=>{
      let text=e.f.name;
      const lift=e.f.kind==='lift',polygon=!e.lines.length;
      const large=z/this.baseZoom>1.45;
      if(!highlight && !large && (e.priority>34 || this.mobile))return;
      if(!highlight && this.mobile && z<.23)return;
      if(!highlight && e.priority>60 && z<.38)return;
      if(lift && !highlight && z<.42)text=text.replace(' SuperChair','').replace(' Chair','').replace(' Gondola','');
      const size=highlight?13:large?12:11.5;
      g.font=`600 ${size}px Switzer,system-ui,sans-serif`;
      const tw=g.measureText(text).width,ph=highlight?25:size+5,pw=tw+(highlight?22:7);
      const shape=e.lines[0];
      if(!polygon && !highlight && shape.length*z<pw*1.28)return;
      if(polygon && !highlight && (e.box[2]-e.box[0])*z<pw*.85)return;
      for(const t of (polygon?[.5]:[.52,.30,.70,.17,.83,.43,.61])){
        const raw=polygon?[(e.box[0]+e.box[2])/2,(e.box[1]+e.box[3])/2]:shape.at(t);
        let [x,y]=this.toScreen(raw);
        let angle=0;
        if(!polygon&&!highlight) {
          const r=shape.at(t-.085),s=shape.at(t+.085);
          angle=Math.atan2(s[1]-r[1],s[0]-r[0]);
          if(angle>Math.PI/2)angle-=Math.PI;if(angle<-Math.PI/2)angle+=Math.PI;
          if(Math.abs(angle)>1.22)angle=0;
          x+=Math.sin(angle)*7;y-=Math.cos(angle)*7;
        }else if(!polygon)y-=16;
        const rw=Math.abs(Math.cos(angle))*pw/2+Math.abs(Math.sin(angle))*ph/2;
        const rh=Math.abs(Math.sin(angle))*pw/2+Math.abs(Math.cos(angle))*ph/2;
        const box=[x-rw,y-rh,x+rw,y+rh];
        if(x-rw<8||y-rh<20||x+rw>w-7||y+rh>h-25 || occupied.some(o=>intersects(o,box,highlight?1:large?5:10)))continue;
        occupied.push(box);
        this.screenLabels.push({x,y,cos:Math.cos(angle),sin:Math.sin(angle),w:pw/2,h:ph/2,feature:e.f});
        g.save();g.translate(x,y);g.rotate(angle);g.textAlign='center';g.textBaseline='middle';
        if(highlight) {
          g.fillStyle='#122520';g.beginPath();g.roundRect(-pw/2,-ph/2,pw,ph,5);
          g.shadowColor='rgba(0,0,0,.27)';g.shadowBlur=7;g.shadowOffsetY=2;g.fill();
          g.shadowColor='transparent';g.fillStyle='#ffffff';g.fillText(text,0,0);
        }else{
          g.strokeStyle='rgba(255,255,255,.94)';g.lineWidth=3.6;g.strokeText(text,0,0);
          g.fillStyle=lift?'#962116':'#0a2426';g.fillText(text,0,0);
        }
        g.restore();return;
      }
    };
    for(const e of hi)drawLabel(e,true);
    if(!picks.length){
      const max=this.mobile?9:Math.min(45,Math.round(w*h/43000+4));
      for(const e of low){if(this.screenLabels.length>=max)break;drawLabel(e,false);}
    }
  }
}
