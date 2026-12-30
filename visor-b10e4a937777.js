/* Observatorio de infraestructura educativa — all processing stays in the browser. */
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=new Intl.NumberFormat('es-PE',{maximumFractionDigits:0});
const decimal=new Intl.NumberFormat('es-PE',{maximumFractionDigits:2});
const n=v=>v==null?'Sin información':fmt.format(v);
const money=v=>v==null?'Sin información':'S/ '+decimal.format(v);
const MM=1e9;
function mm(v){
 if(!Number.isFinite(v))return 'Sin información';
 const value=v/MM, magnitude=Math.abs(value);
 const digits=magnitude>0&&magnitude<0.01?Math.min(10,Math.max(2,Math.ceil(-Math.log10(magnitude))+1)):2;
 return new Intl.NumberFormat('es-PE',{minimumFractionDigits:2,maximumFractionDigits:digits}).format(value);
}
const gapValue=list=>list.some(r=>Number.isFinite(r.gap))?list.reduce((total,r)=>total+(Number.isFinite(r.gap)?r.gap:0),0):list.length?null:0;

const nameCollator=new Intl.Collator('es',{numeric:true});
const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const PRIORITIES=['1: Riesgo','2: Muy Eficiente o VRAEM/Huallaga/Frontera','3: Eficiente o Pobre','4: Poco Eficiente o Rural','5: No Eficiente o Urbano','Brecha cerrada','Sin grupo de prioridad'];
const COLORS=['#df3637','#44ad48','#86652f','#e4b414','#9d66ad','#14618c','#929ba1'];
const SHORT=['1 · Riesgo','2 · Muy eficiente / equidad','3 · Eficiente o pobre','4 · Poco eficiente o rural','5 · No eficiente o urbano','Brecha cerrada','Sin grupo'];
const color=p=>COLORS[PRIORITIES.indexOf(p)]||'#929ba1';
const FILTERS=[['region','Región'],['provinceKey','Provincia'],['districtKey','Distrito'],['dre','DRE'],['ugel','UGEL'],['area','Área censal'],['enrollmentBand','Rango de matrícula'],['levels','Nivel educativo'],['priority','Grupo de prioridad'],['sfl','Saneamiento físico legal'],['intervention','Intervención principal'],['waterQuality','Condición del agua'],['sewerQuality','Condición del alcantarillado'],['powerQuality','Condición de electricidad'],['accessDegree','Grado de accesibilidad']];
const FILTER_NAMES=Object.fromEntries(FILTERS);
const SECTIONS={summary:['Resumen','DIAGNÓSTICO TERRITORIAL','Resumen','Explora las prioridades de intervención y la población atendida.'],intervention:['Intervenciones','NECESIDADES DE INTERVENCIÓN','Dónde se necesita intervenir','Infraestructura, servicios higiénicos, cercos y exposición sísmica.'],enrollment:['Matrícula','DISTRIBUCIÓN DE MATRÍCULA','Matrícula por ámbito','Compara el tamaño de los locales educativos rurales y urbanos según su matrícula total.'],services:['Servicios básicos','AGUA · SANEAMIENTO · ELECTRICIDAD','Servicios básicos','Distingue el acceso al servicio de su condición adecuada o inadecuada.'],access:['Accesibilidad','INGRESOS · CIRCULACIÓN · SEÑALIZACIÓN','Accesibilidad','Consulta los criterios de accesibilidad reportados para cada local.'],detail:['Ficha LL.EE.','DIAGNÓSTICO POR LOCAL','Conoce cada local educativo','Selecciona un punto o busca un código de seis cifras para abrir su diagnóstico.'],ranking:['Orden de prioridad','PRIORIZACIÓN DE LOCALES','Orden de prioridad',''],notes:['Metodología','FUENTES Y DEFINICIONES','Cómo leer el observatorio','Cobertura, criterios y actualización de las bases de infraestructura.']};
let DATA,rows=[],byId,filters={},filtered=[],effective=[],selected=null,section='summary',query='',page=0,sort='rank',pageSize=25;
let map,points,highlight,markers=new Map(),renderVersion=0,baseMaps,activeMap,hoverTip;
let extraFilter=null,searchTimer;
const SEARCH_IDS=['search','tableSearch'];
const BANDS=[['0–5',5],['6–10',10],['11–15',15],['16–20',20],['21–30',30],['31–50',50],['51–100',100],['101–200',200],['201–500',500],['501–1000',1000],['1001+',Infinity]];
const MISSING_BAND='Sin información';
const enrollmentBand=v=>Number.isFinite(v)&&v>=0?(BANDS.find(([,max])=>v<=max)?.[0]||MISSING_BAND):MISSING_BAND;
const scope=r=>normalize(r.area).startsWith('rural')?'Rural':normalize(r.area).startsWith('urban')?'Urbano':'Sin información';
function percent(v,total){
 if(!total)return '—';
 const pct=v/total*100, digits=pct>0&&pct<0.01?3:pct>0&&pct<0.1?2:1;
 return new Intl.NumberFormat('es-PE',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(pct)+'%';
}
const searchBox=id=>$(id+'Suggestions');
function searchTerm(text){return normalize(text.trim()).replace(/\s+/g,' ');}
function nameMatches(name,term){return term.split(' ').every(word=>name.includes(word));}
function validSearchTerm(term){return /^\d{1,6}$/.test(term)||/\p{L}/u.test(term)||/^\d+[\d /.-]*[/-][\d /.-]*$/.test(term)||(/^\d{7,}$/.test(term)&&rows.some(r=>r._name===term));}
function searchMatches(r,term){
 if(!term)return true;
 if(/^\d+$/.test(term)){
  if(term.length===6&&byId?.has(term))return r.id===term;
  if(term.length>6)return r._name===term;
  return r.id.startsWith(term)||r._name===term||r._name.startsWith(term+' ')||r._name.startsWith(term+'/')||r._name.startsWith(term+'-');
 }
 if(!/\p{L}/u.test(term)&&!/^\d+[\d /.-]*[/-][\d /.-]*$/.test(term))return false;
 return nameMatches(r._name,term);
}
function syncSearch(value){const term=searchTerm(value);const invalid=!!term&&!validSearchTerm(term);SEARCH_IDS.forEach(id=>{if($(id).value!==value)$(id).value=value;$(id).setAttribute('aria-invalid',String(invalid));});}
function closeSuggestions(id){const input=$(id);searchBox(id).hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');}
function closeAllSuggestions(){SEARCH_IDS.forEach(closeSuggestions);}
function clearSearch(){clearTimeout(searchTimer);query='';syncSearch('');closeAllSuggestions();}
function applySearch(text,immediate=false){
 clearTimeout(searchTimer);syncSearch(text);
 const run=()=>{query=searchTerm(text);selected=null;page=0;applyFilters(true);};
 if(immediate)run();else searchTimer=setTimeout(run,240);
}
function suggestions(id){
 const input=$(id),box=searchBox(id),term=searchTerm(input.value);
 if(!term){closeSuggestions(id);return;}
 const valid=validSearchTerm(term);
 let found=[];
 if(valid){
   found=rows.filter(r=>passesFilters(r)&&searchMatches(r,term));
   if(!/^\d+$/.test(term))found.sort((a,b)=>Number(!a._name.startsWith(term))-Number(!b._name.startsWith(term))||nameCollator.compare(a._name,b._name)||a.id.localeCompare(b.id));
   else found.sort((a,b)=>Number(!a.id.startsWith(term))-Number(!b.id.startsWith(term))||a.id.localeCompare(b.id));
 }
 const matches=found.slice(0,8);
 box.innerHTML=matches.map((r,i)=>`<button type="button" class="suggestion" role="option" aria-selected="false" id="${id}-option-${i}" data-suggestion="${r.id}"><span><b>${esc(r.id)}</b> · ${esc(r.name)}</span><small>${esc(r.district)} · ${esc(r.region)}</small></button>`).join('')+
  (found.length>8?`<div class="suggestion-message">${n(found.length)} coincidencias. Sigue escribiendo para afinar.</div>`:!found.length?`<div class="suggestion-message">${valid?'No hay locales con esta búsqueda y filtros.':'Escribe un código de hasta 6 cifras o un nombre.'}</div>`:'');
 box.hidden=false;input.setAttribute('aria-expanded','true');input.removeAttribute('aria-activedescendant');
}
function chooseSuggestion(id){
 const r=byId.get(id);if(!r||!passesFilters(r))return;
 applySearch(r.id,true);closeAllSuggestions();selectLocal(r.id,true);
}
function setupSearch(id){
 const input=$(id),box=searchBox(id);
 input.addEventListener('input',()=>{
  const text=input.value;applySearch(text);suggestions(id);SEARCH_IDS.filter(x=>x!==id).forEach(closeSuggestions);
 });
 input.addEventListener('focus',()=>suggestions(id));
 box.addEventListener('mousedown',e=>e.preventDefault());
 box.addEventListener('click',e=>{const option=e.target.closest('[data-suggestion]');if(option)chooseSuggestion(option.dataset.suggestion);});
 input.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closeSuggestions(id);return;}
  if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  if(box.hidden)suggestions(id);
  const options=[...box.querySelectorAll('[data-suggestion]')];let index=options.findIndex(el=>el.getAttribute('aria-selected')==='true');
  if(e.key==='Enter'){
   e.preventDefault();
   if(index>=0)chooseSuggestion(options[index].dataset.suggestion);
   else if(options.length===1)chooseSuggestion(options[0].dataset.suggestion);
   else{applySearch(input.value,true);closeSuggestions(id);}
   return;
  }
  if(!options.length)return;e.preventDefault();
  index=e.key==='ArrowDown'?(index+1)%options.length:index<0?options.length-1:(index-1+options.length)%options.length;
  options.forEach((el,i)=>el.setAttribute('aria-selected',String(i===index)));
  input.setAttribute('aria-activedescendant',options[index].id);options[index].scrollIntoView({block:'nearest'});
 });
}


