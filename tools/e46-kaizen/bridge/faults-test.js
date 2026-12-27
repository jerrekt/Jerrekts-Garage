// node bridge/faults-test.js   Uses a recording of a real E90 (EdiabasLib, BmwDeepObd/Xml/E90/obd.sim), not BJ's car.
const A=require('assert').strict, fs=require('fs'), path=require('path'), F=require('./faults.js'), {checksum}=require('./bmwfast.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)), T={stdMs:40,endMs:10,nr78Ms:40,tailMs:40}, h=s=>[...Buffer.from(s.replace(/[ ,]/g,''),'hex')], sum=b=>[...b,checksum(b,b.length)];
const REC={0x00:h('85F1005801A6D161A7'),0x01:h('82F1015800CC'),0x12:h('8BF11258034A5E614A6E61480A217E'),0x29:h('82F1295800F4'),0x40:h('8EF1405804A12521A12721A12621A0B3284E'),0x60:h('82F16058002B'),0x72:h('88F1725802A8AB24A8AD2435'),0x78:h('82F178580043')};
function cable(car,o={}){ const f={writes:[],q:[]}; f.write=async d=>{ const b=Array.from(d); f.writes.push(b); f.q=[...(o.echo===false?[]:b),...(car(b[1],f.writes.length)||[])]; }; f.read=async(n,ms)=>{ if(!f.q.length){ await sleep(Math.min(ms,40)); throw new Error('timed out'); } return Uint8Array.from(f.q.splice(0,o.chunk||n)); }; f.purge=async()=>{ f.q=[]; }; return f; }
(async()=>{
  // only one request exists
  A.deepEqual(sum(F.buildRequest(0x72)),[0x84,0x72,0xF1,0x18,0x02,0xFF,0xFF,0xFF&(0x84+0x72+0xF1+0x18+0x02+0xFF+0xFF)]);
  for(const a of [0xF1,0xDF,0xEF,-1,256,'72',null]) A.throws(()=>F.buildRequest(a),/address/);
  { const c=cable(()=>null), g=F.guarded(c,0x72); for(const bad of [[0x83,0x72,0xF1,0x14,0xFF,0xFF],[0x84,0x12,0xF1,0x18,0x02,0xFF,0xFF],F.buildRequest(0x72),[],null]) await A.rejects(async()=>g.write(bad&&(bad.length===7&&bad[1]===0x72?bad:sum(bad))),/refused to send/); A.equal(c.writes.length,0); }
  { const src=fs.readFileSync(path.join(__dirname,'faults.js'),'utf8'); A.equal(src.split('tr.write(').length,2,'one place writes, inside the guard'); }
  // the recorded car
  for(const o of [{},{chunk:1},{chunk:3},{echo:false}]){ const c=cable(a=>REC[a],o), out=[], rs=await F.run(c,F.ORDER,{timing:T,pauseMs:0,say:l=>out.push(l)}), by=a=>rs.find(r=>r.addr===a);
    A.deepEqual(by(0x72).codes.map(x=>x.code),['A8AB','A8AD']); A.equal(by(0x72).codes[0].state,'stored, not there right now'); A.deepEqual(by(0x12).codes.map(x=>x.code+x.state),['4A5Estored and there right now','4A6Estored and there right now','480Astored, not there right now']);
    A.equal(by(0x40).codes.length,4); A.deepEqual(by(0x60).codes,[]); A.equal(by(0x18).kind,'silent'); A(out.join('\n').includes('RESULT: 8 of 9 modules gave their fault list, 10 faults')); A(out.join('\n').includes('9CBB (light short circuit) is not stored')); A(out[0].startsWith('72')); }
  { const c=cable(()=>sum([0x85,0xF1,0x72,0x58,0x01,0x9C,0xBB,0x61])), r=await F.askOne(c,0x72,T); A.equal(r.codes[0].code,'9CBB'); A(/9CBB IS STORED/.test(F.summarize([r]).join())); }
  // BJ's own car, first full read, 2026-12-27: names, states and the clean copy
  { const CAR={0x72:h('9DF1725809A8AE64A8AF64A8B624A8B124A8C424A8A864A8AB64A8AA64A8A9643B'),0x60:h('A0F160580AA55460A55920931A21A3AE20A3B220A55020A3BD20A3B620E10724E104209D'),0x29:h('8EF1295804D35A24D35824D359245DEC205D'),0x12:h('85F11258012EF4989B'),0x18:h('85F1185801578E612D'),0x40:h('82F14058000B'),0x00:h('82F1005800CB'),0x01:h('8EF1015804C9442093D224C9472493C32440'),0x78:h('82F178580043')};
    const out=[], rs=await F.run(cable(a=>CAR[a]),F.ORDER,{timing:T,pauseMs:0,say:l=>out.push(l)}), txt=out.join('\n'), all=rs.flatMap(r=>r.codes);
    A(txt.includes('RESULT: 9 of 9 modules gave their fault list, 29 faults')); A(all.every(c=>c.name),'every code has a name'); A(!/not stored  /.test(txt));
    A.equal(all.find(c=>c.code==='2EF4').state,'on the list, its test has not finished'); A(/2EF4 .*asks for a warning light/.test(txt)); A.equal(all.filter(c=>/there right now$/.test(c.state)&&!/not there/.test(c.state)).length,8);
    const scan=F.scanOf(rs,new Date(2026,11,27,11,32)); A.equal(scan.date+' '+scan.time,'2026-12-27 11:32'); A.equal(scan.modules.length,9); A(!/raw|port|COM|Users/.test(JSON.stringify(scan))); }
  // "wait" first, a refusal, a bad count, a wrong checksum, nothing at all, an answer on the second try
  const wait=sum([0x83,0xF1,0x29,0x7F,0x18,0x78]);
  A.deepEqual((await F.askOne(cable(()=>[...wait,...REC[0x29]]),0x29,T)).codes,[]);
  { const r=await F.askOne(cable(()=>sum([0x83,0xF1,0x72,0x7F,0x18,0x11])),0x72,T); A.equal(r.kind,'refused'); A(/not supported/.test(r.why)); A(/no fault list/.test(F.summarize([r]).join())); }
  A.equal((await F.askOne(cable(()=>sum([0x84,0xF1,0x72,0x58,0x02,0xA8,0xAB])),0x72,T)).kind,'odd');
  A.equal((await F.askOne(cable(()=>[...REC[0x72].slice(0,-1),0]),0x72,T)).kind,'odd');
  { const c=cable(()=>null), r=await F.askOne(c,0x72,T); A.equal(r.kind,'silent'); A.equal(c.writes.length,2); }
  A.equal((await F.askOne(cable((a,n)=>n===2?REC[0x72]:null),0x72,T)).codes.length,2);
  { const cmd=fs.readFileSync(path.join(__dirname,'..','Read E90 faults.cmd'),'utf8'); A(/faults\.js --port "%PORT%"/.test(cmd)); A(/set PORT=COM4\b/.test(cmd)); }
  console.log('FAULTS ALL PASS');
})().catch(e=>{ console.error(e); process.exit(1); });
