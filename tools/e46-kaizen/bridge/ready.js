// Is the car ready for an inspection? Asks the engine computer the standard OBD-II questions. Needs no BMW files.
//
//   node bridge/ready.js --port COM4
//
// WHAT IT SENDS, AND WHY THAT IS SAFE
// Only the six questions in ASKS, only to the engine computer (address 12): monitor status, warm-ups and distance
// since the codes were cleared, and the stored, pending and permanent code lists. All are plain reads. The OBD-II
// request that clears codes (service 04) is not in the list, and every write to the cable is checked against it.
//
// A recorded E90 (EdiabasLib, BmwDeepObd/Xml/E90/obd.sim) answers OBD-II service 09 at this address with this same
// framing, so these should work too. Services 01, 03, 07 and 0A have not been tried on a car yet.
// The log stays on this computer; this check is never sent to the garage.
const fs=require('fs'), path=require('path'), {checksum,transact}=require('./bmwfast.js'), P=require('./probe.js');
const DME=0x12, TESTER=P.TESTER, TIMING={stdMs:2000,endMs:20,nr78Ms:3000,nr78Retries:5};
const ASKS={monitors:[0x01,0x01],warmups:[0x01,0x30],distance:[0x01,0x31],stored:[0x03],pending:[0x07],permanent:[0x0A]};
const buildRequest=ask=>{ if(!Object.hasOwn(ASKS,ask)) throw new Error('Ready: unknown question'); return [0x80+ASKS[ask].length,DME,TESTER,...ASKS[ask]]; };

function guarded(tr,ask){ const want=buildRequest(ask), full=[...want,checksum(want,want.length)], seen={received:[]};
  return {seen,full,write:async d=>{ const got=Array.from(d||[]); if(got.length!==full.length||!full.every((v,i)=>v===got[i])) throw new Error('Ready: refused to send '+P.hex(got)); return tr.write(Uint8Array.from(got)); },
    read:async(n,ms)=>{ const got=await tr.read(n,ms); if(got&&got.length) seen.received.push(...got); return got; },purge:async()=>{ if(tr.purge) await tr.purge(); }}; }

const pcode=(a,b)=>'PCBU'[a>>6]+((a>>4)&3)+(a&15).toString(16).toUpperCase()+P.hex2(b);
// On CAN a count byte comes before the codes (odd length); older cars send bare pairs padded with zeros (even length).
function codeList(d){ let b=d; if(d.length%2){ if(d.length!==1+d[0]*2) return null; b=d.slice(1); } const out=[]; for(let i=0;i<b.length;i+=2) if(b[i]||b[i+1]) out.push(pcode(b[i],b[i+1])); return out; }
const ONCE=['catalyst','heated catalyst','EVAP (fuel vapor)','secondary air','A/C refrigerant','oxygen sensor','oxygen sensor heater','EGR or valve timing'], ALWAYS=['misfire','fuel system','components'];
function monitorsOf([a,b,c,d]){ const m=[]; ALWAYS.forEach((n,i)=>{ if(b>>i&1) m.push({name:n,done:!(b>>(i+4)&1)}); }); ONCE.forEach((n,i)=>{ if(c>>i&1) m.push({name:n,done:!(d>>i&1)}); }); return {light:!!(a&0x80),count:a&0x7F,list:m}; }

// Answer telegram -> value, or null when it is not a proper answer to this question.
function readAnswer(tel,ask){ const at=(tel[0]&0x3F)?3:4, d=Array.from(tel.slice(at,-1)), q=ASKS[ask];
  if(tel[1]!==TESTER||tel[2]!==DME) return {kind:'odd'};
  if(d[0]===0x7F) return {kind:'refused',why:P.REFUSAL_REASONS[d[2]]||'reason '+P.hex2(d[2]||0)};
  if(d[0]!==q[0]+0x40||(q.length>1&&d[1]!==q[1])) return {kind:'odd'};
  const v=d.slice(q.length); let value=null;
  if(ask==='monitors') value=v.length===4?monitorsOf(v):null; else if(ask==='warmups') value=v.length===1?v[0]:null; else if(ask==='distance') value=v.length===2?Math.round((v[0]*256+v[1])*0.621371):null; else value=codeList(v);
  return value===null?{kind:'odd'}:{kind:'ok',value}; }

async function askOne(transport,ask,timing){ const tr=guarded(transport,ask); let tel=null, raw=[];
  for(let i=0;i<2&&!tel;i++){ if(i) await new Promise(r=>setTimeout(r,150)); tr.seen.received=[]; try{ tel=await transact(tr,buildRequest(ask),{...TIMING,...(timing||{})}); }catch(e){}
    const rx=tr.seen.received; raw=tr.full.every((v,j)=>rx[j]===v)?rx.slice(tr.full.length):rx; if(!tel) tel=P.wholeAnswer(raw,DME); }
  return {ask,raw,...(tel?readAnswer(tel,ask):{kind:raw.length?'odd':'silent'})}; }