// Los fragmentos son tramos binarios consecutivos del mismo flujo gzip, no archivos gzip independientes.
async function loadWebPayload(){
 const manifest = JSON.parse($('payload').textContent);
 if (!manifest.parts?.length) throw Error('No se encontró el listado de recursos.');
 const parts = await Promise.all(manifest.parts.map(async part => {
   const response = await fetch(new URL(part.file, document.baseURI));
   if(!response.ok) throw Error('HTTP '+response.status+' al descargar '+part.file+'.');
   const content = await response.arrayBuffer();
   if(content.byteLength !== part.bytes) throw Error('Tamaño incorrecto de '+part.file+'.');
   return content;
 }));
 return JSON.parse(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}

async function boot(){
 try{
  if(!window.DecompressionStream)throw Error('Usa una versión reciente de Chrome, Edge, Firefox o Safari para abrir este archivo.');
  try { DATA = await loadWebPayload(); }
  catch (error) { throw Error('No se pudieron cargar los datos del visor. '+error.message+' Recarga la página o, para abrirlo localmente, usa local/index.html.'); }
  $('payload').remove();rows=DATA.records;
  for(const r of rows){r.provinceKey=r.region+' › '+r.province;r.districtKey=r.provinceKey+' › '+r.district;r._name=searchTerm(r.name);r.enrollmentBand=enrollmentBand(r.enrollment);r.enrollmentGroup=scope(r)+'|'+r.enrollmentBand;r._rank=parseInt(String(r.rank).split(' de ')[0].replace(/[^0-9]/g,''))||Infinity;}
  byId=new Map(rows.map(r=>[r.id,r])); FILTERS.forEach(([f])=>filters[f]=new Set());
  buildControls();$('app').hidden=false;$('loading').hidden=true;initMap();applyFilters(true);
 }catch(e){$('loading').innerHTML='<h2>No se pudo cargar el observatorio</h2><p>'+esc(e.message)+'</p>';console.error(e);}
}

function buildControls(){
 $('tabs').innerHTML=Object.entries(SECTIONS).map(([k,v])=>`<button data-tab="${k}" class="${k===section?'active':''}" aria-pressed="${k===section}">${v[0]}</button>`).join('');
 $('tabs').onclick=e=>{const b=e.target.closest('[data-tab]');if(b)setSection(b.dataset.tab);};
 $('filters').innerHTML=FILTERS.map(([f,label])=>`<details class="filter" id="filter-${f}"><summary>${label}<small id="label-${f}">Todos</small></summary><input type="search" aria-label="Buscar opciones de ${label}" placeholder="Buscar opciones…" data-find="${f}"><button class="all" data-clear="${f}">Todas las opciones</button><div class="options" id="options-${f}"></div></details>`).join('');
 $('filters').addEventListener('change',e=>{if(!e.target.dataset.field)return;const {field,value}=e.target.dataset; e.target.checked?filters[field].add(value):filters[field].delete(value);if(field==='region'){filters.provinceKey.clear();filters.districtKey.clear();}if(field==='provinceKey')filters.districtKey.clear(); selected=null;page=0;applyFilters(true);});
 $('filters').addEventListener('click',e=>{if(e.target.dataset.clear){filters[e.target.dataset.clear].clear();selected=null;page=0;applyFilters(true);}});
 $('filters').addEventListener('input',e=>{if(!e.target.dataset.find)return;const term=normalize(e.target.value);for(const label of $('options-'+e.target.dataset.find).children)label.hidden=!normalize(label.textContent).includes(term);});
 SEARCH_IDS.forEach(setupSearch);
 $('reset').onclick=()=>{Object.values(filters).forEach(s=>s.clear());extraFilter=null;selected=null;clearSearch();page=0;applyFilters(true);};
 $('toggleFilters').onclick=()=>$('sidebar').classList.toggle('open');
 $('csv').onclick=()=>exportData('csv');$('xlsx').onclick=()=>exportData('xlsx');
 $('sort').onchange=e=>{sort=e.target.value;page=0;renderTable();};$('pageSize').onchange=e=>{pageSize=+e.target.value;page=0;renderTable();};
 $('prev').onclick=()=>{page--;renderTable();};$('next').onclick=()=>{page++;renderTable();};
 $('fit').onclick=fitMap;$('fullMap').onclick=()=>{document.querySelector('.map-panel').classList.toggle('expanded');map.invalidateSize();};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.map-panel').classList.contains('expanded')){$('fullMap').click();}});
 document.addEventListener('click',e=>{
  if(!e.target.closest('.local-search'))closeAllSuggestions();
  const chart=e.target.closest('[data-chart]');if(chart)toggleChart(chart.dataset.chart,chart.dataset.value);
  const local=e.target.closest('[data-local]');if(local)selectLocal(local.dataset.local,true);
  const chip=e.target.closest('[data-remove]');if(chip){if(chip.dataset.remove==='query'){clearSearch();}else if(chip.dataset.remove==='extra')extraFilter=null;else filters[chip.dataset.remove].delete(chip.dataset.value);selected=null;page=0;applyFilters(true);}
 });
}

function filterOptions(){
 for(const [f] of FILTERS){
  let source=rows;
  if(f==='provinceKey'||f==='districtKey')source=source.filter(r=>!filters.region.size||filters.region.has(r.region));
  if(f==='districtKey')source=source.filter(r=>!filters.provinceKey.size||filters.provinceKey.has(r.provinceKey));
  let vals=[...new Set(source.flatMap(r=>Array.isArray(r[f])?r[f]:[r[f]]))].sort((a,b)=>String(a).localeCompare(String(b),'es',{numeric:true}));
  if(f==='enrollmentBand')vals=[...BANDS.map(x=>x[0]),MISSING_BAND].filter(v=>vals.includes(v));
  const searchInput=document.querySelector(`[data-find="${f}"]`);const term=normalize(searchInput.value);
  $('options-'+f).innerHTML=vals.map(v=>`<label ${term&&!normalize(v).includes(term)?'hidden':''}><input type="checkbox" data-field="${f}" data-value="${esc(v)}" ${filters[f].has(v)?'checked':''}>${esc(v)}</label>`).join('');
  $('label-'+f).textContent=filters[f].size?filters[f].size+' seleccionados':'Todos';
 }
}
function passesFilters(r){return FILTERS.every(([f])=>!filters[f].size||(Array.isArray(r[f])?r[f].some(x=>filters[f].has(x)):filters[f].has(r[f])))&&(!extraFilter||r[extraFilter.field]===extraFilter.value);}
function passes(r){return searchMatches(r,query)&&passesFilters(r);}
function applyFilters(refit=false){
 filtered=rows.filter(passes); if(selected&&!filtered.some(r=>r.id===selected))selected=null;
 filterOptions();renderChips();renderMap(refit);renderDashboard();
}
function renderChips(){
 $('activeFilters').innerHTML=FILTERS.flatMap(([f,label])=>[...filters[f]].map(v=>`<button class="chip" data-remove="${f}" data-value="${esc(v)}">${label}: ${esc(v)} ×</button>`)).join('')+(query?`<button class="chip" data-remove="query">Búsqueda: ${esc($('search').value)} ×</button>`:'')+(extraFilter?`<button class="chip" data-remove="extra">${esc(extraFilter.label)}: ${esc(extraFilter.field==='enrollmentGroup'?extraFilter.value.replace('|',' · '):extraFilter.value)} ×</button>`:'');
}
function toggleChart(field,value){
 if(filters[field]){filters[field].has(value)?filters[field].delete(value):filters[field].add(value);if(field==='region'){filters.provinceKey.clear();filters.districtKey.clear();}}
 else{extraFilter=extraFilter?.field===field&&extraFilter?.value===value?null:{field,value,label:FIELD_NAMES[field]||field};}
 selected=null;page=0;applyFilters(true);
}
function setSection(k){closeAllSuggestions();section=k;document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===k);b.setAttribute('aria-pressed',String(b.dataset.tab===k));});renderDashboard();if(k!=='notes')requestAnimationFrame(()=>map.invalidateSize());}

