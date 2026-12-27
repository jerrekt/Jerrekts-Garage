// node bridge/ready-test.js   Made-up answers in the standard OBD-II layout, the one the E90 used on 2026-12-27.
const A=require('assert').strict, fs=require('fs'), path=require('path'), R=require('./ready.js'), {checksum}=require('./bmwfast.js');
const sum=b=>[...b,checksum(b,b.length)], tel=(...d)=>sum([0x80+d.length,0xF1,0x12,...d]), T={stdMs:40,endMs:10,nr78Ms:40,tailMs:40}, sleep=ms=>new Promise(r=>setTimeout(r,ms));
function cable(car){ const f={writes:[],q:[]}; f.write=async d=>{ const b=Array.from(d); f.writes.push(b); f.q=[...b,...(car(b.slice(3,-1).map(x=>x.toString(16).padStart(2,'0')).join('')||'')||[])]; }; f.read=async(n,ms)=>{ if(!f.q.length){ await sleep(Math.min(ms,40)); throw new Error('timed out'); } return Uint8Array.from(f.q.splice(0,n)); }; f.purge=async()=>{ f.q=[]; }; return f; }
const car=(o={})=>q=>({ '0101':tel(0x41,1,...(o.mon||[0x81,0x07,0x65,0x04])),'0130':tel(0x41,0x30,o.warm??3),'0131':tel(0x41,0x31,...(o.km||[0,80])),'03':tel(0x43,...(o.stored||[1,0x01,0x28])),'07':tel(0x47,0),'0a':o.noPerm?tel(0x7F,0x0A,0x11):tel(0x4A,...(o.perm||[1,0x01,0x28])) })[q];
(async()=>{
  A.deepEqual(Object.keys(R.ASKS).map(k=>sum(R.buildRequest(k)).slice(0,3)).every(h=>h[1]===0x12&&h[2]===0xF1),true); A(!Object.values(R.ASKS).some(q=>[0x04,0x08,0x14].includes(q[0])),'nothing that clears or controls'); A.throws(()=>R.buildRequest('clear')); A.throws(()=>R.buildRequest('constructor'));
  { const c=cable(()=>null), g=R.guarded(c,'stored'); for(const bad of [sum([0x81,0x12,0xF1,0x04]),sum([0x83,0x12,0xF1,0x14,0xFF,0xFF]),sum([0x81,0x29,0xF1,0x03]),[]]) await A.rejects(async()=>g.write(bad),/refused/); A.equal(c.writes.length,0); }
  A.equal(fs.readFileSync(path.join(__dirname,'ready.js'),'utf8').split('tr.write(').length,2);
  const go=async o=>{ const r=await R.run(cable(car(o)),{timing:T,pauseMs:0}); return {r,v:R.verdict(r),t:R.report(r).join('\n')}; };
  { const {r,v,t}=await go(); A.deepEqual(r.permanent.value,['P0128']); A.equal(r.monitors.value.light,true); A.equal(r.distance.value,50); A.equal(v.ready,false); A(/3 of 15 warm-ups and 50 of 200 miles/.test(t)); A(/NOT finished EVAP/.test(t)); A(!v.no.some(x=>/EVAP/.test(x))); }
  { const {v}=await go({mon:[0,0x07,0x65,0x04],perm:[0],stored:[0]}); A.equal(v.ready,true,'only EVAP open is fine'); }
  { const {v}=await go({mon:[0,0x07,0x65,0x21],perm:[0]}); A.equal(v.ready,false); A(/catalyst, oxygen sensor/.test(v.no.join())); }
  { const {v}=await go({mon:[0,0x07,0x65,0],warm:20,km:[1,0x90]}); A.equal(v.ready,true,'permanent code past 15 warm-ups and 200 miles'); }
  { const {v}=await go({mon:[0,0x07,0x65,0],warm:20,km:[1,0x00]}); A.equal(v.ready,false,'159 miles is not enough'); }
  { const {r,v,t}=await go({mon:[0,0x07,0x65,0],noPerm:true}); A.equal(r.permanent.kind,'refused'); A.equal(v.ready,null); A(/cannot tell/.test(t)); }
  { const r=await R.run(cable(()=>null),{timing:T,pauseMs:0}); A.equal(R.verdict(r).ready,null); A(Object.values(r).every(x=>x.kind==='silent')); }
  A.deepEqual(R.readAnswer(tel(0x43,0x01,0x28,0,0,0,0),'stored').value,['P0128']); A.equal(R.readAnswer(tel(0x43,2,0x01,0x28),'stored').kind,'odd'); A.deepEqual(R.readAnswer(tel(0x43,2,0xC1,0,0x44,0x20),'stored').value,['U0100','C0420']);
  { const cmd=fs.readFileSync(path.join(__dirname,'..','Check readiness.cmd'),'utf8'); A(/ready\.js --port "%PORT%"/.test(cmd)); }
  console.log('READY ALL PASS');
})().catch(e=>{ console.error(e); process.exit(1); });
