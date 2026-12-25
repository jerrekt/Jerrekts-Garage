// The Car tab: read modules, faults and live values through the bridge. Reading only.
const BR=window.KAIZEN_BRIDGE||null;
const cu={state:null,files:null,err:'',busy:false,progress:null,simReads:{},live:{ecu:'',jobs:null,job:'',rows:null,samples:[],on:false,note:''},order:null};
async function bridge(path,body){
  let r; try{ r=await fetch(path,{method:body?'POST':'GET',headers:{'X-Kaizen-Token':BR.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}); }
  catch(e){ return {ok:false,error:{kind:'down',message:'The bridge is not answering. Its window may have been closed. Start '+CAR.APP_NAME+' again.'}}; }
  try{ return await r.json(); }catch(e){ return {ok:false,error:{kind:'down',message:'The bridge sent something unreadable.'}}; }
}
const runJob=(ecu,job,params)=>bridge('/api/job',{ecu,job,params:params||[]});
const reads=()=>BR&&BR.simulated?(cu.simReads[st.active]=cu.simReads[st.active]||[]):(real.cars[st.active].reads=real.cars[st.active].reads||[]); const saveReads=()=>{ const d=demo; demo=false; try{ return save(); } finally{ demo=d; } }; // real reads go to the real history even while the example is showing; // simulated reads are kept per car, and never saved
const nowTime=()=>{const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
const errLine=e=>e?[e.message,e.detail?h('div',{class:'muted sm',style:'overflow-wrap:anywhere'},e.detail):null]:null;
async function carConnect(){ if(!BR) return; const s=await bridge('/api/state'); if(!s.ok){ cu.state=null; cu.err=s.error.message; } else { cu.state=s; cu.err=''; const f=await bridge('/api/files'); cu.files=f.ok?f.files:[]; } if(view==='car') draw(); }

// Ask every module on this car's list who it is, then for its faults.
async function readCar(){
  if(cu.busy) return; const id=st.active, plan=CAR.planModules(id,cu.files), read={date:today(),time:nowTime(),modules:[]}, target=reads(); // the list is fixed now, so the read is filed under the car it came from
  cu.busy=true; cu.progress={at:0,of:plan.length,name:''}; liveStop(); draw();
  try{ for(const m of plan){
    cu.progress={at:read.modules.length,of:plan.length,name:m.name}; drawProgress();
    const row={id:m.id,name:m.name,ecu:m.ecu,variant:'',state:'ok',note:'',faults:[]};
    if(!m.ecu){ row.state='nofile'; row.note='No file for it in the BMW files folder (looked for '+m.tried.join(', ')+')'; read.modules.push(row); continue; }
    const a=await runJob(m.ecu,'IDENT');
    if(!a.ok){ row.state=a.error.kind==='timeout'?'silent':'error'; row.note=a.error.kind==='timeout'?'No answer':a.error.message+(a.error.detail?' ('+a.error.detail+')':''); read.modules.push(row); if(a.error.kind==='down'||a.error.kind==='port'||a.error.kind==='setup'){ cu.err=a.error.message; break; } continue; }
    row.variant=CAR.variant(a.sets);
    const f=await runJob(m.ecu,'FS_LESEN');
    if(!f.ok){ row.state='error'; row.note='Answered, but the fault read failed: '+f.error.message+(f.error.detail?' ('+f.error.detail+')':''); }
    else { row.faults=CAR.parseFaults(f.sets); const js=CAR.jobStatus(f.sets); if(js&&js!=='OKAY'){ row.state='error'; row.note='The module answered the fault read with '+js; } }
    read.modules.push(row);
  } } finally { cu.busy=false; cu.progress=null; }
  if(read.modules.some(m=>m.state==='ok')){ target.push(read); if(!BR.simulated) saveReads(); }
  else if(!cu.err) cu.err='No module answered. Check the ignition is on, the cable is in the car, and the cable is in the right mode for this car.';
  draw();
}
function drawProgress(){ const p=$('#carProg'); if(p&&cu.progress) p.textContent=`Reading ${cu.progress.at+1} of ${cu.progress.of}: ${cu.progress.name}`; }

// ---- live values
async function liveLoad(ecu){ liveStop(); Object.assign(cu.live,{ecu,jobs:null,job:'',rows:null,samples:[],note:ecu?'Loading the job list':''}); draw(); if(!ecu) return;
  const r=await bridge('/api/jobs?ecu='+encodeURIComponent(ecu)); if(cu.live.ecu!==ecu) return;
  if(!r.ok){ cu.live.note=r.error.message; } else { cu.live.jobs=r.jobs.filter(j=>j.kind==='read'&&/^STATUS_/.test(j.name)); cu.live.blocked=r.jobs.filter(j=>j.kind!=='read').length; cu.live.note=cu.live.jobs.length?'':'This module file has no STATUS read jobs.'; cu.live.job=cu.live.jobs[0]?cu.live.jobs[0].name:''; } draw(); }
async function liveOnce(){ const L=cu.live; if(!L.ecu||!L.job) return false; const r=await runJob(L.ecu,L.job);
  if(!r.ok){ L.note=r.error.message; L.on=false; draw(); return false; }
  L.rows=CAR.liveValues(r.sets); L.note=''; L.samples.push({t:Date.now(),v:Object.fromEntries(L.rows.map(x=>[x.name,x.value]))}); if(L.samples.length>36000) L.samples.shift(); drawLive(); return true; }
async function liveWatch(){ const L=cu.live; if(L.on) return; const run=L.run=(L.run||0)+1; L.on=true; L.samples=[]; draw(); while(L.on&&L.run===run&&view==='car'){ const t=Date.now(); if(!await liveOnce()) break; await new Promise(r=>setTimeout(r,Math.max(100,1000-(Date.now()-t)))); } if(L.run!==run) return; L.on=false; if(view==='car') draw(); } // a watch that was stopped and started again must not leave two loops running
function liveStop(){ cu.live.on=false; }
function liveCsv(){ const L=cu.live; if(!L.samples.length) return; const names=[...new Set(L.samples.flatMap(s=>Object.keys(s.v)))], t0=L.samples[0].t, q=x=>/[",\n]/.test(String(x))?'"'+String(x).replace(/"/g,'""')+'"':String(x??'');
  const unit=n=>{const r=(L.rows||[]).find(x=>x.name===n);return r&&r.unit?` [${r.unit}]`:'';};
  const csv=['Time [s],'+names.map(n=>q(n+unit(n))).join(','),...L.samples.map(s=>((s.t-t0)/1000).toFixed(2)+','+names.map(n=>q(s.v[n])).join(','))].join('\n');
  const a=h('a',{href:URL.createObjectURL(new Blob([csv],{type:'text/csv'})),download:`${st.active}-${L.job}-${BR.simulated?'SIMULATED-':''}${today()}.csv`}); a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000); }
function drawLive(){ const box=$('#liveBox'); if(!box) return; const L=cu.live;
  box.replaceChildren(...[L.rows&&L.rows.length?h('table',{class:'fit'},h('thead',{},h('tr',{},h('th',{},'Value'),h('th',{class:'n'},'Now'),h('th',{},'Unit'))),h('tbody',{},L.rows.map(r=>h('tr',{},h('td',{class:'mono'},r.name),h('td',{class:'n cnt'},String(r.value)),h('td',{class:'muted'},r.unit))))):h('p',{class:'muted'},L.rows?'The job answered with no values.':''),
    L.samples.length?h('p',{class:'muted sm',style:'margin-top:6px'},`${L.samples.length} sample${L.samples.length===1?'':'s'} kept.`):null].filter(Boolean)); }

// ---- vehicle order: does the car have a given factory option?
async function readOrder(){ if(cu.busy) return; const order={rows:[],date:today()+' '+nowTime()}; cu.busy=true; cu.order=order; draw(); try{
  const plan=CAR.planModules(st.active,cu.files).filter(m=>['cas','frm','jbe'].includes(m.id));
  for(const m of plan){ const row={name:m.name,ecu:m.ecu,note:'',raw:[],options:[]}; order.rows.push(row);
    if(!m.ecu){ row.note='No file for it in the BMW files folder (looked for '+m.tried.join(', ')+')'; continue; }
    const j=await bridge('/api/jobs?ecu='+encodeURIComponent(m.ecu)); if(!j.ok){ row.note=j.error.message; continue; }
    const names=CAR.orderJobs(j.jobs); if(!names.length){ row.note='This module file has no job that reads the vehicle order.'; continue; }
    for(const n of names){ const r=await runJob(m.ecu,n); if(!r.ok){ row.note=`${n}: ${r.error.message}`; continue; } const o=CAR.orderOptions(r.sets); if(o.raw.length){ row.raw=o.raw; row.options=o.options; row.job=n; row.note=''; break; } row.note=`${n} answered, but with no option list.`; } }
  } finally { cu.busy=false; } draw(); }

// ---- the tab
// A module's state is shown as a shape plus words, never by colour alone.
const ST_ICON={ok:'●',silent:'○',nofile:'–',error:'!'}, ST_WORD={ok:'Answered',silent:'No answer',nofile:'No file',error:'Error'};
const stIcon=s=>h('span',{class:'st st-'+s,'aria-hidden':'true'},ST_ICON[s]||'');
function drawCar(){ const id=st.active, out=[], B=$('#body'), sim=BR&&BR.simulated; $('#carSel').disabled=$('#bDemo').disabled=$('#bImp').disabled=cu.busy;
  if(!BR){ out.push(h('div',{class:'card'},h('h2',{},'Not connected to a car'),h('p',{style:'margin-top:8px;max-width:72ch'},'This page was opened as a plain file, so it can\'t reach the cable. On the laptop, double-click "'+CAR.APP_NAME+'.cmd" in the program folder. It starts the bridge and opens this page connected.'),h('p',{class:'muted',style:'margin-top:8px;max-width:72ch'},'The bridge only reads. It needs the cable\'s COM port and the folder with BMW\'s module files, both set in bridge\\config.json.'),h('p',{class:'muted',style:'margin-top:8px;max-width:72ch'},CARS[id].link))); return B.replaceChildren(...out); }
  if(!cu.state&&!cu.err){ carConnect(); out.push(h('div',{class:'card'},h('p',{class:'muted'},'Connecting to the bridge.'))); return B.replaceChildren(...out); }
  const s=cu.state, plan=s?CAR.planModules(id,cu.files):[], usable=plan.filter(m=>m.ecu), probs=[];
  if(s&&!sim){ if(!s.ecuPathFound) probs.push(`BMW files folder not found: ${s.ecuPath}. Set "ecuPath" in bridge\\config.json.`); else if(!s.fileCount) probs.push(`No module files (.prg or .grp) in ${s.ecuPath}.`); if(!s.port) probs.push('No cable port set. Set "options.port" in bridge\\config.json, for example COM4.'); }
  if(s&&!CAR.MODULES[id].length) probs.push(`${CARS[id].name} is not set up for reading yet. ${CARS[id].link}`); else if(s&&s.ecuPathFound&&s.fileCount&&!usable.length) probs.push('None of this car\'s module files are in the folder.');
  out.push(h('div',{class:'card'},h('div',{class:'row'},h('h2',{},`Car link: ${CARS[id].name}`),h('span',{class:'tag'},'Read only'),sim?h('span',{class:'tag warn'},'SIMULATED car'):null,h('span',{class:'sp'}),h('button',{onclick:()=>{cu.state=null;cu.err='';draw();}},'Check again')),
    s?h('p',{class:'muted',style:'margin-top:6px;overflow-wrap:anywhere'},sim?'Made-up modules and faults, to show how this works. Nothing here is from your car and none of it is saved.':`Engine: ${s.engine}. Cable: ${s.port||'not set'}. BMW files: ${s.ecuPath} (${s.fileCount} files).`):null,
    cu.err?h('p',{class:'bad',role:'alert',style:'margin-top:8px'},cu.err):null, probs.map(p=>h('p',{class:'callout'},p)),
    s&&!sim?h('p',{class:'muted sm',style:'margin-top:8px;max-width:80ch'},CARS[id].link+' Ignition on, engine off, and close ByteLogger or INPA first: only one program can use the cable.'):null));
  if(!s) return B.replaceChildren(...out);

  // read the whole car
  const R=reads(), last=R[R.length-1], prev=R[R.length-2], right=[]; // left rail: link, read button, module list. Right: the detail
  out.push(h('div',{class:'card'},h('div',{class:'row'},h('h2',{},'Faults in every module'),h('span',{class:'sp'}),cu.busy&&cu.progress?h('span',{class:'muted',id:'carProg',role:'status'},`Reading 1 of ${cu.progress.of}`):null,h('button',{class:'main',disabled:cu.busy||!usable.length,onclick:readCar},last?'Read again':'Read the car')),
    h('p',{class:'muted',style:'margin-top:4px;max-width:80ch'},`Asks ${usable.length} module${usable.length===1?'':'s'} who they are and for their stored faults. Nothing is cleared or changed.`+(plan.length>usable.length?` ${plan.length-usable.length} more on this car's list have no file in the folder.`:''))));
  if(last){ const answered=last.modules.filter(m=>m.state==='ok'), nf=answered.reduce((a,m)=>a+m.faults.length,0);
    const diff=m=>{ const p=prev&&prev.modules.find(x=>x.id===m.id&&x.state==='ok'); return p&&m.state==='ok'?CAR.compareFaults(p.faults,m.faults):null; };
    out.push(h('div',{class:'card'},h('div',{class:'row'},h('h2',{},`Read ${R.length}, ${last.date} ${last.time}`),h('span',{class:'muted sm'},`${answered.length} of ${last.modules.length} modules answered, ${nf} fault${nf===1?'':'s'}`),h('span',{class:'sp'}),h('button',{class:'jump',onclick:async e=>{ try{ await navigator.clipboard.writeText(`${CARS[id].name}, read ${last.date} ${last.time}${sim?' (SIMULATED)':''}\n`+CAR.faultsText(last)); e.target.textContent='Copied'; }catch(x){ e.target.textContent='Copy blocked'; } }},'Copy as text'),sim?null:h('button',{class:'jump',onclick:()=>open(h('h2',{},'Remove this read?'),h('p',{style:'margin:10px 0 16px'},`Read ${R.length} from ${last.date} will be taken out of this car's history. Nothing on the car changes.`),h('div',{class:'row'},h('button',{class:'main',onclick:()=>{R.pop();close();saveReads();draw();}},'Remove'),h('button',{onclick:close},'Cancel')))},'Remove')),
      h('div',{class:'chips'},Object.keys(ST_ICON).map(k=>[k,last.modules.filter(m=>m.state===k).length]).filter(x=>x[1]).map(([k,n])=>h('span',{class:'tag'},stIcon(k),h('b',{},String(n)),' '+ST_WORD[k]))),
      h('div',{class:'scroll'},h('table',{class:'mods',style:'margin-top:8px'},h('thead',{},h('tr',{},h('th',{},'Module'),h('th',{},'Answered as'),h('th',{class:'n'},'Faults'),h('th',{},prev?`Since read ${R.length-1}`:''))),h('tbody',{},last.modules.map(m=>{ const d=diff(m); return h('tr',{},h('td',{},m.name,h('div',{class:'muted sm mono'},m.ecu||'')),h('td',{class:m.state==='ok'?'':'muted'},h('div',{class:'stc'},stIcon(m.state),h('span',{},m.state==='ok'?m.variant||'Answered':m.note))),h('td',{class:'n'+(m.state==='ok'&&m.faults.length?' cnt':' muted')},m.state==='ok'?String(m.faults.length):''),h('td',{},d?[d.added.length?h('span',{class:'bad'},`▲ ${d.added.length} new `):null,d.gone.length?h('span',{class:'good'},`✓ ${d.gone.length} gone`):null,!d.added.length&&!d.gone.length?h('span',{class:'muted'},'No change'):null]:null)); }))))));
    { const c=out[out.length-1]; c.querySelector('.chips').append(h('span',{class:'sp'}),...c.querySelectorAll(':scope>.row>button')); } // the small buttons sit on the counts line, so the heading never wraps around them
    answered.filter(m=>m.faults.length).forEach(m=>{ const d=diff(m);
      right.push(h('div',{class:'card'},h('div',{class:'row'},h('h2',{},m.name),h('span',{class:'muted sm'},`${m.variant}, ${m.faults.length} fault${m.faults.length===1?'':'s'}`)),
        h('div',{class:'scroll'},h('table',{style:'margin-top:8px'},h('thead',{},h('tr',{},h('th',{style:'width:84px'},'Code'),h('th',{style:'width:34%'},'What BMW\'s file says'),h('th',{style:'width:160px'},'State'),h('th',{},'In plain English'))),h('tbody',{},m.faults.map(f=>{ const e=f.pcode?explain(f.pcode):null; return h('tr',{},h('td',{style:'white-space:nowrap'},h('b',{class:'mono'},f.code),f.pcode?h('div',{class:'muted sm mono'},f.pcode):null,d&&d.added.includes(f.code)?h('div',{},h('span',{class:'tag new'},'New')):null),h('td',{},f.text,f.kinds.length?h('div',{class:'muted sm'},f.kinds.join(', ')):null,f.extra.length?h('div',{class:'muted sm'},f.extra.map(x=>`${x.name}: ${x.value}${x.unit?' '+x.unit:''}`).join(', ')):null),h('td',{class:'muted'},f.present||'',f.count!=null?h('div',{class:'sm'},`Seen ${f.count} time${f.count===1?'':'s'}`):null),h('td',{class:'muted'},e&&e.known?[h('div',{style:'color:var(--text)'},e.title),e.check]:f.pcode?'Not in the code list yet.':'No standard code for this one. Paste it to Claude with "Copy as text".')); })))))); });
    if(answered.some(m=>m.faults.length)) right.push(h('p',{class:'muted sm'},'Fault text comes straight from BMW\'s module file, so it can be in German.')); }

  // vehicle order check for the E90 tire warning job
  if(id==='e90'){ const o=cu.order, need=plan.filter(m=>['cas','frm','jbe'].includes(m.id)&&m.ecu).length;
    right.push(h('div',{class:'card'},h('div',{class:'row'},h('h2',{},'Tire warning off: check before coding'),h('span',{class:'sp'}),h('button',{disabled:cu.busy||!need,onclick:readOrder},o?'Read again':'Read the vehicle order')),
      h('p',{class:'muted',style:'margin-top:4px;max-width:80ch'},'Reads the car\'s factory option list from the car access module and the footwell module and looks for option 2VB (tire pressure monitor). Reading only. The coding itself is not in this program yet.'),
      o?o.rows.map(r=>h('div',{class:'find'},h('div',{class:'row'},h('b',{},r.name),r.raw.length?h('span',{class:r.options.includes('2VB')?'':'muted'},r.options.includes('2VB')?'2VB is in the order: the car expects tire sensors':'2VB is not in the order'):null),r.raw.length?[h('div',{class:'muted sm mono',style:'overflow-wrap:anywhere;margin-top:4px'},r.raw.join(' | ')),h('div',{class:'sm',style:'margin-top:4px'},`${r.options.length} options: ${r.options.join(' ')}`)]:h('div',{class:'muted'},r.note))):null,
      o&&o.rows.length>1&&o.rows.every(r=>r.raw.length)&&o.rows[0].options.join()!==o.rows[1].options.join()?h('p',{class:'callout'},'The two modules hold different option lists. Sort that out before any coding.'):null)); }

  // live values
  const L=cu.live;
  right.push(h('div',{class:'card'},h('h2',{},'Live values'),h('p',{class:'muted',style:'margin-top:4px;max-width:80ch'},'Pick a module and one of its STATUS read jobs. Watch reads it about once a second and keeps the samples so you can save them as a CSV for the Logs tab.'),
    h('div',{class:'row',style:'margin-top:10px'},h('select',{style:'width:auto','aria-label':'Module',disabled:L.on,onchange:e=>liveLoad(e.target.value)},h('option',{value:''},'Pick a module'),usable.map(m=>h('option',{value:m.ecu,selected:m.ecu===L.ecu},`${m.name} (${m.ecu})`)),h('option',{disabled:true},'Any other file:'),(cu.files||[]).map(f=>f.replace(/\.(grp|prg)$/i,'')).filter(f=>CAR.okEcu(f)&&!usable.some(m=>m.ecu===f)).sort().slice(0,800).map(f=>h('option',{value:f,selected:f===L.ecu},f))),
      L.jobs&&L.jobs.length?h('select',{style:'width:auto;max-width:340px','aria-label':'Read job',disabled:L.on,onchange:e=>{L.job=e.target.value;L.rows=null;L.samples=[];drawLive();}},L.jobs.map(j=>h('option',{value:j.name,selected:j.name===L.job,title:j.comment},j.name))):null,
      L.job?[h('button',{disabled:L.on,onclick:()=>{L.samples=[];liveOnce();}},'Read once'),L.on?h('button',{class:'main',onclick:()=>{liveStop();draw();}},'Stop'):h('button',{class:'main',onclick:liveWatch},'Watch'),h('button',{onclick:liveCsv},'Save CSV')]:null),
    L.note?h('p',{class:'muted',style:'margin-top:8px'},L.note):null,
    L.jobs?h('p',{class:'muted sm',style:'margin-top:6px'},`${L.jobs.length} STATUS read job${L.jobs.length===1?'':'s'} in this file. ${L.blocked} job${L.blocked===1?' that is':'s that are'} not plain reads ${L.blocked===1?'is':'are'} locked out.`+((L.jobs.find(j=>j.name===L.job)||{}).comment?` ${L.job}: ${(L.jobs.find(j=>j.name===L.job)||{}).comment}`:'')):null,
    h('div',{id:'liveBox',class:'scroll',style:'margin-top:8px'})));
  B.replaceChildren(h('div',{class:'split car'},h('div',{class:'col'},out),h('div',{class:'col'},right))); drawLive(); }
