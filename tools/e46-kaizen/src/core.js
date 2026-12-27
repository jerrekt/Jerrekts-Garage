// Pure analysis code: no DOM, so the same file runs in the page and in the node tests.
const CH = [
  // id, label, unit, header patterns (first match wins, in this order)
  ['t','Time','s',[/^time|timestamp|^t$|elapsed|zeit/i]],
  ['mis','Misfire counter','count',[/misfire|aussetzer/i]],
  ['knk','Knock retard','deg',[/knock.*(ret|corr|adapt)|(ret).*knock|^kr\b/i]],
  ['st1','Short trim bank 1','%',[/(short|stft|integrator|controller|lambda int).*(1|a\b)/i]],
  ['st2','Short trim bank 2','%',[/(short|stft|integrator|controller|lambda int).*(2|b\b)/i]],
  ['lt1','Long trim bank 1 (multiplicative)','%',[/(ltft|long|mult|adaptation).*(1|a\b)/i]],
  ['lt2','Long trim bank 2 (multiplicative)','%',[/(ltft|long|mult|adaptation).*(2|b\b)/i]],
  ['rpm','Engine speed','rpm',[/rpm|engine.?speed|drehzahl/i]],
  ['spd','Road speed','km/h',[/vehicle.?speed|road.?speed|^speed|km\/?h|mph/i]],
  ['tps','Throttle','% or deg',[/thrott|\btps\b|drossel/i,/pedal/i]],
  ['load','Load','mg/stroke',[/load|mg\/(stk|str|hub)/i]],
  ['maf','Air flow','kg/h',[/maf|air.?flow|air.?mass|kg\/h/i]],
  ['iat','Intake air temp','°C',[/\biat\b|intake.*temp|air.?temp/i]],
  ['ect','Coolant temp','°C',[/engine.?temp|motor.?temp/i,/\bect\b|\bclt\b|coolant(?!.*(outlet|radiator))|water/i]],
  ['bat','Battery voltage','V',[/batt/i]],
  ['ign','Ignition timing','deg',[/ignition|timing|advance|spark/i]],
];
const chan = id => CH.find(c=>c[0]===id);

// Starting points, not BMW limits. Every one can be edited on the page.
const LIMITS = {
  warmC:75, trimPct:10, bankDiffPct:8, trimHoldS:2, idleRpmMax:1150, idleTpsMax:3, idleSwing:150,
  knockDeg:3, hotC:108, coldAfterMin:12, mafMinAt:1500, gapS:2, wotPct:75, wotDeg:60, lowV:12.8,
};

function parseCSV(text){
  text = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const lines = text.split('\n').filter(l=>l.trim());
  if(lines.length<3) throw new Error('This file has fewer than 3 lines, so there is nothing to read.');
  const count=(l,d)=>l.split(d).length;
  const probe=lines.slice(0,60);
  let delim=',',best=0;
  for(const d of ['\t',';',',']){ const m=probe.map(l=>count(l,d)).sort((a,b)=>a-b)[probe.length>>1]; if(m>best){best=m;delim=d;} }
  if(best<2) throw new Error('No columns found. The file needs commas, semicolons or tabs between values.');
  const split=l=>{ const o=[];let c='',q=false; for(let i=0;i<l.length;i++){const x=l[i]; if(x==='"'){ if(q&&l[i+1]==='"'){c+='"';i++;} else q=!q; } else if(x===delim&&!q){o.push(c.trim());c='';} else c+=x;} o.push(c.trim()); return o; };
  const num=s=>{ if(s===''||s==null) return NaN; if(/^\d{1,2}:\d{2}(:\d{2}([.,]\d+)?)?$/.test(s)){const p=s.replace(',','.').split(':').map(Number);return p.reduce((a,b)=>a*60+b,0);} if(delim!==',') s=s.replace(',','.'); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)?parseFloat(s):NaN; };
  const rows=lines.map(split);
  // Header = last mostly-text row before the first run of mostly-numeric rows.
  const isNum=r=>r.length>=2 && r.filter(x=>!isNaN(num(x))).length>=r.length*0.6;
  const first=rows.findIndex((r,i)=>isNum(r)&&(!rows[i+1]||isNum(rows[i+1])));
  if(first<1) throw new Error(first===0?'The first row is already numbers, so the columns have no names.':'No rows of numbers found.');
  const width=rows[first].length;
  let h=first-1; while(h>0 && rows[h].filter(Boolean).length<width*0.5) h--;
  // A row of units under the names: merge it into the names.
  let names=rows[h];
  if(h>0 && rows[h-1].length===width && rows[h-1].filter(Boolean).length>=width*0.8 && names.every(x=>x.length<=10) && names.some(x=>/^[\[(]?(rpm|%|s|ms|°?c|°?f|v|kg\/h|deg|km\/h|mph)[\])]?$/i.test(x)))
    names=rows[h-1].map((n,i)=>n+' ('+names[i].replace(/[\[\]()]/g,'')+')');
  const data=rows.slice(first).filter(r=>r.length>=width-1).map(r=>names.map((_,i)=>num(r[i])));
  return {names, data, skipped: rows.length-first-data.length};
}