// California's published rules as looked up 2026-12-27 (bar.ca.gov): warning light off; on 2000 and newer gas cars only
// EVAP may be unfinished; a permanent code counts unless 15 warm-ups and 200 miles have passed since the last clear.
function verdict(r){ const no=[], unknown=[], v=k=>r[k]&&r[k].kind==='ok'?r[k].value:undefined, m=v('monitors'), perm=v('permanent'), w=v('warmups'), mi=v('distance');
  if(!m) unknown.push('monitor status'); else { if(m.light) no.push('the check engine light is on'); const left=m.list.filter(x=>!x.done&&!/^EVAP/.test(x.name)).map(x=>x.name); if(left.length) no.push('not finished: '+left.join(', ')); if(!m.list.length) unknown.push('monitor status'); }
  if(!perm) unknown.push('permanent codes'); else if(perm.length&&!(w>=15&&mi>=200)) no.push('permanent code '+perm.join(', ')+(w===undefined||mi===undefined?' (warm-ups or miles since the last clear not read)':' ('+w+' of 15 warm-ups and '+mi+' of 200 miles since the last clear)'));
  return {ready:no.length?false:unknown.length?null:true,no,unknown}; }

function report(r){ const L=[], line=(k,label,show)=>{ const x=r[k]; L.push(label+': '+(x.kind==='ok'?show(x.value):x.kind==='refused'?'the car would not say ('+x.why+')':x.kind==='silent'?'no answer':'an answer we could not read')); if(x.raw.length) L.push('    Raw: '+P.hex(x.raw)); }, list=a=>a.length?a.join(', '):'none';
  line('permanent','Permanent codes',list); line('stored','Stored codes',list); line('pending','Pending codes',list);
  line('monitors','Check engine light',m=>(m.light?'ON':'off')+', '+m.count+' code'+(m.count===1?'':'s')+' counted'); if(r.monitors.kind==='ok') for(const m of r.monitors.value.list) L.push('    '+(m.done?'finished     ':'NOT finished ')+m.name);
  line('warmups','Warm-ups since codes were cleared',n=>n===255?'255 or more':String(n)); line('distance','Miles since codes were cleared',n=>String(n));
  const v=verdict(r); L.push(''); L.push(v.ready===true?'RESULT: looks ready.':v.ready===false?'RESULT: NOT READY YET. '+v.no.join('; ')+'.':'RESULT: cannot tell.'); if(v.unknown.length) L.push('Could not read: '+v.unknown.join(', ')+'.');
  L.push('This follows the published rules as we read them. The inspection station decides.'); return L; }

async function run(tr,o={}){ const r={}; for(const k of Object.keys(ASKS)){ r[k]=await askOne(tr,k,o.timing); if(o.pauseMs!==0) await new Promise(ok=>setTimeout(ok,o.pauseMs||100)); } return r; }

async function main(argv){ let o; try{ o=P.parseArgs(argv); }catch(e){ console.log(e.message); return 2; } if(!o.port){ console.log('Use: node bridge/ready.js --port COM4'); return 2; }
  const started=new Date(), lines=[]; let file=null; try{ const dir=path.join(__dirname,'logs'); fs.mkdirSync(dir,{recursive:true}); file=path.join(dir,'ready-'+P.stamp(started)+'.txt'); }catch(e){}
  const say=l=>{ lines.push(l); if(file) try{ fs.writeFileSync(file,lines.join('\r\n')+'\r\n'); }catch(e){ file=null; } console.log(l); };
  say('E90 readiness check. Read-only: it cannot clear or change anything.'); say(started.toString()+', port '+o.port); say('Do not click inside this window while it runs: that freezes it. Esc releases it.'); say('');
  let tr=null, code=1; try{ try{ tr=await P.openSerial(o.port,say); }catch(e){ say(P.explainOpenError(e,o.port)); return 2; } say(P.describeLines(await tr.lines())); say(''); const r=await run(tr); report(r).forEach(say); code=Object.values(r).some(x=>x.kind==='ok')?0:1; }
  catch(e){ say('Stopped: '+(e&&e.message||e)); code=2; } finally{ if(tr) await tr.close(); if(file) console.log('\nSaved to '+file); } return code; }
module.exports={ASKS,buildRequest,guarded,readAnswer,askOne,run,verdict,report};
if(require.main===module) main(process.argv.slice(2)).then(c=>process.exit(c),e=>{ console.log('Stopped: '+(e&&e.message||e)); process.exit(2); });