function initMap(){
 map=L.map('map',{preferCanvas:true,zoomControl:true,minZoom:4,maxZoom:19}).setView([-9.2,-75.1],5);
 baseMaps={streets:L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri'}),light:L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri'}),satellite:L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri'})};
 for(const layer of Object.values(baseMaps)){let errors=0;layer.on('tileerror',()=>{if(++errors>=3&&layer===activeMap){$('mapWarning').hidden=false;$('mapWarning').textContent='No se pudieron cargar algunas imágenes del mapa. Prueba otra capa; los puntos y datos siguen disponibles.';}});layer.on('load',()=>{if(layer===activeMap&&errors===0)$('mapWarning').hidden=true;});}
 activeMap=baseMaps.streets.addTo(map);points=L.layerGroup().addTo(map);highlight=L.layerGroup().addTo(map);
 L.control.scale({imperial:false,position:'bottomleft'}).addTo(map);hoverTip=L.tooltip({direction:'top',opacity:1,sticky:false});
 for(const radio of document.querySelectorAll('[name=basemap]'))radio.onchange=()=>{map.removeLayer(activeMap);activeMap=baseMaps[radio.value].addTo(map);$('mapWarning').hidden=true;};
 $('showPoints').onchange=e=>{if(e.target.checked)points.addTo(map);else map.removeLayer(points);};
 map.on('click',()=>{if(selected){selected=null;highlight.clearLayers();page=0;renderDashboard();}});
 map.on('movestart',()=>map.closeTooltip(hoverTip));
 $('legend').innerHTML=PRIORITIES.map((p,i)=>`<button data-chart="priority" data-value="${esc(p)}" title="${esc(p)}"><span class="dot" style="background:${COLORS[i]}"></span>${SHORT[i]}</button>`).join('');
}
function tip(r){return `<div class="tip-code">LOCAL ${esc(r.id)}</div><strong class="tip-title">${esc(r.name)}</strong><div class="tip-row">${esc(r.district)} · ${esc(r.region)}</div><div class="tip-row"><span>Prioridad</span><b>${esc(r.priority)}</b></div><div class="tip-row"><span>Matrícula</span><b>${n(r.enrollment)}</b></div><div class="tip-row"><span>Brecha estimada</span><b>${money(r.gap)}</b></div><div class="tip-row"><span>SFL</span><b>${esc(r.sfl)}</b></div><div class="tip-footer">Haz clic para seleccionar este local.</div>`;}
function renderMap(refit){
 const version=++renderVersion;points.clearLayers();highlight.clearLayers();markers.clear();map.closeTooltip(hoverTip);
 const geo=filtered.filter(r=>r.lat!=null);$('mapCount').textContent=`${n(geo.length)} locales con ubicación · ${n(filtered.length-geo.length)} sin coordenadas válidas`;
 document.querySelectorAll('#legend [data-chart]').forEach(b=>b.classList.toggle('on',filters.priority.has(b.dataset.value)));
 let i=0;
 function batch(){
  if(version!==renderVersion)return;
  const end=Math.min(i+2500,geo.length);
  for(;i<end;i++){const r=geo[i];const marker=L.circleMarker([r.lat,r.lon],{radius:4,weight:.55,color:'#ffffff',fillColor:color(r.priority),fillOpacity:.86,bubblingMouseEvents:false});
   marker.on('mouseover',()=>{hoverTip.setLatLng(marker.getLatLng()).setContent(tip(r));map.openTooltip(hoverTip);});
   marker.on('mouseout',()=>map.closeTooltip(hoverTip));
   marker.on('click',()=>selectLocal(r.id,false));marker.addTo(points);markers.set(r.id,marker);
  }
  if(i<geo.length)requestAnimationFrame(batch);else{if(refit)fitMap();if(selected)drawHighlight(byId.get(selected));}
 }
 batch();
}
function fitMap(){const coords=filtered.filter(r=>r.lat!=null).map(r=>[r.lat,r.lon]);if(coords.length)map.fitBounds(coords,{padding:[25,25],maxZoom:13});else map.setView([-9.2,-75.1],5);}
function drawHighlight(r){highlight.clearLayers();if(r.lat!=null)L.circleMarker([r.lat,r.lon],{radius:10,color:'#153f59',fillColor:color(r.priority),fillOpacity:1,weight:3,interactive:false}).addTo(highlight);}
function selectLocal(id,showDetail){
 const r=byId.get(id);if(!r)return;selected=id;page=0;drawHighlight(r);map.closeTooltip(hoverTip);
 if(showDetail&&section!=='ranking')setSection('detail');else renderDashboard();
 if(showDetail&&r.lat!=null)map.setView([r.lat,r.lon],Math.max(map.getZoom(),13));
}

