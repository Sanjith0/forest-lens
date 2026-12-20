import {$,$$,escape as esc,level,icon,grades,gradeIcon,link,seats,unit,elevation,lengthText,clamp,dist,interp,densify,mapped,publishedHeight,servesPeak} from './common.js';
import {TerrainMap} from './atlas.js';

const abilities=['Green','Blue','Black','DoubleBlack','Extreme','TerrainPark'];
const categories={all:'All types',trail:'Trails',lift:'Lifts',parks:'Terrain parks',hike:'Hikes',gate:'Gates'};
const tabs={routes:'Routes',directory:'Trails & lifts',guide:'Peak guide'};
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'');
const miniTag=f=>f.kind==='gate'?'Gate':f.kind==='lift'?seats(f):f.kind==='hike'?'Hike-to access':grades[level(f)]?.name;
const mappedLabel=f=>!mapped(f)?'Directory only':f.lines.length?lengthText(longest(f).len):'Area outline';
const peakMeta=p=>'Summit '+publishedHeight(p.summit)+' · '+p.ability;
const peakInfo=f=>f.area.startsWith('Peak')?f.area:'Peak '+f.peak+' · '+f.area;
const opt=(value,text,on)=>`<option value="${value}"${on?' selected':''}>${text}</option>`;
const symbol=f=>gradeIcon(level(f));
const sourceLabel={guide:'Breck progression guide',winterMap:'Breck winter map',fivePeaks:'Breck five-peak guide',gettingAround:'Getting around Breck'};
const hikeTo=new Set(['Peak 7 Bowl','The Back 9','Twin Chutes','Beyond Bowl','Serenity Bowl','Snow White','Lake Chutes','Six Senses']);
const liftAccess=new Set(['Imperial Ridge','Imperial Bowl','Contest Bowl','Horseshoe Bowl',"Whale's Tail",'Wonderland']);
const gradeOptions=(current,options=abilities)=>`<label class="select-shell">
  <select aria-label="Filter by difficulty" id="gradeSelect">${opt('','All levels',!current)}${options.map(k=>opt(k,grades[k].name,k===current)).join('')}</select>
  ${icon('down',14)}</label>`;