function autoMap(names){
  const used=new Set(), map={};
  for(const [id,,,pats] of CH) for(const p of pats){ const i=names.findIndex((n,k)=>!used.has(k)&&p.test(n)); if(i>=0){map[id]=i;used.add(i);break;} }
  return map;
}
const med=a=>{const b=a.filter(x=>!isNaN(x)).sort((x,y)=>x-y);return b.length?b[b.length>>1]:NaN;};
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:NaN;
const sd=a=>{const m=mean(a);return a.length>1?Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1)):NaN;};
const pct=(a,p)=>{const b=[...a].sort((x,y)=>x-y);return b.length?b[Math.min(b.length-1,Math.floor(p*b.length))]:NaN;};

// Turn the mapped columns into named series in fixed units, and say what was converted.
function build(parsed,map,cyl=6){
  const {names,data}=parsed, notes=[], s={};
  for(const id in map) if(map[id]!=null&&map[id]>=0) s[id]=data.map(r=>r[map[id]]);
  if(!s.t) throw new Error('Pick the time column.');
  if(!s.rpm) throw new Error('Pick the engine speed column.');
  const keep=[]; s.t.forEach((v,i)=>{if(!isNaN(v))keep.push(i);});
  for(const id in s) s[id]=keep.map(i=>s[id][i]);
  const tn=names[map.t]||'', step=med(s.t.slice(1).map((v,i)=>v-s.t[i]));
  if(/\bms\b|milli/i.test(tn)||(!/\bs\b|sec/i.test(tn)&&step>=15)){ s.t=s.t.map(v=>v/1000); notes.push('Time read as milliseconds.'); }
  const t0=s.t[0]; s.t=s.t.map(v=>v-t0);
  for(const id of ['ect','iat']) if(s[id]&&(/°?\bf\b|fahr/i.test(names[map[id]])||(id==='ect'&&pct(s.ect.filter(x=>!isNaN(x)),.9)>130))){ s[id]=s[id].map(v=>(v-32)/1.8); notes.push(chan(id)[1]+' converted from °F.'); }
  if(s.spd&&/mph/i.test(names[map.spd])){ s.spd=s.spd.map(v=>v*1.609344); notes.push('Road speed converted from mph.'); }
  for(const id of ['st1','st2','lt1','lt2']) if(s[id]){ const v=s[id].filter(x=>!isNaN(x)); if(v.length&&v.every(x=>x>0.4&&x<1.7)&&Math.abs(med(v)-1)<0.35){ s[id]=s[id].map(x=>(x-1)*100); notes.push(chan(id)[1]+' read as a factor (1.00 = no correction) and shown in %.'); } }
  if(s.knk){ const v=s.knk.filter(x=>!isNaN(x)); if(v.length&&Math.max(...v.slice(0,50000))<=0&&Math.min(...v.slice(0,50000))<0){ s.knk=s.knk.map(x=>-x); notes.push('Knock retard is negative in the file; shown as positive degrees pulled.'); } }
  // ByteLogger logs throttle as an angle. Keep the degrees and use a degree cutoff for full throttle.
  const tpsDeg=!!s.tps&&/deg|°|angle|winkel/i.test(names[map.tps]||'')&&!/%/.test(names[map.tps]||''); if(tpsDeg) notes.push('Throttle is an angle in degrees in this log.');
  // Air per intake stroke: kg/h x 1e6 mg / (60 min x rpm x cyl/2 intake strokes per rev).
  if(!s.load&&s.maf){ s.load=s.maf.map((m,i)=>s.rpm[i]>300&&!isNaN(m)?m*1e6/(s.rpm[i]*30*cyl):NaN); notes.push(`Load worked out from air flow and engine speed (${cyl} cylinders).`); }
  const trim=(a,b)=>a||b?s.t.map((_,i)=>{const x=a?a[i]:0,y=b?b[i]:0;return isNaN(x)?NaN:x+(isNaN(y)?0:y);}):null;
  s.tr1=trim(s.st1,s.lt1); s.tr2=trim(s.st2,s.lt2); if(!s.tr1)delete s.tr1; if(!s.tr2)delete s.tr2;
  return {s,notes,n:s.t.length,dur:s.t[s.t.length-1],tpsDeg};
}