const sum=(field,list=effective)=>list.reduce((s,r)=>s+(typeof r[field]==='number'?r[field]:0),0);
const count=(field,value,list=effective)=>list.filter(r=>r[field]===value).length;
// Indicadores de resumen: los porcentajes usan el universo de la selección actual.
function summaryIndicators(list){
 const total=list.length,risk=list.filter(r=>r.priority==='1: Riesgo'),closed=count('priority','Brecha cerrada',list),totalGap=gapValue(list);
 const indicatorBar=(label,value,kind)=>{
  const proportion=total?100*value/total:0, share=percent(value,total);
  const description=total?`${n(value)} de ${n(total)} locales (${share})`:'No hay locales en la selección';
  return `<div class="summary-bar summary-${kind}"><div class="summary-bar-top"><span>${label}</span><b>${n(value)} (${share})</b></div><div class="summary-track" role="img" aria-label="${esc(description)}"><div class="summary-fill" style="width:${proportion}%"></div></div></div>`;
 };
 return `<section class="summary-locations" aria-label="Locales educativos y estado de la brecha">
  <h3>Locales educativos</h3><strong class="summary-total">${n(total)}</strong>
  <div class="summary-bars">${indicatorBar('En riesgo',risk.length,'risk')}${indicatorBar('Con brecha cerrada',closed,'closed')}</div>
 </section>
 <section class="summary-other" aria-label="Brecha estimada y matrícula">
  <div class="summary-gap" title="${esc(money(totalGap))}"><h3>Brecha estimada</h3><strong class="summary-number">${totalGap==null?'Sin información':'S/ '+mm(totalGap)+' MM'}</strong><small>Miles de millones de soles</small></div>
  <div class="summary-enrollment"><h3>Estudiantes · matrícula</h3><strong class="summary-number">${n(sum('enrollment',list))}</strong><small>Corte de octubre de 2026 · ${n(sum('enrollment',risk))} estudiantes en locales en riesgo</small></div>
 </section>`;
}
function renderDashboard(){
 effective=selected?[byId.get(selected)]:filtered;
 const meta=SECTIONS[section];$('pageTag').textContent=meta[1];$('pageTitle').textContent=meta[2];$('pageSubtitle').textContent=meta[3];$('pageSubtitle').hidden=!meta[3];$('count').textContent=n(effective.length);
 $('csv').title=`Descargar ${n(effective.length)} locales seleccionados`;$('xlsx').title=$('csv').title;$('csv').disabled=$('xlsx').disabled=effective.length===0;
 $('selectedBanner').hidden=!selected;
 if(selected){const r=byId.get(selected);$('selectedBanner').innerHTML=`<span><b>Local ${r.id}</b> · ${esc(r.name)}<br><small>Indicadores, gráficos y exportación corresponden a este local.</small></span><div><button id="showDetail">Ver ficha LL.EE.</button> <button id="clearLocal">Quitar selección ×</button></div>`;$('clearLocal').onclick=()=>{selected=null;highlight.clearLayers();renderDashboard();};$('showDetail').onclick=()=>setSection('detail');}
 $('kpis').innerHTML=summaryIndicators(effective);
 $('enrollmentPanel').hidden=section!=='enrollment';$('enrollmentPanel').innerHTML=section==='enrollment'?enrollmentChart():'';
 $('workspace').hidden=section==='notes';$('kpis').hidden=section==='notes';$('tablePanel').hidden=section==='notes';$('notes').hidden=section!=='notes';$('detailPanel').hidden=section!=='detail';
 $('extraContent').innerHTML='';$('sideContent').innerHTML='';
 if(section==='summary'){
  $('sideContent').innerHTML=chart('Grupo de prioridad','priority',PRIORITIES)+chart('Saneamiento físico legal','sfl',['NO SANEADO','SANEADO','NO REGISTRADO']);
  $('extraContent').innerHTML=chart('Locales por región','region',null,'Todas las regiones de la selección.')+gapByRegionChart()+chart('Fuente del diagnóstico','source',null,'La fecha del diagnóstico puede variar por local.');
 }else if(section==='intervention'){
  $('sideContent').innerHTML=chart('Intervención estructural principal','intervention',['Sustitución total','Sustitución parcial','Reforzamiento','No requiere intervención estructural','Brecha cerrada','Sin información del tipo de intervención'],'Se muestra la intervención de mayor alcance técnico por local.')+chart('Saneamiento físico legal','sfl');
  $('extraContent').innerHTML=chart('Requiere cerco perimétrico','fence',['SÍ','NO','Sin información'])+chart('Requiere servicios higiénicos','toilet',['SÍ','NO','Sin información'])+chart('Amenaza sísmica','seismic');
 }else if(section==='enrollment'){
  $('sideContent').innerHTML=enrollmentSummary()+chart('Locales por ámbito','area',['Rural','Urbana'],'Haz clic en un ámbito para filtrar.');
 }else if(section==='services'){
  $('sideContent').innerHTML=serviceCard('Agua','water')+serviceCard('Alcantarillado sanitario','sewer');
  $('extraContent').innerHTML=serviceCard('Energía eléctrica','power')+chart('Acceso a internet','internet',['SÍ','NO','Sin información'])+chart('Fuente de abastecimiento de agua','waterSource');
  $('extraContent').innerHTML+=chart('Conexión al alcantarillado','sewerSource')+chart('Fuente de energía eléctrica','powerSource');
 }else if(section==='access'){
  $('sideContent').innerHTML=chart('Ingreso principal accesible','entry',['SÍ','NO','Sin información'])+chart('Ingreso accesible a edificaciones','buildingEntry',['SÍ','NO','Sin información']);
  $('extraContent').innerHTML=chart('Circulación vertical accesible','vertical',['SÍ','NO','Sin información'])+chart('Circulación horizontal accesible','horizontal',['SÍ','NO','Sin información'])+chart('Al menos un SS.HH. accesible','accessibleToilet',['SÍ','NO','Sin información'])+chart('Señalización de seguridad','safetySigns',['SÍ','NO','Sin información'])+chart('Señalización podotáctil','tactileSigns',['SÍ','NO','Sin información'])+chart('Grado de accesibilidad','accessDegree')+chart('Tipo de acceso al local','entryType',null,'Combinaciones de opciones marcadas en la base; sin imputación.')+chart('Conexión entre edificaciones','connectionType',null,'Opciones reportadas en la ficha de infraestructura.');
 }else if(section==='detail'){
  if(selected){const r=byId.get(selected);$('sideContent').innerHTML=`<article class="panel"><div class="detail-title"><div class="eyebrow">LOCAL EDUCATIVO ${r.id}</div><h3>${esc(r.name)}</h3><p>${esc(r.region)} / ${esc(r.province)} / ${esc(r.district)}</p><p>${esc(r.town)}</p><br><span class="badge"><span class="dot" style="background:${color(r.priority)}"></span>${esc(r.priority)}</span></div></article>`+detailCard('Prioridad e intervención',r,[['rank','Orden nacional'],['rankRegion','Orden regional'],['rankProvince','Orden provincial'],['rankDistrict','Orden distrital'],['intervention','Intervención principal'],['sfl','Saneamiento físico legal']]);renderDetail(r);}
  else{$('sideContent').innerHTML='<article class="panel empty"><b>Selecciona un local</b>Haz clic en un punto del mapa o en el código de una fila. También puedes buscar por nombre o código en cualquiera de los dos buscadores.<br><br>La ficha se activa solo cuando hay un local seleccionado.</article>';$('detailPanel').innerHTML='';}
 }else if(section==='ranking'){
  $('sideContent').innerHTML=chart('Grupo de prioridad','priority',PRIORITIES)+priorityRankCard();
 }else renderNotes();
 $('tableTitle').textContent=section==='ranking'?'Locales por orden de prioridad':'Locales de la selección';$('tableHint').textContent=section==='ranking'?'Selecciona un código para consultar su orden de prioridad y ubicar el local en el mapa.':'Selecciona un código para consultar su ficha y ubicarlo en el mapa.';renderTable();
}
const FIELD_NAMES={seismic:'Amenaza sísmica',enrollmentGroup:'Ámbito y matrícula',source:'Fuente del diagnóstico',fence:'Cerco perimétrico',toilet:'Servicios higiénicos',internet:'Internet',waterSource:'Fuente de agua',sewerSource:'Conexión al alcantarillado',powerSource:'Fuente de electricidad',entry:'Ingreso principal',buildingEntry:'Ingreso a edificaciones',vertical:'Circulación vertical',horizontal:'Circulación horizontal',accessibleToilet:'SS.HH. accesible',safetySigns:'Señalización de seguridad',tactileSigns:'Señalización podotáctil',entryType:'Tipo de ingreso',connectionType:'Conexión entre edificaciones',waterAccess:'Acceso al agua',sewerAccess:'Acceso al alcantarillado',powerAccess:'Acceso a electricidad'};
function enrollmentStats(list){
 const groups=new Map();
 for(const r of list){const area=scope(r);if(!groups.has(area))groups.set(area,{total:0,students:0,bands:new Map()});const g=groups.get(area);g.total++;g.students+=Number.isFinite(r.enrollment)?r.enrollment:0;g.bands.set(r.enrollmentBand,(g.bands.get(r.enrollmentBand)||0)+1);}
 return groups;
}
function enrollmentChart(){
 if(!effective.length)return '<article class="panel empty">No hay locales con esta combinación de filtros.</article>';
 const stats=enrollmentStats(effective),empty={total:0,students:0,bands:new Map()},rural=stats.get('Rural')||empty,urban=stats.get('Urbano')||empty;
 const series=[['Rural',rural,'rural'],['Urbano',urban,'urban']];
 if(stats.has('Sin información'))series.push(['Sin información',stats.get('Sin información'),'unknown']);
 const bands=BANDS.map(b=>b[0]);if(effective.some(r=>r.enrollmentBand===MISSING_BAND))bands.push(MISSING_BAND);
 const maxPct=Math.max(5,...series.flatMap(([,g])=>bands.map(b=>g.total?100*(g.bands.get(b)||0)/g.total:0)));
 const scale=Math.min(100,Math.ceil(maxPct/5)*5);
 return `<article class="panel enrollment-panel"><div class="panel-heading"><div><h3>Distribución de locales educativos por matrícula y ámbito</h3><p>Participación porcentual dentro de cada ámbito · Base al 21 de diciembre de 2026</p></div></div>
 <div class="enrollment-legend">${series.map(([label,g,cls])=>`<span class="${cls}"><i></i><b>${label}</b> ${percent(g.total,effective.length)} (${n(g.total)} LL.EE.)</span>`).join('')}</div>
 <div class="enrollment-chart"><div class="enrollment-axis"><span>Matrícula</span><span>Participación por ámbito (%) · escala 0–${scale}%</span><span>Participación / locales</span></div>
 ${bands.map(b=>`<div class="enrollment-row ${b==='16–20'||b==='201–500'?'band-divider':''}"><strong>${b}</strong><div class="enrollment-pairs">${series.map(([label,g,cls])=>{const count=g.bands.get(b)||0,pct=g.total?100*count/g.total:0;return `<button class="enrollment-bar ${cls}" data-chart="enrollmentGroup" data-value="${esc(label+'|'+b)}" title="${label}, ${b}: ${percent(count,g.total)} (${n(count)} locales)"><span class="enrollment-track"><span class="enrollment-fill" style="width:${pct/scale*100}%"></span></span><span class="enrollment-value">${percent(count,g.total)} <small>(${n(count)} LL.EE.)</small></span></button>`;}).join('')}</div></div>`).join('')}
 </div><p class="chart-note">Los porcentajes se calculan sobre el total de locales seleccionados dentro de cada ámbito, no sobre el total nacional. Pulsa una barra para filtrar por ámbito y rango. Los rangos se construyen con la matrícula total de cada local, sin duplicar niveles.</p></article>`;
}
function enrollmentSummary(){
 const stats=enrollmentStats(effective);
 return `<article class="panel"><div class="panel-heading"><h3>Matrícula total por ámbito</h3></div><div class="enrollment-summary">${[...stats.entries()].map(([area,g])=>`<div><span>${esc(area)}</span><b>${n(g.students)}</b><small>${n(g.total)} locales · ${percent(g.students,sum('enrollment'))} de estudiantes</small></div>`).join('')||'Sin resultados'}</div></article>`;
}
function priorityRankCard(){
 const fields=[['rank','Nacional'],['rankRegion','Regional'],['rankProvince','Provincial'],['rankDistrict','Distrital']];
 const r=selected?byId.get(selected):null;
 return `<article class="panel priority-rank-panel" id="priorityRankCard"><div class="panel-heading"><h3>Orden de prioridad</h3></div><div class="rank-card-content">
 ${r?`<div class="rank-local"><b>${esc(r.id)} · ${esc(r.name)}</b><small>${esc(r.region)} / ${esc(r.province)} / ${esc(r.district)}</small></div>`:'<p class="rank-instruction">Selecciona un local para ver su orden de prioridad</p>'}
 <dl class="rank-values">${fields.map(([f,label])=>`<div><dt>${label}</dt><dd>${r?esc(r[f]??'Sin información'):'—'}</dd></div>`).join('')}</dl>
 </div></article>`;
}
function gapByRegionStats(list){
 const grouped=new Map();
 for(const r of list){const key=r.region??'Sin información';if(!grouped.has(key))grouped.set(key,{region:key,gap:0,known:0,missing:0});
  const g=grouped.get(key);if(Number.isFinite(r.gap)){g.gap+=r.gap;g.known++;}else g.missing++;
 }
 return [...grouped.values()].sort((a,b)=>Number(b.known>0)-Number(a.known>0)||b.gap-a.gap||nameCollator.compare(a.region,b.region));
}
function gapByRegionChart(){
 const groups=gapByRegionStats(effective);
 const max=Math.max(0,...groups.map(g=>Math.max(0,g.gap)))||1;
 return `<article class="panel gap-region-chart"><div class="panel-heading"><h3>Brecha estimada por región (MM)</h3></div>
 ${groups.length?`<div class="chart-body">${groups.map(g=>`<button class="bar-row ${filters.region.has(g.region)?'chosen':''}" data-chart="region" data-value="${esc(g.region)}" title="${esc(g.region)}: ${g.known?money(g.gap):'Sin información'}"><span class="bar-label">${esc(g.region)}</span><span class="bar-track"><span class="gap-bar-fill" style="width:${g.known?100*Math.max(0,g.gap)/max:0}%"></span></span><span class="bar-number">${g.known?mm(g.gap):'S/I'}</span></button>`).join('')}</div>`:'<div class="empty">No hay locales con esta combinación de filtros.</div>'}
 <p class="chart-note">Miles de millones de soles (MM). Suma de la brecha disponible de los locales de cada región. Haz clic para filtrar.</p></article>`;
}
function chart(title,field,order=null,note='Haz clic en una categoría para filtrar.'){return `<article class="panel"><div class="panel-heading"><h3>${title}</h3></div>${chartBody(field,order)}<p class="chart-note">${note}</p></article>`;}
function chartBody(field,order=null){
 if(!effective.length)return '<div class="empty">No hay locales con esta combinación de filtros.</div>';
 const counts=new Map();effective.forEach(r=>{const v=r[field]??'Sin información';counts.set(v,(counts.get(v)||0)+1);});
 let keys=order?[...order,...[...counts.keys()].filter(x=>!order.includes(x))]:[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a));
 const max=Math.max(1,...counts.values());
 return '<div class="chart-body">'+keys.map((v,i)=>{const value=counts.get(v)||0;const on=filters[field]?.has(v)||(extraFilter?.field===field&&extraFilter?.value===v);const c=field==='priority'?color(v):v==='NO'||v==='Inadecuado'?'#cc7164':v==='Sin información'||v==='NO REGISTRADO'?'#9aa9b2':field==='sfl'?'#247284':i%2?'#4e929b':'#187582';return `<button class="bar-row ${on?'chosen':''}" data-chart="${field}" data-value="${esc(v)}" title="${esc(v)}: ${n(value)} (${decimal.format(value/effective.length*100)}%)"><span class="bar-label">${field==='priority'?'<span class="dot" style="background:'+c+'"></span>':''}${esc(v)}</span><span class="bar-track"><span class="bar-fill" style="display:block;width:${value/max*100}%;background:${c}"></span></span><span class="bar-number">${n(value)}</span></button>`;}).join('')+'</div>';
}
function serviceCard(title,prefix){return `<article class="panel"><div class="panel-heading"><h3>${title}</h3></div><div class="metric-line"><div><strong>${n(count(prefix+'Access','SÍ'))}</strong>Con acceso</div><div class="bad"><strong>${n(effective.length-count(prefix+'Access','SÍ'))}</strong>Sin acceso / sin información</div></div>${chartBody(prefix+'Quality',['Adecuado','Inadecuado','Sin información'])}<p class="chart-note">Condición del servicio según PNIE · Clic para filtrar.</p></article>`;}
function renderTable(){
 let sorted=effective.slice().sort((a,b)=>sort==='rank'?a._rank-b._rank||a.id.localeCompare(b.id):sort==='gap'||sort==='enrollment'?(b[sort]??-1)-(a[sort]??-1):String(a[sort]).localeCompare(String(b[sort]),'es',{numeric:true}));
 const pages=Math.max(1,Math.ceil(sorted.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
 $('tableBody').innerHTML=sorted.slice(page*pageSize,(page+1)*pageSize).map(r=>`<tr><td><button data-local="${r.id}" aria-label="Ver local ${r.id}">${r.id}</button></td><td>${esc(r.name)}</td><td>${esc(r.region)}<small>${esc(r.district)}</small></td><td><span class="dot" style="background:${color(r.priority)}"></span>${esc(r.priority)}</td><td>${n(r.enrollment)}</td><td>${money(r.gap)}</td><td>${esc(r.rank)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No hay locales. Quita alguno de los filtros para ampliar la búsqueda.</td></tr>';
 $('pageInfo').textContent=`${sorted.length?n(page*pageSize+1):'0'}–${n(Math.min((page+1)*pageSize,sorted.length))} de ${n(sorted.length)} · Página ${page+1} de ${pages}`;$('prev').disabled=page===0;$('next').disabled=page===pages-1;
}
function detailCard(title,r,fields){return `<article class="panel"><div class="panel-heading"><h3>${title}</h3></div><div class="detail-grid" style="display:block"><dl>${fields.map(([f,label])=>`<div><dt>${label}</dt><dd>${Array.isArray(r[f])?esc(r[f].join(' · ')||'Sin información'):typeof r[f]==='number'?(f==='ratio'?decimal.format(r[f]*100):['lat','lon'].includes(f)?r[f].toFixed(6):decimal.format(r[f])):esc(r[f]??'Sin información')}</dd></div>`).join('')}</dl></div></article>`;}
function renderDetail(r){
 const groups=[['Ubicación y servicio educativo',[['id','Código local'],['ubigeo','Ubigeo'],['town','Centro poblado'],['area','Área censal'],['dre','DRE'],['ugel','UGEL'],['levels','Niveles / modalidades'],['lat','Latitud'],['lon','Longitud']]],['Infraestructura y contexto',[['gap','Brecha estimada (S/)'],['enrollment','Matrícula'],['roof','Área techada (m²)'],['demolition','Área de demolición (m²)'],['ratio','Ratio de demolición (%)'],['efficiency','Estudiantes por millón de soles'],['poverty','Pobreza promedio (%)'],['seismic','Amenaza sísmica'],['source','Fuente del diagnóstico']]],['Intervenciones necesarias',[['total','Sustitución total'],['partial','Sustitución parcial'],['incremental','Reforzamiento incremental'],['conventional','Reforzamiento convencional'],['fence','Cerco perimétrico'],['toilet','Servicios higiénicos']]],['Servicios básicos · diciembre 2025',[['waterSource','Abastecimiento de agua'],['waterAccess','Acceso a agua'],['waterQuality','Condición del agua'],['sewerSource','Conexión al alcantarillado'],['sewerQuality','Condición del alcantarillado'],['powerSource','Abastecimiento de electricidad'],['powerQuality','Condición de electricidad'],['internet','Acceso a internet']]],['Accesibilidad · diciembre 2025',[['entry','Ingreso principal'],['buildingEntry','Ingreso a edificaciones'],['vertical','Circulación vertical'],['horizontal','Circulación horizontal'],['accessibleToilet','Servicios higiénicos accesibles'],['safetySigns','Señalización de seguridad'],['tactileSigns','Señalización podotáctil'],['accessDegree','Grado de accesibilidad']]]];
 $('detailPanel').innerHTML='<div class="detail-grid">'+groups.map(([title,fields])=>detailCard(title,r,fields)).join('')+'</div>'+`<details class="panel prose" style="margin-top:18px"><summary>Consultar campos de las bases del local</summary>${['brecha','servicios','accesibilidad'].map((name,i)=>{const idx=r[['bidx','sidx','aidx'][i]];if(idx==null)return `<h4>${name}</h4><p>Sin registro vinculado.</p>`;const raw=DATA.raw[name];return `<h4>${name}</h4><table><tbody>${raw.headers.map((h,j)=>`<tr><td>${esc(h)}</td><td>${esc(raw.rows[idx][j]??'Sin información')}</td></tr>`).join('')}</tbody></table>`;}).join('')}</details>`;
}

const EXPORT_FIELDS=[['id','Código local'],['name','Nombre del local educativo'],['region','Región'],['province','Provincia'],['district','Distrito'],['town','Centro poblado'],['ubigeo','Ubigeo'],['dre','DRE'],['ugel','UGEL'],['area','Área censal'],['lat','Latitud'],['lon','Longitud'],['levels','Niveles / modalidades'],['enrollment','Matrícula (corte octubre 2026)'],['priority','Grupo de prioridad'],['sfl','Estado SFL'],['gap','Brecha estimada (S/)'],['rank','Orden nacional'],['rankRegion','Orden regional'],['rankProvince','Orden provincial'],['rankDistrict','Orden distrital'],['intervention','Intervención principal'],['total','Sustitución total'],['partial','Sustitución parcial'],['incremental','Reforzamiento incremental'],['conventional','Reforzamiento convencional'],['fence','Requiere cerco perimétrico'],['toilet','Requiere servicios higiénicos'],['seismic','Amenaza sísmica'],['poverty','Pobreza promedio (%)'],['roof','Área techada (m²)'],['demolition','Área demolición (m²)'],['source','Fuente del diagnóstico'],['waterSource','Fuente de agua'],['waterAccess','Acceso a agua'],['waterQuality','Condición del agua'],['sewerSource','Conexión al alcantarillado'],['sewerAccess','Acceso al alcantarillado'],['sewerQuality','Condición del alcantarillado'],['powerSource','Fuente de electricidad'],['powerAccess','Acceso a electricidad'],['powerQuality','Condición de electricidad'],['internet','Internet'],['entry','Ingreso principal accesible'],['buildingEntry','Ingreso accesible a edificaciones'],['vertical','Circulación vertical accesible'],['horizontal','Circulación horizontal accesible'],['accessibleToilet','SS.HH. accesible'],['safetySigns','Señalización de seguridad'],['tactileSigns','Señalización podotáctil'],['accessDegree','Grado de accesibilidad']];
const exportValue=v=>Array.isArray(v)?v.join(' | '):v==null?'':v;
const safeCsv=v=>{v=String(exportValue(v));if(/^[=+@\t\r]/.test(v)||(/^-/ .test(v)&&!/^-[0-9.]+$/.test(v)))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';};
function downloadBlob(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);}
async function exportData(type){
 const selection=effective.slice();if(!selection.length)return;$('status').textContent=`Preparando ${n(selection.length)} locales…`;
 await new Promise(resolve=>setTimeout(resolve,30));
 try{
  const stamp=new Date().toISOString().slice(0,10),name='locales_seleccion_'+stamp;
  if(type==='csv'){
   const chunks=['\ufeff'+EXPORT_FIELDS.map(x=>safeCsv(x[1])).join(';')+'\r\n'];
   for(let i=0;i<selection.length;i+=2000){chunks.push(selection.slice(i,i+2000).map(r=>EXPORT_FIELDS.map(([f])=>safeCsv(r[f])).join(';')).join('\r\n')+'\r\n');await new Promise(resolve=>setTimeout(resolve,0));}
   downloadBlob(new Blob(chunks,{type:'text/csv;charset=utf-8'}),name+'.csv');
  }else{
   const wb=XLSX.utils.book_new();const table=[EXPORT_FIELDS.map(x=>x[1]),...selection.map(r=>EXPORT_FIELDS.map(([f])=>exportValue(r[f])))];
   const ws=XLSX.utils.aoa_to_sheet(table,{dense:true});ws['!autofilter']={ref:XLSX.utils.encode_range({r:0,c:0},{r:table.length-1,c:EXPORT_FIELDS.length-1})};ws['!cols']=EXPORT_FIELDS.map((_,i)=>({wch:i===1?45:i<3?15:23}));XLSX.utils.book_append_sheet(wb,ws,'Locales seleccionados');
   const meta=[['Observatorio de infraestructura educativa'],['Fecha de exportación',new Date().toISOString()],['Locales',selection.length],['Código seleccionado',selected||'Ninguno'],['Búsqueda',query],['Filtros',JSON.stringify(Object.fromEntries(Object.entries(filters).map(([k,v])=>[k,[...v]])))],['Filtro de gráfico',extraFilter?JSON.stringify(extraFilter):'Ninguno'],['Infraestructura y prioridad','21 de diciembre de 2026'],['Padrón y matrícula','Octubre 2026'],['SFL','Diciembre 2026'],['Servicios básicos','Diciembre 2025'],['Accesibilidad','Diciembre 2025'],['Nota','El archivo conserva códigos de local como texto y exporta las variables integradas del visor. El panel lateral enlaza a la carpeta de referencia; las fechas de las fuentes se indican por separado.'],...DATA.sources.map(s=>['Fuente',s.name])];
   XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(meta),'Fuentes y filtros');
   XLSX.writeFile(wb,name+'.xlsx',{compression:true});
  }
  $('status').textContent=`Descarga preparada: ${n(selection.length)} locales (${type.toUpperCase()}).`;
 }catch(e){$('status').textContent='No se pudo exportar: '+e.message;console.error(e);}
}
function renderNotes(){
 $('notes').innerHTML=`<div class="notes-grid"><article class="panel prose"><h3>Tres fuentes, un código de local</h3><p>Se usa la base de brecha como universo principal. Servicios básicos y accesibilidad se unen mediante el código de local de seis cifras, conservando sus ceros iniciales. Cada local se cuenta una sola vez.</p><table><tbody><tr><td>Locales del universo</td><td>${n(rows.length)}</td></tr><tr><td>Vinculados a servicios básicos</td><td>${n(DATA.qa.matched_services)}</td></tr><tr><td>Vinculados a accesibilidad</td><td>${n(DATA.qa.matched_accessibility)}</td></tr><tr><td>Sin coordenadas válidas</td><td>${n(DATA.qa.invalid_coordinates.length)}</td></tr></tbody></table><p>Los locales sin coordenadas válidas siguen incluidos en los indicadores, tablas y exportaciones. El mapa incluye todos los locales georreferenciados de la selección, sin limitarlo a una muestra de 6.000 puntos.</p><p>La matrícula suma todas las modalidades reportadas en la base de brecha. La sección Matrícula muestra la proporción de locales de cada rango dentro de su propio ámbito; los porcentajes y conteos se actualizan con la selección. Un local puede atender varios niveles; sus subtotales no deben sumarse para obtener el universo.</p><p><b>Infraestructura y prioridad:</b> 21 de diciembre de 2026. <b>Padrón y matrícula:</b> octubre de 2026. <b>SFL:</b> diciembre de 2026. <b>Servicios básicos y accesibilidad:</b> diciembre de 2025 (bases conservadas del visor anterior). La fecha específica del diagnóstico figura en cada ficha. Los locales de 2026 sin correspondencia en 2025 se muestran sin información, no se imputan.</p></article>
 <article class="panel prose"><h3>Cómo explorar</h3><ol><li>Combina opciones dentro de cada filtro. Dentro del mismo filtro se usa «o»; entre filtros se usa «y».</li><li>Los filtros de provincia y distrito dependen del territorio elegido. Cambiar región limpia las provincias y distritos seleccionados.</li><li>Los gráficos son filtros: pulsa una categoría para activarla y vuelve a pulsar para quitarla. Las categorías de un mismo filtro lateral se pueden combinar; los demás gráficos aplican un filtro adicional a la vez.</li><li>Pasa el cursor sobre un punto para ver su resumen. Haz clic para que los indicadores y la exportación correspondan a ese local.</li><li>Haz clic en el fondo del mapa o en «Quitar selección» para volver al conjunto filtrado. «Limpiar todo» elimina todos los filtros.</li><li>Descarga la selección en CSV o Excel. El enlace lateral lleva a la carpeta de referencia de las bases.</li></ol></article>
 <article class="panel prose"><h3>Grupos de prioridad</h3><p><b>1 · Riesgo.</b> Ratio de demolición mayor o igual a 70%; dentro del grupo, orden por eficiencia.</p><p><b>2 · Muy eficiente / VRAEM, frontera o Huallaga.</b> Equidad territorial o al menos 44 estudiantes beneficiados por millón invertido.</p><p><b>3 · Eficiente o pobre.</b> Pobreza superior a 50% o entre 21 y 44 estudiantes por millón invertido.</p><p><b>4 · Poco eficiente o rural.</b> Localización rural o entre 12 y 21 estudiantes por millón invertido.</p><p><b>5 · No eficiente o urbano.</b> Equidad urbana o menos de 12 estudiantes por millón invertido.</p><p>En los grupos 2–5 se utiliza el orden por estudiantes en riesgo indicado por la fuente. Las categorías y órdenes se importan de la base oficial; no se recalculan con los filtros.</p><p><b>Sin grupo.</b> Información por revisar, faltante o ausencia de matrícula.</p><p><b>Brecha cerrada.</b> Sin intervención requerida según la fuente.</p></article>
 <article class="panel prose"><h3>Necesidades de intervención</h3><p>Para el gráfico principal se asigna una sola categoría, priorizando el mayor alcance: sustitución total → sustitución parcial → reforzamiento. La ficha muestra las necesidades de intervención de la base de brecha, que pueden coexistir.</p><p><b>Sustitución total:</b> 70% o más de área techada en muy alto riesgo de colapso.</p><p><b>Sustitución parcial:</b> menos de 70%, con intervención en edificaciones en mal estado.</p><p><b>Reforzamiento:</b> incluye incremental y convencional.</p><p>«No requiere intervención estructural» no equivale a «Brecha cerrada»: pueden persistir necesidades no estructurales, de servicios, accesibilidad o ampliación.</p><p>El conteo «sin información» del diagnóstico no es equivalente a «sin grupo de prioridad», que incluye otros casos.</p></article>
 <article class="panel prose"><h3>Servicios y saneamiento físico legal</h3><p>El acceso al agua, alcantarillado o electricidad se distingue de la condición del servicio según PNIE. Un local con acceso puede tener un servicio inadecuado. Se conservan las clasificaciones de los archivos originales.</p><p><b>Saneado:</b> titularidad inscrita a favor del Ministerio de Educación. <b>No saneado:</b> la titularidad no figura inscrita a su favor. <b>No registrado:</b> no se dispone de información de la titularidad.</p><p>Los valores faltantes se muestran como «Sin información»; no se convierten en «NO» ni en cero para las fichas. En las sumas se agregan únicamente los valores numéricos disponibles.</p></article>
 <article class="panel prose"><h3>Accesibilidad y actualización</h3></article></div>`;
}
boot();