// Concatenate only coincident directed endpoints. Branches and gaps stay
// distinct and the profile never interpolates across disconnected geometry.
const longestLines=new WeakMap();
function longest(f) {
  if(!f?.lines.length)return null;
  if(longestLines.has(f))return longestLines.get(f);
  const length=l=>l.slice(1).reduce((d,p,i)=>d+dist(l[i],p),0);
  const paths=f.lines.map(l=>l.slice());
  let best=null, bestLen=-1;
  function walk(line,used) {
    const len=length(line);
    if(len>bestLen){best={line,parts:used.length,len};bestLen=len;}
    paths.forEach((l,j)=>{
      if(!used.includes(j)&&dist(line.at(-1),l[0])<.1)walk(line.concat(l.slice(1)),used.concat(j));
    });
  }
  paths.forEach((l,i)=>walk(l,[i]));
  longestLines.set(f,best);
  return best;
}
function getTrack(f,atlas){
  const result=longest(f);
  if(!result)return null;
  const {line,parts,len}=result;
  const points=densify(line,Math.max(3,len/250)), along=[0];
  const ht=points.map(p=>atlas.height(p));
  for(let i=1;i<points.length;i++)along.push(along.at(-1)+dist(points[i],points[i-1]));
  const lo=Math.min(...ht),hi=Math.max(...ht);
  const curve=(w,h,pad=0)=>points.map((p,i)=>[pad+(w-2*pad)*along[i]/len,
    pad+(h-2*pad)*(hi-ht[i])/Math.max(1,hi-lo)]);
  return {points,along,ht,lo,hi,parts,len,curve};
}
function sparkline(t) {
  if(!t)return '';
  const d=t.curve(56,24,1).map(([x,y])=>x.toFixed(1)+','+y.toFixed(1)).join(' ');
  return `<svg viewBox="0 0 56 24" width="51" height="23" class="route-spark" aria-hidden="true">
    <polygon points="1,24 ${d} 55,24" fill="currentColor" fill-opacity=".09"/><polyline points="${d}" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.3"/></svg>`;
}
function metrics(f,t,atlas) {
  if(!mapped(f))return '';
  const pair=(label,v)=>`<div><span>${label}</span><b>${v}</b></div>`;
  // Use the same sampled 3DEP ground as the profile. An outline has
  // no downhill track, so measure only its boundary.
  const edge=t?null:f.polygons.flatMap(ring=>densify(ring,8).map(p=>atlas.height(p)));
  const low=t?t.lo:Math.min(...edge),high=t?t.hi:Math.max(...edge);
  const label=t?.parts!==f.lines.length?'Longest line':f.kind==='lift'?'Lift path':'Mapped length';
  return `<div class="measure">
    ${t?pair(label,lengthText(t.len)):pair('Lower edge',elevation(low))}
    ${pair('Vert. range',elevation(high-low))}${pair(t?'High point':'Upper edge',elevation(high))}
    </div>`;
}
function curveMarkup(t,f) {
  const coords=t.curve(300,84,4).map(([x,y])=>x.toFixed(2)+','+y.toFixed(2)).join(' ');
  const limited=t.parts!==f.lines.length;
  return `<section class="profile" aria-label="Interactive terrain profile">
    <div class="subhead"><h4>Elevation profile</h4><button id="playProfile" title="Preview this mapped line on the mountain">${icon('play',14)} Preview</button></div>
    <div class="profile-meta"><span>${elevation(t.hi)}</span><output id="hoverElev"></output></div>
    <div class="profile-area">
      <svg aria-hidden="true" viewBox="0 0 300 84" width="300" height="84" preserveAspectRatio="none">
        <defs><linearGradient id="terrainFill" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
        <path d="M4 4H296M4 41H296M4 80H296" stroke="currentColor" stroke-opacity=".23" stroke-dasharray="3,4"/>
        <polygon fill="url(#terrainFill)" points="4,84 ${coords} 296,84"/>
        <polyline fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" points="${coords}"/>
      </svg>
      <i id="elevCursor" hidden></i>
      <input id="profileRange" type="range" min="0" max="1000" value="0" aria-label="Trace the mapped line">
    </div>
    <div class="profile-meta"><span>${elevation(t.lo)}</span><span>${lengthText(t.len)}</span></div>
    <p>${limited?'The profile follows the longest connected line. Other branches are visible on the map.':(f.kind==='lift'?'Ground elevation beneath the lift, not cable height.':'Trace the slope by moving across the profile.')}</p>
  </section>`;
}
function bindProfile(t,atlas) {
  const input=$('#profileRange'),play=$('#playProfile'),cursor=$('#elevCursor');
  let frame=0,value=0,playing=false;
  function draw(f) {
    value=clamp(f,0,1);
    const d=t.len*value,i=Math.max(1,t.along.findIndex(v=>v>=d-1e-5));
    const k=clamp((d-t.along[i-1])/(t.along[i]-t.along[i-1]||1),0,1);
    const height=t.ht[i-1]+k*(t.ht[i]-t.ht[i-1]);
    const pt=interp(t.points[i-1],t.points[i],k);
    $('#hoverElev').textContent=lengthText(d)+' · '+elevation(height);
    input.setAttribute('aria-valuetext',$('#hoverElev').textContent);
    input.value=Math.round(1000*value);
    cursor.hidden=false;
    cursor.style.left=((4+292*value)/300*100)+'%';
    cursor.style.top=((4+76*(t.hi-height)/Math.max(1,t.hi-t.lo))/84*100)+'%';
    atlas.markerAt(pt);
  }
  const pause=()=>{
    cancelAnimationFrame(frame);playing=false;
    play.innerHTML=icon('play',14)+(value>.999?' Replay':' Preview');
  };
  input.oninput=()=>{pause();draw(input.valueAsNumber/1000);};
  input.onpointermove=e=>{
    if(e.pointerType!=='mouse'||playing)return;
    const r=input.getBoundingClientRect();draw((e.clientX-r.left)/r.width);
  };
  input.onpointerleave=()=>{
    if(!playing && document.activeElement!==input){
      atlas.markerAt(null);cursor.hidden=true;$('#hoverElev').textContent='';
    }
  };
  play.onclick=()=>{
    if(playing)return pause();
    if(value>.99)value=0;
    playing=true;play.innerHTML=icon('pause',14)+' Pause';
    const duration=clamp(t.len*4,4200,11500),start=performance.now()-value*duration;
    const tick=now=>{
      draw((now-start)/duration);
      if(value>=1)pause();else frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
  };
  return ()=>{pause();atlas.markerAt(null);};
}

export function setupExplorer(data,openPlot){
  const {features,guide}=data;
  const {sources,peaks,routes,liftStats,parkSizes}=guide;
  const byId=new Map(features.map(f=>[f.id,f]));
  const byName=n=>features.find(f=>f.name===n);
  const content=$('#skiContent'),search=$('#routeSearch');
  const state={tab:'routes',peak:0,grade:'',kind:'',query:'',transfers:false,history:[]};
  let dispose=null,scrollTop=0,focusAfter=null;
  const selected=()=>state.history.at(-1);
  const atlas=new TerrainMap(data,{
    onPeak:(peak,name)=>{selectPeak(peak,true,name);},
    onFeature:f=>open({feature:f}),onPlot:()=>openPlot('overview')
  });
  const routeParts=r=>r.features.map(byName).filter(Boolean);
  const mainFeature=r=>routeParts(r).find(f=>f.kind==='trail')||routeParts(r)[0];
  const plotButton=(peak=9)=>`<button data-plot="${peak?'peak'+peak:'all'}" class="plot-link">${icon('box')}<span>Explore ${peak?'Peak '+peak:'all peaks'} in 3D</span>${icon('right',15)}</button>`;
  const gradeKey=f=>f.kind==='trail'?grades[f.difficulty]:null;
  const tabName=()=>state.query?'directory':state.tab;
  function routeButton(r) {
    const f=mainFeature(r),tr=r.level==='Transfer',idx=routes.indexOf(r);
    const top=tr?r.title:f.name;
    const sub=tr?(r.features.length>1?r.features.length+' named waypoints':r.features[0])
        :`Peak ${r.peaks[0]} · ${r.features[0]}`;
    const thumb=!tr&&f.lines.length?sparkline(getTrack(f,atlas)):'';
    return `<button class="route-item" data-route="${idx}" aria-label="${esc(r.title)} · ${grades[r.level].name}">
      <span class="badge ${tr?'connect-badge':''}" title="${grades[r.level].name}">${gradeIcon(r.level)}</span>
      <span class="route-copy"><b>${esc(top)}</b><small>${esc(sub)}</small></span>
      ${thumb}${icon('right',15)}</button>`;
  }
  function featureButton(f) {
    return `<button data-entry="${f.id}" class="route-item feature-item">
      <span class="badge type-${f.kind}" title="${miniTag(f)}">${symbol(f)}</span>
      <span class="route-copy"><b>${esc(f.name)}</b><small>Peak ${f.peak} · ${miniTag(f)}</small></span>
      <span class="route-len">${mappedLabel(f)}</span>${icon('right',14)}</button>`;
  }
  function guideButton({peak,tagline}) {
    const notice=({6:'Access from Peak 7',7:'Intermediate and above',8:'All abilities',9:'The Village & Beaver Run',10:'Advanced and expert only'})[peak];
    return `<button class="guide-pick" data-area="${peak}"><span class="peak-art peak-${peak}">${peak}</span>
      <span><b>Peak ${peak}</b><small>${esc(tagline)}</small><small>${esc(notice)}</small></span>${icon('right',16)}</button>`;
  }
  function featureChips(names) {
    return `<div class="feature-chips">${names.map(byName).filter(Boolean).map(f=>
      `<button data-entry="${f.id}">${f.kind==='trail'?symbol(f):icon(f.kind,15)}${esc(f.name)}</button>`).join('')}</div>`;
  }
  const changeUnits=()=>`<button class="units" data-units title="Change distance and elevation units" aria-label="Change to ${unit.metric?'imperial':'metric'} units">${unit.metric?'km / m':'mi / ft'}${icon('transfer',12)}</button>`;
  const source=(key,label)=>`<div class="inline-source">${link(sources[key],label||sourceLabel[key])}</div>`;
  const sectionName=title=>`<h4 class="block-title">${title}</h4>`;
  function guideMarkup(){
    if(!state.peak)return `<div class="guide-list">
      <p class="guide-intro">For a first lesson, start at Peak 9 or Peak 8. Peak 7 has a base area too, but no beginner runs.</p>
      ${[9,8,7,6,10].map(k=>guideButton(peaks.find(p=>p.peak===k))).join('')}
      <div class="guide-links">${source('guide')}${source('gettingAround')}</div></div>`;
    const p=peaks.find(x=>x.peak===state.peak);
    return `<div class="guide-body">
      <button class="text-back" data-area="0">${icon('back',15)}All five peaks</button>
      <span class="guide-mobile-meta">Peak ${p.peak} · ${esc(peakMeta(p))}</span>
      <h3>${esc(p.tagline)}</h3><p>${esc(p.summary)}</p>
      ${p.bases.length?sectionName(p.bases.length>1?'Base areas':'Base area'):''}
      ${p.bases.map(b=>`<article data-base-name="${esc(b.name)}"><h4>${icon('lodge',16)}${esc(b.name)}</h4>
        <p>${esc(b.access)} ${esc(b.services||'')}</p>
        ${featureChips(b.features)}
        ${b.name==='The Village'?plotButton():''}</article>`).join('')}
      ${sectionName('Skill progression')}
      ${p.progression.map(v=>`<article><h4>${esc(v.title)}</h4><p>${esc(v.text)}</p>${featureChips(v.features)}</article>`).join('')}
      <button data-see="routes" class="primary-go">See Peak ${p.peak} routes ${icon('arrow')}</button>
      <button data-see="transfers" class="text-go">Connections to other peaks ${icon('transfer',16)}</button>
      ${source('guide')}</div>`;
  }
  function empty(message) {
    const broaden=state.query && (state.peak||state.grade||state.kind);
    return `<div class="no-results"><h3>${esc(message)}</h3><p>Try another name or broaden your filters.</p>
      <button ${broaden?'data-broaden':'data-reset'}>${broaden?'Search all peaks and levels':'Clear filters'}</button></div>`;
  }
  function directory(){
    const q=norm(state.query);
    return features.filter(f=>{
      const name=norm(f.name),phrase=norm(`${f.name} ${miniTag(f)} ${gradeKey(f)?.desc||''} Peak ${f.peak} ${f.area}`);
      return servesPeak(f,state.peak)
        && (!state.kind||(state.kind==='parks'?f.difficulty==='TerrainPark':f.kind===state.kind))
        && (!state.grade||f.difficulty===state.grade)
        && (!q||phrase.includes(q)||name.includes(q)||norm(`Peak ${f.peak} ${f.name}`).includes(q));
    }).sort((a,b)=>Number(norm(b.name)===q)-Number(norm(a.name)===q) ||
        Number(norm(b.name).startsWith(q))-Number(norm(a.name).startsWith(q)) || a.name.localeCompare(b.name,'en-US',{numeric:true}));
  }
  function renderList() {
    const tab=tabName(),g=$('#filterBar');
    const p=state.peak?peaks.find(p=>p.peak===state.peak):null;
    $('#guideTitle').textContent=p?'Peak '+p.peak:'Breckenridge';
    $('#guideMeta').textContent=p?peakMeta(p):'5 peaks · 3 base areas · 35 lifts';
    $$('#guideTabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
    $('#searchClear').hidden=!state.query;$('#slash').hidden=!!state.query;
    g.hidden=tab==='guide';
    let matches=null;
    if(tab==='routes'){
      const selectedRoutes=routes.filter(r=>(!state.peak||r.peaks.includes(state.peak))
        && state.transfers===(r.level==='Transfer') && (!state.grade||r.level===state.grade));
      g.innerHTML=state.transfers?`<button class="routes-toggle" data-transfers>${icon('back',15)}Ski routes</button><span class="tally">${selectedRoutes.length} connections</span>`:
        gradeOptions(state.grade,abilities.slice(0,4))+`<button class="routes-toggle" data-transfers>${icon('transfer',16)}Between peaks</button>`;
      const missing=state.transfers?'No connections here':'No route examples at this level';
      const linkToDirectory=`<button class="text-go" data-see="directory">Browse all ${state.peak?'Peak '+state.peak+' ':''}trails &amp; lifts ${icon('arrow',16)}</button>`;
      content.innerHTML=`${state.transfers?'<p class="brief">These examples show named waypoints, not continuous GPS tracks. Check signs and lift access before changing peaks.</p>':''}
        ${selectedRoutes.length?selectedRoutes.map(routeButton).join(''):empty(missing)}
        ${linkToDirectory}${plotButton(state.peak)}`;
    }else if(tab==='directory'){
      const results=directory();
      if(state.query)matches=new Set(results.map(f=>f.id));
      g.innerHTML=`<label class="select-shell"><select aria-label="Filter by type" id="typeSelect">
            ${Object.entries(categories).map(([k,t])=>opt(k==='all'?'':k,t,(state.kind||'all')===k)).join('')}</select>${icon('down',14)}</label>
        ${!state.kind||state.kind==='trail'?gradeOptions(state.grade):''}
        <span class="tally" role="status">${results.length} ${results.length===1?'result':'results'}</span>`;
      content.innerHTML=results.length?results.map(featureButton).join(''):empty('No matching trails or lifts');
    }else{
      g.innerHTML='';content.innerHTML=guideMarkup();
    }
    if($('#typeSelect'))$('#typeSelect').onchange=e=>{
      state.kind=e.target.value;state.grade='';refresh();
    };
    if($('#gradeSelect'))$('#gradeSelect').onchange=e=>{
      state.grade=e.target.value;refresh();
    };
    return matches;
  }
  function accessMessage(f){
    if(f.kind==='gate')return 'A named access gate in Breck’s directory, not a ski run. Gate locations are not plotted. Respect all posted closures.';
    if(f.kind==='hike')return 'This is a hike on foot, not a downhill trail. Check marked access and gate status before setting out.';
    if(parkSizes[f.name])return parkSizes[f.name]+' freestyle features on the winter map. Inspect park rules and features before entry.'+(!mapped(f)?' No path has been verified.':'');
    if(!mapped(f))return 'Breck lists this entry, but no matching path was verified. Consult the resort’s illustrated trail map for its location.';
    if(hikeTo.has(f.name))return f.name==='Peak 7 Bowl'?'Expert terrain reached by traverse or hike. Check access with ski patrol.':'Hike-to terrain for experts. Check access gates and posted restrictions.';
    if(liftAccess.has(f.name))return 'Lift-served expert terrain. Check the approach, local signs and posted closures.';
    if(f.name==='BreckConnect Gondola')return 'Connects Breckenridge Station in town to Peak 7 and Peak 8 via Shock Hill.';
    if(f.name==='Peak 8 SuperConnect')return 'Links Peak 9 to Peak 8. The midstation is for loading only.';
    if(f.name==='Springmeier')return 'The winter map and directory do not agree. The map shows green, while the directory lists blue. Check posted ratings before starting.';
    if(f.name==="Upper 4 O'Clock")return 'The winter map marks this as a black diamond and Breck’s guide treats it as advanced. The directory lists blue. Plan for advanced terrain and follow posted signs.';
    if(f.name==='Sawmill')return 'The winter map and directory show green, but Breck’s travel guide describes this route as intermediate. Check the rating posted at your entrance.';
    if(f.difficulty==='TerrainPark')return 'A freestyle terrain park, not a green-to-black trail rating. Inspect features and posted rules before entry.';
    if(f.kind==='lift')return f.type==='conveyor'?'A surface carpet in a learning area.':'';
    return '';
  }
  function liftSpecs(f){
    if(f.kind!=='lift'||!liftStats[f.name])return '';
    const stats=liftStats[f.name];
    const ability=stats.terrain.map(k=>grades[k].name).join(', ');
    return `<section class="lift-specs" aria-label="Resort lift information">
      <div>Capacity <b>${f.capacity} riders</b></div>
      <div>Published rise <b>${publishedHeight(stats)}</b></div>
      ${ability?`<div>Terrain served <span class="lift-levels" role="img" title="${ability}" aria-label="${ability}">${stats.terrain.map(k=>gradeIcon(k)).join('')}</span></div>`:''}
      ${link(sources.winterMap,'2026–27 lift table')}</section>`;
  }
  function detailMarkup(item) {
    const r=item.route, f=r?mainFeature(r):item.feature;
    const list=r?routeParts(r):[f];
    const grade=r?r.level:level(f);
    const title=r?r.title:f.name;
    const meta=r?r.peaks.map(p=>'Peak '+p).join(' → '):peakInfo(f);
    const t=getTrack(f,atlas);
    const also=!r?routes.filter(r=>r.features.includes(f.name)):[];
    const notes=[];
    if(!mapped(f))notes.push('Directory only · No verified geometry.');
    if(f.polygons.length&&!f.lines.length)notes.push('The shaded shape marks an area, not a single descent.');
    if(list.some(it=>it.extra))notes.push('Reference geometry matched by name and location. It does not establish access or a resort boundary.');
    if(r&&r.features.length>1)notes.push('Highlighted features are shown in full. Gaps between them are not directions.');
    const rating=r?grades[grade]?.name:(gradeKey(f)?.desc||miniTag(f));
    const desc=r?r.description:accessMessage(f);
    const stepSummary=f=>f.kind==='lift'&&liftStats[f.name]?publishedHeight(liftStats[f.name])+' rise':mappedLabel(f);
    const step=f=>`<button class="step" data-entry="${f.id}"><span class="step-symbol type-${f.kind}">${symbol(f)}</span>
      <span><b>${esc(f.name)}</b><small>${miniTag(f)} · ${stepSummary(f)}</small></span>${icon('right',14)}</button>`;
    const sections=`<article class="detail">
      <div class="detail-intro"><div class="detail-chapter">${esc(meta)} ${changeUnits()}</div>
        <h2>${esc(title)}</h2>
        <div class="detail-kind">${gradeIcon(grade,16)}<b>${esc(rating)}</b>
         ${!r&&gradeKey(f)&&f.difficulty!=='Extreme'?' · '+miniTag(f):''}</div>
        ${desc?`<p>${esc(desc)}</p>`:''}</div>
      ${list.some(mapped)?`<button id="showRoute3D" class="plot-link">${icon('box')}<span>View ${r?'route':f.kind==='lift'?'lift':!f.lines.length?'area':f.kind==='hike'?'hike':'trail'} in 3D</span>${icon('right',15)}</button>`:''}
      ${r?`<div class="waypoints">${list.map(step).join('')}</div>`:liftSpecs(f)}
      ${mapped(f)?`<div class="metric-head"><span>${esc(r?f.name:f.kind==='lift'?'Ground beneath lift':'Mapped terrain')} · estimates</span><button id="refit" aria-label="Focus map" title="Focus map">${icon('fit',15)}</button></div>${metrics(f,t,atlas)}`:''}
      ${t?curveMarkup(t,f):''}
      ${notes.length?`<div class="geometry-note">${notes.map(esc).join(' ')}</div>`:''}
      ${!mapped(f)?`<button class="primary-go" data-reference>${icon('fold',17)} Open illustrated map</button>`:''}
      ${also.length?sectionName('Routes using this '+(f.kind==='lift'?'lift':'terrain'))+also.map(routeButton).join(''):''}
      <button class="text-go" data-area="${f.peak}">Peak ${f.peak} guide ${icon('arrow',15)}</button>
      ${r?source(r.source):source('terrain','Breck trail & lift directory')}
    </article>`;
    content.innerHTML=sections;
    if($('#showRoute3D'))$('#showRoute3D').onclick=()=>openPlot({
      title,ids:list.filter(mapped).map(v=>v.id),route:r
    });
    if(t)dispose=bindProfile(t,atlas);
    if($('#refit'))$('#refit').onclick=()=>atlas.fit(true);
    return list;
  }
  function legend() {
    const entries=abilities.concat(['lift','hike']);
    const chosen=state.kind==='lift'||state.kind==='hike'?state.kind:state.kind==='parks'?'TerrainPark':state.grade;
    $('#mapLegend').innerHTML=entries.map(key=>{
      const text={TerrainPark:'Park',lift:'Lifts',hike:'Hikes'}[key]||grades[key].name;
      return `<button data-legend="${key}" title="${text}" aria-label="Show ${text.toLowerCase()}" aria-pressed="${key===chosen}">
        ${key==='lift'?'<span class="lift-mark"></span>':key==='hike'?'<span class="hike-mark"></span>':gradeIcon(key)}
        <span class="legend-name">${text}</span></button>`;
    }).join('');
    $$('#mapLegend button').forEach(b=>b.onclick=()=>{
      const key=b.dataset.legend,reset=chosen===key;
      clearSelection();clearSearch();state.tab='directory';
      state.kind=!reset&&['lift','hike'].includes(key)?key:'';
      state.grade=reset||state.kind?'':key;
      const layer=key==='hike'?'hikes':key==='lift'?'lifts':'runs';
      atlas.layers[layer]=true;$(`[data-layer="${layer}"]`).checked=true;
      atlas.setExpanded(false);refresh(true);
    });
  }
  function refresh(refit=false,scroll=0) {
    if(dispose){dispose();dispose=null;}
    const detail=selected();
    $('#discoverBar').hidden=!!detail;$('#detailBar').hidden=!detail;
    let picks=[],matches=null;
    if(detail){
      $('#backResults span').textContent=state.history.length>1?'Back':state.query?'Search results':tabs[state.tab];
      picks=detailMarkup(detail);
    }else matches=renderList();
    for(const b of $$('#peakSwitch button')){
      const same=Number(b.dataset.peak)===state.peak;
      b.setAttribute('aria-pressed',String(same));b.classList.toggle('active',same);
    }
    legend();
    const peak=detail && picks.some(f=>f.peak!==state.peak)?0:state.peak;
    atlas.setState({peak,level:detail?'':state.grade,kind:detail?'':state.kind,picks,matches},refit);
    content.scrollTop=scroll;
  }
  function clearSearch(){state.query=search.value='';}
  function clearSelection(){state.history=[];}
  function open(item) {
    if(!selected()){scrollTop=content.scrollTop;focusAfter=document.activeElement;}
    if(selected()?.feature && selected().feature===item.feature){atlas.fit();return;}
    if(state.history.length>8)state.history.splice(1,1);
    state.history.push(item);atlas.setExpanded(false);refresh(true);
    $('#backResults').focus({preventScroll:true});
  }
  function back(all=false) {
    if(all)clearSelection();else state.history.pop();
    refresh(true,selected()?0:scrollTop);
    if(focusAfter?.isConnected)focusAfter.focus({preventScroll:true});
    else if(!selected())content.focus({preventScroll:true});
  }
  function selectPeak(pk,guide=false,base) {
    state.peak=pk;clearSelection();clearSearch();
    state.grade=state.kind='';
    if(guide){state.tab='guide';atlas.setExpanded(false);}
    refresh(true);
    if(base){
      const el=$$('[data-base-name]').find(x=>x.dataset.baseName===base);
      if(el)content.scrollTop=Math.max(0,el.getBoundingClientRect().top-content.getBoundingClientRect().top-8);
    }
  }
  function go(tab) {
    const from=!!selected();clearSelection();clearSearch();
    state.kind=state.grade='';state.transfers=tab==='transfers';
    state.tab=state.transfers?'routes':tab;
    refresh(from);
  }
  $$('#peakSwitch button').forEach(b=>b.onclick=()=>selectPeak(+b.dataset.peak));
  $$('#guideTabs button').forEach(b=>b.onclick=()=>go(b.dataset.tab));
  $('#backResults').onclick=()=>back();
  $('#dismissDetail').onclick=()=>back(true);
  $('#skiPanel').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const d=b.dataset;
    if(d.route!=null)open({route:routes[+d.route]});
    if(d.entry)open({feature:byId.get(d.entry)});
    if(d.area!=null)selectPeak(+d.area,true);
    if(d.see)go(d.see);
    if(d.units!=null){unit.metric=!unit.metric;refresh(false,content.scrollTop);}
    if(d.reset!=null)selectPeak(0);
    if(d.broaden!=null){state.peak=0;state.kind=state.grade='';refresh(true);}
    if(d.transfers!=null){state.transfers=!state.transfers;state.grade='';refresh();}
  });
  const onSearch=()=>{
    const q=search.value.trim();
    if(!state.query&&q&&state.tab!=='directory')state.kind=state.grade='';
    state.query=q;refresh();
  };
  search.addEventListener('input',onSearch);
  search.onkeydown=e=>{
    if(e.key!=='Enter'||e.isComposing)return;
    // Focus moves to Back when details open. Do not send the same Enter
    // keystroke on to that newly focused button.
    e.preventDefault();
    if(!e.repeat)$('#skiContent [data-entry]')?.click();
  };
  $('#searchClear').onclick=()=>{clearSearch();refresh();search.focus();};
  document.addEventListener('keydown',e=>{
    if(document.body.dataset.mode!=='ski'||$('dialog[open]'))return;
    if(e.key==='Escape'){
      if(!$('#mapLayers').hidden)atlas.showLayers(false);
      else if($('#ski').classList.contains('full-map'))atlas.setExpanded(false);
      else if(selected())back();
      else if(state.query){clearSearch();refresh();}
      else if(state.peak||state.grade||state.kind)selectPeak(0);
    }
    if(e.key==='/'&&e.target!==search&&!e.metaKey&&!e.ctrlKey){
      e.preventDefault();if(selected())back(true);
      atlas.setExpanded(false);search.focus();search.select();
    }
  });
  refresh();
  return {atlas,openFeature:id=>{
    if(routes.includes(id)){
      if(selected()?.route===id)atlas.fit(true);
      else open({route:id});
      return;
    }
    const feature=byId.get(id);
    if(feature)open({feature});
  },show:()=>{atlas.resize();atlas.paint();},hide:()=>{
    dispose?.();dispose=null;
    if(selected())refresh(false,content.scrollTop);
    atlas.hover(null);atlas.showLayers(false);
  }};
}