// Join samples where test(i) is true into events, bridging short breaks.
function runs(t,test,minS,bridge=0.6){
  const out=[];let a=-1,z=-1;
  for(let i=0;i<t.length;i++){ if(test(i)){ if(a<0)a=i; z=i; } else if(a>=0&&t[i]-t[z]>bridge){ if(t[z]-t[a]>=minS)out.push([a,z]); a=-1; } }
  if(a>=0&&t[z]-t[a]>=minS)out.push([a,z]);
  return out;
}
// Idle only counts after 3 s, so revs falling back to idle are not mistaken for hunting.
function settledIdle(s,L){ let since=null; return s.t.map((t,i)=>{ const id=s.rpm[i]>400&&s.rpm[i]<L.idleRpmMax&&(!s.tps||s.tps[i]<=L.idleTpsMax)&&(!s.spd||s.spd[i]<3); if(!id){since=null;return false;} if(since===null)since=t; return t-since>=3; }); }
const RULES = {
  lean:['Running lean','fuel'], rich:['Running rich','fuel'], bank:['Banks disagree','fuel'], misfire:['Misfire counted','fire'],
  hunt:['Idle hunting','idle'], knock:['Knock retard','fire'], mafdrop:['Air flow signal dropped out','signal'],
  volt:['Low system voltage','signal'], hot:['Running hot','heat'], cold:['Never warmed up','heat'], gap:['Logger lost data','signal'], rpmdrop:['Engine speed reading dropped out','signal'],
};
function detect(log,L=LIMITS){
  const {s}=log,t=s.t,ev=[]; const avg=(a,i,j)=>mean(a.slice(i,j+1).filter(x=>!isNaN(x)));
  const add=(rule,i,j,value,text,look)=>ev.push({rule,t0:t[i],t1:t[j],value,text,look,rpm:Math.round(avg(s.rpm,i,j)),ect:s.ect?Math.round(avg(s.ect,i,j)):null});
  const running=i=>s.rpm[i]>400, warm=i=>running(i)&&(!s.ect||s.ect[i]>=L.warmC), wotAt=log.tpsDeg?L.wotDeg:L.wotPct, wot=i=>s.tps&&s.tps[i]>wotAt;
  const settled=settledIdle(s,L);
  for(const [k,b] of [['tr1',1],['tr2',2]]) if(s[k]){
    for(const [i,j] of runs(t,i=>warm(i)&&!wot(i)&&s[k][i]>=L.trimPct,L.trimHoldS)){ const v=avg(s[k],i,j), id=avg(s.rpm,i,j)<L.idleRpmMax;
      add('lean',i,j,v,`Bank ${b} is adding ${v.toFixed(0)}% fuel`, id?'Lean mostly at idle points to a vacuum leak: intake boots, crankcase vent (CCV), oil filler cap. Smoke test it.':'Lean under load points to the airflow meter reading low, or weak fuel pressure.'); }
    for(const [i,j] of runs(t,i=>warm(i)&&!wot(i)&&s[k][i]<=-L.trimPct,L.trimHoldS)){ const v=avg(s[k],i,j);
      add('rich',i,j,v,`Bank ${b} is pulling ${(-v).toFixed(0)}% fuel`,'Check for a leaking injector, high fuel pressure, or an airflow meter reading high.'); }
  }
  if(s.tr1&&s.tr2) for(const [i,j] of runs(t,i=>warm(i)&&!wot(i)&&Math.abs(s.tr1[i]-s.tr2[i])>=L.bankDiffPct,L.trimHoldS)){ const v=avg(s.tr1,i,j)-avg(s.tr2,i,j);
    add('bank',i,j,Math.abs(v),`Bank ${v>0?1:2} needs ${Math.abs(v).toFixed(0)}% more fuel than bank ${v>0?2:1}`,'One bank only: look at that bank\'s oxygen sensor, exhaust leak or injectors, not the airflow meter.'); }
  if(s.mis){ let p=NaN,cur=null; for(let i=0;i<t.length;i++){ const v=s.mis[i]; if(isNaN(v))continue; if(!isNaN(p)&&v>p){ if(cur&&t[i]-t[cur.j]<3){cur.j=i;cur.n+=v-p;} else { if(cur)push(cur); cur={i,j:i,n:v-p}; } } p=v; } if(cur)push(cur);
    function push(c){ add('misfire',c.i,c.j,c.n,`${c.n} misfire${c.n===1?'':'s'} counted`,'Swap the coil and plug to another cylinder and see if the count follows. Rule this out before touching the tune.'); } }
  if(s.knk) for(const [i,j] of runs(t,i=>running(i)&&s.knk[i]>=L.knockDeg,0,1)){ const v=Math.max(...s.knk.slice(i,j+1).filter(x=>!isNaN(x)));
    add('knock',i,j,v,`${v.toFixed(1)}° of timing pulled`,'Do not add timing here. Check fuel octane, intake temperature and lean running first.'); }
  // Idle hunting: rolling 5 s windows at idle.
  { const flags=new Uint8Array(t.length); let a=0; for(let i=0;i<t.length;i++){ while(t[i]-t[a]>5)a++; if(t[i]-t[a]<4||!warm(i))continue; let ok=true,lo=1e9,hi=0; for(let k=a;k<=i;k++){ if(!settled[k]){ok=false;break;} lo=Math.min(lo,s.rpm[k]);hi=Math.max(hi,s.rpm[k]); } if(ok&&hi-lo>=L.idleSwing) for(let k=a;k<=i;k++)flags[k]=1; }
    for(const [i,j] of runs(t,i=>flags[i],3,2)){ const w=s.rpm.slice(i,j+1).filter(x=>!isNaN(x)), v=pct(w,.98)-pct(w,.02); add('hunt',i,j,v,`Idle swings about ${Math.round(v)} rpm`,'Look for a vacuum leak, a dirty idle control valve, or an unstable airflow signal.'+(!s.tps&&!s.spd?' This log has no throttle or road speed, so a tap on the pedal looks the same. Log throttle to be sure.':'')); } }
  if(s.bat) for(const [i,j] of runs(t,i=>running(i)&&s.bat[i]<L.lowV,5)){ const v=Math.min(...s.bat.slice(i,j+1).filter(x=>!isNaN(x))); add('volt',i,j,-v,`${v.toFixed(1)} V with the engine running`,'Low voltage weakens coils and injectors. Check the alternator, belt and battery terminals. Never flash the DME like this.'); }
  if(s.maf) for(const [i,j] of runs(t,i=>s.rpm[i]>=L.mafMinAt&&s.maf[i]<5&&!(s.tps&&s.tps[i]<=L.idleTpsMax),0)) add('mafdrop',i,j,0,'Air flow reads near zero with the engine pulling','Matches the pending P0102 on file. Wiggle the airflow meter plug and check its fuse before buying a sensor.');
  { for(let i=2;i<t.length-1;i++) if(s.rpm[i]<100&&s.rpm[i-1]>900){ let j=i; while(j<t.length-1&&s.rpm[j]<100)j++; if(t[j]-t[i]<1.5&&s.rpm[j]>700) add('rpmdrop',i,j,0,'Engine speed read zero for a moment while running','A speed reading that vanishes for under two seconds is usually a crank sensor or wiring fault.'); i=j; } }
  if(s.ect){ for(const [i,j] of runs(t,i=>s.ect[i]>=L.hotC,3)) {const v=Math.max(...s.ect.slice(i,j+1).filter(x=>!isNaN(x))); add('hot',i,j,v,`Coolant reached ${Math.round(v)} °C`,'Stop and let it cool. Check level, fan and thermostat before driving it again.');}
    if(log.dur>=L.coldAfterMin*60){ const hi=pct(s.ect.filter(x=>!isNaN(x)),.98); if(hi<L.warmC) add('cold',0,t.length-1,hi,`Coolant only reached ${Math.round(hi)} °C in ${Math.round(log.dur/60)} min`,'Thermostat likely stuck open. The DME adds fuel when cold, so fix this before tuning.'); } }
  for(let i=1;i<t.length;i++) if(t[i]-t[i-1]>L.gapS) add('gap',i-1,i,t[i]-t[i-1],`No data for ${(t[i]-t[i-1]).toFixed(1)} s`,'Check the cable and the 1 ms latency setting.');
  return ev.sort((a,b)=>a.t0-b.t0);
}

