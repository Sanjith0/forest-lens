export const $ = (s, parent = document) => parent.querySelector(s);
export const $$ = (s, parent = document) => [...parent.querySelectorAll(s)];
export const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const escape = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const link = (url, label) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(label)}${icon('external', 13)}</a>`;
const glyphs = {
  box: 'M12 2 21 7v10l-9 5-9-5V7Zm0 20V12M3 7l9 5 9-5M7.5 4.5 16.5 9.5',
  route: 'M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 5h8.5a3.5 3.5 0 1 1 0 7h-11a3.5 3.5 0 0 0 0 7H15',
  compare: 'M3 5h7v14H3ZM14 5h7v14h-7ZM7 9 5 12l2 3M17 9l2 3-2 3',
  seasons: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  ranking: 'M4 18v-4h3v4M11 18V9h3v9M18 18V4h3v14M2 21h20',
  fold: 'M3 5 9 3l6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16M15 5v16',
  external: 'M6 18 18 6M7 6h11v11', right: 'm9 5 7 7-7 7', down:'m5 8 7 7 7-7',
  back: 'M20 12H4M11 5l-7 7 7 7', arrow:'M4 12h16m-7-7 7 7-7 7',
  transfer:'M3 7h17l-4-4M21 17H4l4 4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  x: 'm5 5 14 14M5 19 19 5', plus:'M12 4v16M4 12h16',minus:'M4 12h16',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
  snow: 'M12 2v20m0-16L9 3m3 3 3-3M12 18l-3 3m3-3 3 3M3 7l18 10M6 9 5 5M6 9l-4 1m16 5 1 4m-1-4 4-1M3 17 21 7M6 15l-4-1m4 1-1 4M18 9l4 1m-4-1 1-4',
  stack: 'm2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  fit: 'M9 3H3v6M15 3h6v6M9 21H3v-6m12 6h6v-6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  expand: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M4 4l6 6m4 4 6 6M4 20l6-6m4-4 6-6',
  collapse: 'M5 9h4V5m6 0v4h4M5 15h4v4m6 0v-4h4M3 3l6 6m6 6 6 6M3 21l6-6m6-6 6-6',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.2',
  mountain:'M2 19 10 4l4 8 3-5 6 12ZM7 10l2 2 2-2 3 2',
  lodge:'m3 11 9-8 9 8M5 10v10h14V10m-9 10v-6h4v6',
  lift:'M1 10 23 2M11 6v6m-5 1v4a3 3 0 0 0 3 3h9M9 13h6v4h4l3 4M14 9a1 1 0 1 0 0 .1',
  cable:'M1 8 23 2M12 5v4M4 13q0-4 4-4h8q4 0 4 4v4q0 4-4 4H8q-4 0-4-4ZM4 16h16m-8-7v7',
  gate:'M5 22V3c5-5 8 4 15 0v11c-7 4-10-5-15 0',
  hike:'M3 20h6v-5h6v-5h6M14 4H7v7m0-7 7 7',
  play:'m7 4 13 8-13 8Z', pause:'M8 5v14m8-14v14',
  profile:'M2 21h20M3 17l5-6 3 3 6-9 4 4',
  filter:'M3 6h5m4 0h9M3 18h11m4 0h3M8 3v6m10 6v6M3 12h9m4 0h5m-9-3v6',
  tree:'M12 2 5 13h4l-3 5h12l-3-5h4ZM12 18v4',
};
export function icon(name, size = 18) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[name] || ''}"/></svg>`;
}
export const grades = {
  Green:       {name:'Beginner', short:'Green', desc:'Green circle', color:'#099553'},
  Blue:        {name:'Intermediate', short:'Blue', desc:'Blue square', color:'#116fcb'},
  Black:       {name:'Advanced', short:'Black', desc:'Black diamond', color:'#152023'},
  DoubleBlack: {name:'Expert', short:'Double black', desc:'Double black diamond', color:'#161a20'},
  Extreme:     {name:'Extreme', short:'Extreme', desc:'Extreme terrain', color:'#a7321c'},
  TerrainPark: {name:'Terrain park', short:'Park', desc:'Freestyle terrain', color:'#de7017'},
  Transfer:    {name:'Connection', color:'#647d7b'},
  lift:        {name:'Lift', color:'#d63231'},
  hike:        {name:'Hike', color:'#a96410'},
  gate:        {name:'Access gate', color:'#60736b'},
};
export const level = f => f.kind === 'trail' ? f.difficulty : f.kind;
// Preserve the resort's single directory grouping, but find both ends of
// the two lifts that also serve a different base.
export const servesPeak = (f,peak) => !peak || f.peak===peak ||
  (peak===9 && f.name==='Peak 8 SuperConnect') || (peak===7 && f.name==='BreckConnect Gondola');
