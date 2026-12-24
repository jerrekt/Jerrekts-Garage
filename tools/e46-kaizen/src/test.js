const c=require('./core.js'),{simLog}=require('./sim.js'),A=require('assert');
const go=(txt,m)=>{const p=c.parseCSV(txt);const l=c.build(p,m||c.autoMap(p.names));return l;};
const kinds=l=>{const o={};c.detect(l).forEach(e=>o[e.rule]=(o[e.rule]||0)+1);return o;};
const p=c.parseCSV(simLog()); const m=c.autoMap(p.names); console.log(Object.fromEntries(Object.entries(m).map(([k,i])=>[k,p.names[i]])));
A.equal(Object.keys(m).length,14);
const bad=go(simLog()); console.log('faulty',kinds(bad)); for(const k of ['lean','hunt','knock','misfire','mafdrop'])A(kinds(bad)[k],k); for(const k of ['rich','bank','hot','gap','rpmdrop','cold'])A(!kinds(bad)[k],k);
const ok=go(simLog({leak:2,hunt:20,knock:0,misfire:false,mafdrop:false,seed:5})); console.log('healthy',kinds(ok)); A.deepEqual(kinds(ok),{});
const wa=c.windows(bad),wb=c.windows(ok); for(const k in wa){const r=c.compare(wa[k],wb[k]);console.log(k,wa[k].length,r.call,r.a.toFixed(2),r.b.toFixed(2));A.equal(r.call,'better');A.equal(c.compare(wb[k],wa[k]).call,'worse');}
const ok2=c.windows(go(simLog({leak:2,hunt:20,knock:0,misfire:false,mafdrop:false,seed:9}))); for(const k in wb)A.equal(c.compare(wb[k],ok2[k]).call,'flat',k);
// format variants: preamble, semicolon + decimal comma, ms time, units row, F, factor trims, negative knock, mm:ss
const v=['Logger v1','Car;E46','Timestamp;Engine speed;Coolant;STFT 1;Knock retard','ms;rpm;F;;deg']; for(let i=0;i<200;i++)v.push(`${i*100};800,5;194,0;1,15;-4,0`);
const l=go(v.join('\n')); console.log(l.notes,l.dur,l.s.rpm[0],l.s.ect[0],l.s.tr1[0],l.s.knk[0]); A(Math.abs(l.dur-19.9)<1e-6&&l.s.rpm[0]===800.5&&Math.abs(l.s.ect[0]-90)<.01&&Math.abs(l.s.tr1[0]-15)<.01&&l.s.knk[0]===4);
A.equal(c.windows(go('Time,RPM\n'+Array.from({length:300},(_,i)=>`0:${String(Math.floor(i/60)).padStart(2,'0')}:${String(i%60).padStart(2,'0')},800`).join('\n'))).idle.length>5,true);
for(const b of ['','a,b\n1,2','1,2\n3,4\n5,6','hello\nthere\nfriend'])A.throws(()=>go(b));
A.throws(()=>go('Foo,RPM\n1,2\n2,3\n3,4'),/time/);
// one bank rich, a gap, hot, crank dropout
let q=['Time (s),RPM,ECT (C),STFT 1,STFT 2'];for(let i=0;i<600;i++){if(i>300&&i<340)continue;q.push(`${i/10},${i>=100&&i<105?0:2500},${i>500?110:90},${-14},${1}`);} const kq=kinds(go(q.join('\n')));console.log(kq);for(const k of ['rich','bank','gap','hot','rpmdrop'])A(kq[k],k);
const f=c.fuelMap(bad);console.log(f.y,f.ye,f.cells.map(r=>r.map(x=>x.n?x.v.toFixed(0):'.').join(' ')).join('\n'));
// ByteLogger's column layout (header copied from its sample logs; the rows here are made up)
{ const hd='TIME [s],Engine Speed [RPM],Engine Temp [deg C],Oil Temp [deg C],Intake Air Temp [deg C],Coolant Outlet Temp [deg C],Battery Voltage [V],Vehicle Speed [kph],Throttle Angle [deg],Pedal Angle [deg],Ignition Advance [deg BTDC],Lambda Integrator (Bank 1),Lambda Integrator (Bank 2),Injection Time [ms],Mass Air Flow [kg/hr]';
  const rows=[hd]; for(let i=0;i<1500;i++){ const t=(i*0.12).toFixed(2), idle=i<700, wot=i>1300; rows.push([t,idle?720+(i%5):wot?5000:2500,90,95,20,60,i>900&&i<1000?12.1:13.4,idle?0:60,idle?0:wot?78:12,idle?0:wot?80:14,idle?6:25,idle?1.13:wot?1.2:1.01,idle?1.12:wot?1.2:1.0,2.4,idle?14:wot?400:60].join(',')); }
  const P=c.parseCSV(rows.join('\n')), M=c.autoMap(P.names), nm=k=>P.names[M[k]]; console.log(Object.fromEntries(Object.keys(M).map(k=>[k,nm(k)])));
  A.equal(nm('ect'),'Engine Temp [deg C]'); A.equal(nm('tps'),'Throttle Angle [deg]'); A.equal(nm('bat'),'Battery Voltage [V]'); A.equal(nm('st2'),'Lambda Integrator (Bank 2)'); A.equal(nm('iat'),'Intake Air Temp [deg C]'); A.equal(nm('maf'),'Mass Air Flow [kg/hr]'); A.equal(nm('spd'),'Vehicle Speed [kph]');
  const Lg=c.build(P,M); console.log(Lg.notes); A(Lg.tpsDeg); A(Math.abs(Lg.s.load[0]-14e6/(720*180))<0.01); A(Math.abs(Lg.s.tr1[0]-13)<0.01);
  const k=kinds(Lg); console.log(k); A(k.lean>=1&&k.volt===1); A.equal(Object.keys(k).length,2,'wide-open 20% trim must not be flagged');
  const w=c.windows(Lg); A(w.trimIdle.length>5&&w.trimDrive.length>3&&Math.max(...w.trimDrive)<2); A.equal(c.fuelMap(Lg).y,'load'); }