// Ten-second windows feed the control charts. Only warm, running engine time counts.
const METRICS = {
  trimIdle:['Fuel correction at idle','%','How hard the DME corrects fuel at idle, either way. Lower is better.'],
  trimDrive:['Fuel correction driving','%','The same while driving, full throttle left out. Lower is better.'],
  idle:['Idle wobble','rpm','Spread (standard deviation) of engine speed at idle. Lower is better.'],
  knock:['Timing pulled for knock','deg','Largest knock retard in each window. Lower is better.'],
  misfire:['Misfires','per 10 s','Misfires counted in each window. Lower is better.'],
};
function windows(log,L=LIMITS,W=10){
  const {s}=log,t=s.t,settled=settledIdle(s,L),out={trimIdle:[],trimDrive:[],idle:[],knock:[],misfire:[]}; let i=0;
  while(i<t.length){ const w0=t[i]; let j=i; while(j<t.length&&t[j]-w0<W)j++; const ix=[]; for(let k=i;k<j;k++) if(s.rpm[k]>400&&(!s.ect||s.ect[k]>=L.warmC)) ix.push(k);
    if(j<=i)break;
    if(ix.length>=5&&ix.length>=(j-i)*0.8&&t[j-1]-w0>=W*0.7){
      const g=(a)=>ix.map(k=>a[k]).filter(x=>!isNaN(x));
      const wotAt=log.tpsDeg?L.wotDeg:L.wotPct, tr=[s.tr1,s.tr2].filter(Boolean).map(a=>ix.filter(k=>!(s.tps&&s.tps[k]>wotAt)).map(k=>a[k]).filter(x=>!isNaN(x))).filter(a=>a.length);
      const id=ix.every(k=>settled[k]), drive=ix.every(k=>s.rpm[k]>=L.idleRpmMax);
      // Idle and driving are separate processes, so windows that mix them are left out of the fuel charts.
      if(tr.length&&(id||drive)) out[id?'trimIdle':'trimDrive'].push(Math.max(...tr.map(a=>Math.abs(mean(a)))));
      if(id) out.idle.push(sd(g(s.rpm)));
      if(s.knk&&g(s.knk).length) out.knock.push(Math.max(0,...g(s.knk)));
      if(s.mis){ const m=g(s.mis); let c=0; for(let k=1;k<m.length;k++) if(m[k]>m[k-1])c+=m[k]-m[k-1]; if(m.length)out.misfire.push(c); }
    } i=j; }
  return out;
}
// Individuals chart limits from the baseline: mean +/- 2.66 x average moving range.
function limits(base){ if(base.length<8) return null; const m=mean(base),mr=mean(base.slice(1).map((v,i)=>Math.abs(v-base[i]))); return {mean:m,ucl:m+2.66*mr,lcl:Math.max(0,m-2.66*mr)}; }
// Before/after call: needs enough windows and a shift bigger than the noise (Welch t, |t| >= 3).
function compare(a,b){
  if(a.length<8||b.length<8) return {call:'short',text:'Not enough data',a:mean(a),b:mean(b),na:a.length,nb:b.length};
  const ma=mean(a),mb=mean(b),se=Math.sqrt(sd(a)**2/a.length+sd(b)**2/b.length); const same=Math.abs(ma-mb)<1e-9, k=se>0?(mb-ma)/se:(same?0:Math.sign(mb-ma)*99);
  const call=Math.abs(k)<3?'flat':k<0?'better':'worse';
  return {call,text:{flat:'No clear change',better:'Better',worse:'Worse'}[call],a:ma,b:mb,na:a.length,nb:b.length};
}
// Average total trim by engine speed and load, the table a tuner corrects from.
function fuelMap(log,L=LIMITS){
  const {s}=log, y=s.load?'load':s.maf?'maf':s.tps?'tps':null; if(!y||!(s.tr1||s.tr2)) return null;
  const xe=[500,1000,1500,2000,2500,3000,3500,4000,5000,6000,7000]; const ys=s[y].filter(v=>!isNaN(v)); const top=pct(ys,.995); const raw=top/7, mag=10**Math.floor(Math.log10(raw)), st=[1,2,2.5,5,10].map(k=>k*mag).find(k=>k>=raw); if(!st) return null;
  const ye=Array.from({length:8},(_,i)=>+(i*st).toFixed(3)); const cells=ye.slice(1).map(()=>xe.slice(1).map(()=>({n:0,sum:0})));
  for(let i=0;i<s.t.length;i++){ if(s.ect&&!(s.ect[i]>=L.warmC)) continue; if(s.tps&&s.tps[i]>(log.tpsDeg?L.wotDeg:L.wotPct)) continue; const v=[s.tr1,s.tr2].filter(Boolean).map(a=>a[i]).filter(z=>!isNaN(z)); if(!v.length||isNaN(s[y][i]))continue;
    const cx=xe.findIndex((e,k)=>k<xe.length-1&&s.rpm[i]>=e&&s.rpm[i]<xe[k+1]), cy=Math.min(6,Math.floor(s[y][i]/st)); if(cx<0||cy<0)continue; const c=cells[cy][cx]; c.n++; c.sum+=mean(v); }
  return {y,xe,ye,cells:cells.map(r=>r.map(c=>({n:c.n,v:c.n?c.sum/c.n:null})))};
}
if(typeof module!=='undefined') module.exports={CH,LIMITS,RULES,METRICS,parseCSV,autoMap,build,detect,windows,limits,compare,fuelMap,mean,sd};
