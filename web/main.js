import {$,$$,icon,clamp,dist,interp,link,escape as esc} from './common.js';
import {setupExplorer} from './trails.js?v=7';

$$('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const read=async path=>{
  const r=await fetch(path);
  if(!r.ok)throw new Error('Unable to load '+path);
  return path.endsWith('.bin')?new Uint16Array(await r.arrayBuffer()):r.json();
};
const bundle=Promise.all([
  read('resort/routes.json'), read('resort/guide.json'),
  read('resort/projection.json'), read('resort/height.bin'),read('data/meta.json')
]).then(([routes,guide,projection,heights,meta])=>({...routes,guide,projection,heights,meta}));

let explorer,forest,forestStart,mode='scene';
const ready=bundle.then(data=>{
  explorer=setupExplorer(data,selection=>change('scene',selection));
  setupSources(data);
  $('#paperLink').href=data.guide.sources.winterMap;
  if(mode==='ski')explorer.show();
}).catch(e=>{
  console.error(e);
  $('#mapWait').hidden=false;
  $('#mapWait').innerHTML='The route layers could not be loaded. <button>Reload</button>';
  $('#mapWait button').onclick=()=>location.reload();
});

async function change(m,selection=null,featureID) {
  if(m!==mode && mode==='ski')explorer?.hide();
  if(m!=='scene') document.body.classList.remove('scene-wide');
  mode=m;
  document.body.dataset.mode=m;
  $$('.mode').forEach(b=>{
    b.classList.toggle('on',m===b.dataset.mode);
    if(m===b.dataset.mode)b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  });
  $$('.view').forEach(v=>v.classList.toggle('on',v.id===m));
  $('#legend').hidden=true;$('#treeCard').hidden=true;
  if(m==='ski'){
    forest?.activate('ski');explorer?.show();
    if(featureID!=null)explorer?.openFeature(featureID);
    return;
  }
  try{
    if(!forestStart)forestStart=Promise.all([import('./app.js?v=7'),bundle]).then(async([app,data])=>{
      await app.boot(change,data);forest=app;return app;
    });
    const app=await forestStart;
    if(mode!==m)return;
    app.activate(m);
    if(selection)app.viewPlot(selection);
  }catch(e){
    console.error(e);
    $('#loading').classList.remove('done');
    $('#loadTxt').textContent='The forest view could not start. Check WebGL support and reload the page.';
  }
}
$$('.mode').forEach(b=>b.onclick=()=>change(b.dataset.mode));
// A direct #ski visit still opens the directory without downloading 3D assets.
change(location.hash==='#ski'?'ski':'scene');
document.addEventListener('click',e=>{
  const action=e.target.closest('button');if(!action)return;
  const d=action.dataset;
  if(d.plot!=null)change('scene',d.plot||'peak9');
  if(d.reference!=null)openPaper();
  if(d.sources!=null)$('#dataNotes').showModal();
  if(d.close!=null)action.closest('dialog').close();
});
$$('dialog').forEach(d=>d.addEventListener('click',e=>{
  if(e.target!==d)return;
  const r=d.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();
}));