// Engine speed and trims only: hunting is flagged, with the caveat about the pedal
{ const r=['TIME [s],Engine Speed [RPM],Lambda Controller Integrator (Bank 1),Lambda Controller Integrator (Bank 2)']; for(let i=0;i<600;i++)r.push(`${(i*0.1).toFixed(1)},${720+(i>200&&i<400?200*Math.sin(i/4):0)},1.0,1.0`); const e=c.detect(go(r.join('\n'))); A(e.length&&e.every(x=>x.rule==='hunt')&&/pedal/.test(e[0].look)); }
// Fault codes
{ const k=require('./codes.js'); const x=k.extractCodes('Confirmed: P0365, P0600 p1135 P 1152\nPending P0102; P1138, P1156\nABC123 P01022 XP0300 U0100 8P0171');
  A.deepEqual(x.map(e=>e.code),['P0365','P0600','P1135','P1152','P0102','P1138','P1156','U0100']); A.equal(x[4].status,'pending'); A.equal(x[0].status,'confirmed');
  A.equal(k.explain('P1152').title,'Oxygen sensor heater circuit low voltage, bank 2, before the catalytic converter'); A.equal(k.explain('P0154').title,'Oxygen sensor shows no activity, bank 2, before the catalytic converter');
  A.equal(k.explain('P0141').family,'o2heat'); A.equal(k.explain('P1353').title,'Misfire with fuel cut-off, cylinder 6'); A(!k.explain('U0100').known); A(!k.explain('P1999').known&&/BMW-specific/.test(k.explain('P1999').title));
  A.equal(k.codePatterns(x).length,2); A.equal(k.codePatterns(k.extractCodes('P0301')).length,0); A.deepEqual(k.compareScans({codes:x},{codes:k.extractCodes('P0102 P0171')}).added,['P0171']); A.equal(k.extractCodes('nothing here 12345').length,0); }
// Four-cylinder load uses 2 intake strokes per turn
{ const P=c.parseCSV('Time (s),RPM,MAF (kg/h)\n0,1000,12\n1,1000,12\n2,1000,12'); A(Math.abs(c.build(P,c.autoMap(P.names),4).s.load[0]-100)<1e-9); A(Math.abs(c.build(P,c.autoMap(P.names)).s.load[0]-12e6/180000)<1e-9); }
console.log('ALL PASS');
