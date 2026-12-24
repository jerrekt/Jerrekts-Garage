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
console.log('ALL PASS');