// The printed illustrations have a deliberately different, artistic projection.
// Keep their pan/zoom viewport independent rather than warping GIS vectors onto them.
const paper=$('#paperMap'),holder=$('#paperView'),picture=$('#paperImage');
let zoom=1,px=0,py=0,kind='winter-map',touch=new Map(),drag=null;
function placePaper(reset=false){
  if(!picture.naturalWidth||!paper.open)return;
  if(reset){px=py=0;zoom=1;}
  const w=holder.clientWidth,h=holder.clientHeight;
  const k=zoom*Math.min(w/picture.naturalWidth,h/picture.naturalHeight);
  const iw=k*picture.naturalWidth,ih=k*picture.naturalHeight;
  const dx=Math.max(0,(iw-w)/2),dy=Math.max(0,(ih-h)/2);
  px=clamp(px,-dx,dx);py=clamp(py,-dy,dy);
  Object.assign(picture.style,{width:iw+'px',height:ih+'px',transform:`translate(${(w-iw)/2+px}px,${(h-ih)/2+py}px)`});
}
function changePaper(name){
  kind=name;
  $$('[data-paper]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.paper===kind)));
  const official=kind==='winter-map';
  $('#paperBy').textContent=official?'Breckenridge Ski Resort · Winter 2026–27':'Your reference image · Season unverified';
  picture.alt=official?'Breckenridge official winter 2026–27 ski map':'Your Breckenridge panoramic ski map';
  picture.onload=()=>placePaper(true);
  picture.src='resort/'+kind+'.jpg';
  placePaper(true);
}
function openPaper(){paper.showModal();changePaper(kind);}
function zoomPaper(factor,x=0,y=0){
  if(!factor)return placePaper(true);
  const z=clamp(zoom*factor,1,12);
  px=x-(x-px)*z/zoom;py=y-(y-py)*z/zoom;zoom=z;placePaper();
}
const localPaper=e=>{
  const r=holder.getBoundingClientRect();return [e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2];
};
$$('[data-paper]').forEach(b=>b.onclick=()=>changePaper(b.dataset.paper));
$$('[data-paper-zoom]').forEach(b=>b.onclick=()=>zoomPaper(+b.dataset.paperZoom));
holder.onwheel=e=>{e.preventDefault();zoomPaper(Math.exp(-clamp(e.deltaY,-120,120)*.003),...localPaper(e));};
holder.ondblclick=e=>{if(!e.target.closest('button'))zoomPaper(zoom>1?0:2.5,...localPaper(e));};
holder.onkeydown=e=>{
  if(['+','=','-','Home'].includes(e.key))zoomPaper(e.key==='-'?1/1.4:e.key==='Home'?0:1.4);
  if(e.key.startsWith('Arrow')){
    e.preventDefault();px+=e.key==='ArrowLeft'?55:e.key==='ArrowRight'?-55:0;
    py+=e.key==='ArrowUp'?55:e.key==='ArrowDown'?-55:0;placePaper();
  }
};
function saveDrag(){
  const a=[...touch.values()];
  drag={x:px,y:py,z:zoom,pt:a[0],gap:a.length>1?dist(a[0],a[1]):0};
  if(a.length>1)drag.mid=interp(a[0],a[1],.5);
}
holder.onpointerdown=e=>{
  if(e.target.closest('button'))return;
  holder.setPointerCapture(e.pointerId);touch.set(e.pointerId,localPaper(e));saveDrag();
};
holder.onpointermove=e=>{
  if(!touch.has(e.pointerId))return;
  const p=localPaper(e);touch.set(e.pointerId,p);
  const a=[...touch.values()];
  if(a.length>1){
    const mid=interp(a[0],a[1],.5);
    zoom=clamp(drag.z*dist(a[0],a[1])/Math.max(drag.gap,5),1,12);
    px=mid[0]-(drag.mid[0]-drag.x)*zoom/drag.z;py=mid[1]-(drag.mid[1]-drag.y)*zoom/drag.z;
  }else{px=drag.x+p[0]-drag.pt[0];py=drag.y+p[1]-drag.pt[1];}
  placePaper();
};
holder.onpointerup=holder.onpointercancel=holder.onlostpointercapture=e=>{touch.delete(e.pointerId);saveDrag();};
new ResizeObserver(()=>placePaper()).observe(holder);

function setupSources(data) {
  const s=data.guide.sources;
  const a=data.features;
  const count=(kind,which)=>a.filter(f=>f.kind===kind&&which(f)).length;
  const nlines=count('trail',f=>f.lines.length),areas=count('trail',f=>!f.lines.length&&f.polygons.length);
  const dates=data.projection.s2.map(id=>id.slice(11,19).replace(/(\d{4})(\d{2})(\d{2})/,'$1-$2-$3')).join(' · ');
  $('#sourcesBody').innerHTML=`
    <h3>Planning, not navigation</h3>
    <p>These are historical images and mapped features, not live conditions. Follow posted signs, closures and ski patrol instructions. A line crossing does not guarantee a connection.</p>
    <p>${link(s.terrain,'Live trail & lift status')} · ${link(s.snow,'Weather & snow')} · ${link(s.winterMap,'2026–27 map')}</p>
    <h3>Runs, lifts and base areas</h3>
    <p>Names, ability ratings and lift capacities come from the ${link(s.terrain,'Breck directory')} as of December 19, 2026. Ratings are specific to Breck. Where guides differ, the directory rating is used.</p>
    <p>The ${link(s.winterMap,'2026–27 trail map')} supplies summit heights, park sizes, lift rises and the terrain served by each major lift. A lift’s symbols describe the mix of terrain, not a rating for every descent.</p>
    <p>${nlines} trail or park entries have lines and ${areas} more have only outlines. ${count('lift',f=>f.lines.length)} of the 35 lifts have paths. The directory includes gates and named terrain sections, so its total differs from the resort’s advertised trail count. Unmatched entries remain searchable.</p>
    <p>${link(s.guide,'Bases & progression')} · ${link(s.gettingAround,'Getting around')} · ${link(s.fivePeaks,'The five peaks')}</p>
    <h3>How to read the map</h3>
    <p>Green circles, blue squares, black diamonds and double black diamonds indicate increasing difficulty. Dashed dark lines mark double blacks. EX indicates extreme terrain. Orange squares mark parks, red lines mark lifts and dotted ochre lines indicate hikes.</p>
    <p>Distances follow the longest connected mapped line, measured horizontally. Profiles and elevation estimates use the same 3DEP terrain. A lift’s published rise may differ from the ground profile. The map highlights entire named features, not just the sections covered by an example. Outlines are not ski tracks, and reference geometry does not identify patrolled boundaries.</p>
    <h3>Image layers</h3>
    <p>The relief view uses a ${link('https://planetarycomputer.microsoft.com/api/stac/v1/collections/3dep-seamless','USGS 3DEP')} elevation model, viewed from the east-northeast with 1.35× vertical exaggeration. The overhead view is north-up. Summit labels are geographic peaks, not lift access points.</p>
    <p>Summer texture uses ${link('https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip','USDA NAIP 2023')}. Winter combines its detail with the median of six cloud-masked ${link('https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a','Copernicus Sentinel-2')} scenes. The imagery is shaded for relief, not actual snow depth.</p>
    <p class="date-list">${esc(dates)}</p>
    <p>The local 700 m plot at 500 S Park Avenue uses USGS 3DEP CO Central Western 2016 LiDAR and NAIP, Vantor via Esri World Imagery, Sentinel-2 and Landsat 8–9 imagery. Raster data via ${link('https://planetarycomputer.microsoft.com/','Microsoft Planetary Computer')} and Esri.</p>
    <h3>Peak 9 buildings and facilities</h3>
    <p>The 3D view combines ${link('https://gis.summitcountyco.gov/arcgis/rest/services/GIS_Base_Data/Building_Footprints_2026/FeatureServer/0','Summit County Government’s 2026 building footprints')} and ${link('https://services6.arcgis.com/dmNYNuTJZDtkcRJq/arcgis/rest/services/Address_Points/FeatureServer/0','address points')} with ${link('https://planetarycomputer.microsoft.com/dataset/3dep-lidar-copc','2016 USGS 3DEP returns')}. Multiple outlines can belong to one complex. The 96th percentile of first-return heights above ground estimates each roof height. Slopes, setbacks and terraces are fitted, not construction drawings.</p>
    <p>Roof colors come from height-adjusted ${link('https://planetarycomputer.microsoft.com/dataset/naip','2023 NAIP aerial imagery')}. Wall colors, trim, glazing, balconies and rooftop equipment are inferred from exterior references including the ${link('https://www.thevillageatbreckenridge.org/buildings/','Village directory')}, ${link('https://www.thevillageatbreckenridge.org/gallery/','Village gallery')}, ${link('https://ptbreck.com/subdivision/main-street-station-condos/','Main Street Station')}, ${link('https://www.marriott.com/en-us/hotels/qkbvi-marriotts-mountain-valley-lodge-at-breckenridge/photos/','Mountain Valley Lodge')} and ${link('https://beaverrun.com/photo-gallery/','Beaver Run')}. They are not measured paint colors or street photography.</p>
    <p>The ${link('https://liftblog.com/quicksilver-super6-breckenridge-co/','Quicksilver terminal')} and lift equipment use mapped paths, aerial photos and LiDAR. Chairs, cables, water, plaza furniture, parking and seasonal snow are illustrative, not live. The 3D fusion cleans displaced roof pixels from visible ground. Swipe compare uses the original rasters.</p>
    <h3>From the Village to the summits</h3>
    <p>All five peaks share one 3D surface. Outside the 700 × 700 m LiDAR survey, it uses the ${link('https://planetarycomputer.microsoft.com/api/stac/v1/collections/3dep-seamless','3DEP elevation model')}. The mesh spacing is about 20 m across the runs and coarser on distant ridges. Routes follow the terrain, not the height of the cable. Only mapped lines and area boundaries are shown.</p>
    <p>The wider mountains use 2023 NAIP imagery in the snow-free seasons and a six-pass Sentinel-2 composite in winter. The four detailed seasonal fusions, single passes, LiDAR and forest measurements cover the Peak 9 survey only. Outside it, town buildings have simplified shapes and the forest is inferred from aerial vegetation and snow patterns. These trees and buildings are not in the inventory.</p>
    <p>Lift models follow mapped alignments from base to summit where available. Cable heights, towers, chairs and stations are illustrations, not engineering surveys. Station layouts use reference views of the ${link('https://liftblog.com/peak-8-superconnect-breckenridge-co/','Peak 8 SuperConnect')} and ${link('https://liftblog.com/breckconnect-gondola-breckenridge-co/','BreckConnect Gondola')}.</p>
    <p>Summit County Government, Colorado provides these GIS products for information only, as is, without warranties. Use at your own risk. See the ${link('https://summitcountyco.gov/services/information_systems_gis/gis/open_data.php','full county disclaimer')}.</p>
    <h3>Map data &amp; attribution</h3>
    <p>Data from ${link('https://www.openskidata.org/','OpenSkiData')} / ${link('https://openskimap.org','OpenSkiMap.org')}, ${link('https://www.openstreetmap.org/copyright','© OpenStreetMap contributors')} (ODbL), ${link('https://skimap.org','Skimap.org')}, ${link('https://whosonfirst.org/docs/licenses/',"Who's On First")}, ${link('https://mapterhorn.com/attribution','© Mapterhorn')}.</p>
    <p>Derived geographic data is available under ${link(data.license,'ODbL 1.0')}. <a id="exportRoutes" href="resort/routes.json" download="breck-routes.json" target="_blank" rel="noopener">Download routes (JSON, UTM 13N)</a>.</p>
    <p>Summit positions: ${link('https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/179626','USGS GNIS')} · ${link('https://www.peakbagger.com/peak.aspx?pid=5811','Peakbagger')} · ${link('https://www.14ers.com/peaks/10870/13er-peak-8-tenmile','14ers.com')}</p>`;
  // A sandboxed preview can treat the static JSON as cross-origin and ignore
  // the download attribute. Export the already-loaded dataset in this document.
  const {attribution,license,features,stations}=data;
  const routes=new Blob([JSON.stringify({attribution,license,features,stations})],{type:'application/json'});
  $('#exportRoutes').href=URL.createObjectURL(routes);
}