export const color = f => grades[level(f)]?.color || '#60736b';
export const mapped = f => !!(f.lines.length || f.polygons.length);
export const hasLine = f => !!f.lines.length;
export const seats = f => ({
  'conveyor':'Learning carpet', 'gondola':'Gondola', 't-bar':f.name.includes('Platter') ? 'Platter' : 'T-bar',
  'double':'Double chair','triple':'Triple chair','quad':'Quad chair','six':'Six-person chair'
}[f.type] || 'Lift');
export const gradeIcon = (grade, size=17) => {
  if (grade==='Transfer') return icon('transfer',size);
  if (['lift','hike','gate'].includes(grade)) return icon(grade,size);
  return `<span class="grade-symbol g-${grade}" aria-hidden="true">${grade==='Extreme'?'EX':grade==='DoubleBlack'?'<i></i><i></i>':'<i></i>'}</span>`;
};
export const unit = {metric:false};
export const feet = m => Math.round(m / .3048).toLocaleString('en-US') + ' ft';
export const elevation = m => unit.metric ? Math.round(m).toLocaleString('en-US') + ' m' : feet(m);
// Both values are printed on the Breck map. Do not re-round between units.
export const publishedHeight = record => unit.metric
  ? record.m.toLocaleString('en-US')+' m' : record.ft.toLocaleString('en-US')+' ft';
export const lengthText = m => {
  if (unit.metric) return m >= 1000 ? (m/1000).toFixed(2)+' km' : Math.round(m)+' m';
  return m>160 ? (m/1609.344).toFixed(2)+' mi' : feet(m);
};
export const dist = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
export const interp = (a,b,f) => a.map((x,i)=>x+(b[i]-x)*f);
export function densify(line, step=18) {
  const out = [line[0]];
  for(let i=1;i<line.length;i++) {
    const a=line[i-1], b=line[i], n=Math.max(1,Math.ceil(dist(a,b)/step));
    for(let j=1;j<=n;j++) out.push(interp(a,b,j/n));
  }
  return out;
}
export function boundsFor(points) {
  const box = [Infinity, Infinity,-Infinity,-Infinity];
  for(const [x,y] of points) {
    box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
    box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
  }
  return box;
}

// The LiDAR plot and the route extract have a common UTM 13N reference.
// Clip each individual segment. Never connect two disjoint pieces at an edge.
export function clipToPlot(features,meta) {
  const [x0,y0]=meta.origin_utm, S=meta.size;
  function clip(a,b) {
    let start=0,end=1;
    for(const [k,lo] of [[0,x0],[1,y0]]) {
      const d=b[k]-a[k];
      if(!d) { if(a[k]<lo||a[k]>lo+S)return null; continue; }
      const t0=(lo-a[k])/d, t1=(lo+S-a[k])/d;
      start=Math.max(start,Math.min(t0,t1)); end=Math.min(end,Math.max(t0,t1));
      if(start>=end)return null;
    }
    return [interp(a,b,start),interp(a,b,end)];
  }
  return features.flatMap(feature=>{
    const lines=[];
    for(const line of feature.lines) {
      let current=null;
      for(let i=1;i<line.length;i++) {
        const part=clip(line[i-1],line[i]);
        if(!part){current=null;continue;}
        if(!current||dist(current.at(-1),part[0])>.01){current=[part[0]];lines.push(current);}
        current.push(part[1]);
      }
    }
    return lines.length ? [{feature,lines:lines.map(l=>densify(l,3))}] : [];
  });
}
