// Reads the stored fault codes of the E90's modules. Needs no BMW module files.
//
//   node bridge/faults.js --port COM4             ask the usual E90 modules, footwell module first
//   node bridge/faults.js --port COM4 --addr 72   ask one module
//
// WHAT IT SENDS, AND WHY THAT IS SAFE
// One kind of message only: "which fault codes do you have stored?" (KWP2000 service 18 =
// ReadDiagnosticTroubleCodesByStatus, option 02 FF FF). On the wire: 84 <address> F1 18 02 FF FF <checksum>.
// It cannot clear codes (that is service 14), code, reset or write. Every write to the cable is checked against
// that exact shape; anything else is refused.
//
// The request and the shape of the answer (58, number of codes, then two code bytes and a status byte each) are
// taken from a recording of a real E90 in EdiabasLib (BmwDeepObd/Xml/E90/obd.sim). Run on BJ's car: not yet.

const fs=require('fs'), path=require('path');
const {checksum,transact}=require('./bmwfast.js');
const P=require('./probe.js');
const TESTER=P.TESTER, TIMING={stdMs:2000,endMs:20,nr78Ms:3000,nr78Retries:5};

// Footwell module first: it is the one we want to know about, in case the run is cut short.
const ORDER=[0x72,0x60,0x29,0x12,0x18,0x40,0x00,0x01,0x78];

// Names for codes met so far. From web sources, not BMW's own list, so they are shown as "likely".
const NAMES={'9CBB':'short circuit on a light or its wiring (BMW bulletin SIB 61 10 26)','A8A8':'high beam, left','A8A9':'high beam, right','A8AA':'low beam, left','A8AB':'low beam, right','A8B1':'turn signal, front right',
  '2EF4':'thermostat, mechanical','2A16':'fuel tank ventilation','2AAC':'DISA valve (intake)'};

function buildRequest(addr){ if(!P.isAddress(addr)) throw new Error('Faults: the address must be one module, 00 to FF (hex), and not F1, DF or EF'); return [0x84,addr,TESTER,0x18,0x02,0xFF,0xFF]; }

// Nothing but the one request for `addr` gets through. Every byte in and out is kept for the report.
function guarded(tr,addr){
  const want=buildRequest(addr), full=[...want,checksum(want,want.length)], seen={received:[],wrote:0};
  return {seen,full,
    write:async data=>{ const got=Array.from(data||[]); if(got.length!==full.length||!full.every((v,i)=>got[i]===v)) throw new Error('Faults: refused to send '+(got.length?P.hex(got):'nothing')+'. This program only ever sends '+P.hex(full)+'.'); seen.wrote++; return tr.write(Uint8Array.from(got)); },
    read:async(n,ms)=>{ const got=await tr.read(n,ms); if(got&&got.length) seen.received.push(...got); return got; },
    purge:async()=>{ if(tr.purge) await tr.purge(); }};
}

// Standard KWP2000 meaning of the storage bits. BMW's own reading may differ, so the raw byte is shown too.
const stateOf=s=>['not stored','stored, not there right now','comes and goes','stored and there right now'][(s>>5)&3];

// A fault answer telegram as {kind, codes}. kind: 'codes', 'refused' or 'odd'.
function readAnswer(tel,addr){
  const at=(tel[0]&0x3F)?3:4, data=Array.from(tel.slice(at,-1));
  if(tel[1]!==TESTER||tel[2]!==addr) return {kind:'odd',why:'it is not from this module',codes:[]};
  if(data[0]===0x7F) return {kind:'refused',why:P.REFUSAL_REASONS[data[2]]||'reason '+P.hex2(data[2]||0),codes:[]};
  if(data[0]!==0x58) return {kind:'odd',why:'it is not a fault list',codes:[]};
  if(data.length!==2+data[1]*3) return {kind:'odd',why:'it says '+data[1]+' codes but has '+(data.length-2)+' bytes of them',codes:[]};
  const codes=[]; for(let i=0;i<data[1];i++){ const [a,b,s]=data.slice(2+i*3,5+i*3), code=P.hex2(a)+P.hex2(b); codes.push({code,status:s,state:stateOf(s),name:NAMES[code]||null}); }
  return {kind:'codes',codes};
}

async function askOne(transport,addr,timing){
  const tr=guarded(transport,addr), r={addr,label:P.labelFor(addr),codes:[]}; let tel=null, error=null;
  for(let i=0;i<2&&!tel;i++){ if(i) await new Promise(ok=>setTimeout(ok,150));
    tr.seen.received=[]; try{ tel=await transact(tr,buildRequest(addr),{...TIMING,...(timing||{})}); }catch(e){ error=e; }
    const rx=tr.seen.received, body=tr.full.every((v,j)=>rx[j]===v)?rx.slice(tr.full.length):rx; r.raw=body; if(!tel) tel=P.wholeAnswer(body,addr); }
  if(!tel){ r.kind=r.raw.length?'odd':'silent'; r.why=String(error&&error.message||error); return r; }
  return Object.assign(r,readAnswer(tel,addr));
}

function describe(r){
  const L=[P.hex2(r.addr)+'  '+r.label];
  if(r.kind==='codes'){ if(!r.codes.length) L.push('    No faults stored.');
    for(const c of r.codes) L.push('    '+c.code+'  '+c.state+'  (status '+P.hex2(c.status)+')'+(c.name?'  likely: '+c.name:'')); }
  else if(r.kind==='refused') L.push('    Answered, but did not give its list: '+r.why+'.');
  else if(r.kind==='silent') L.push('    No answer.');
  else L.push('    An answer we could not read: '+r.why+'.');
  if(r.raw&&r.raw.length) L.push('    Raw: '+P.hex(r.raw));
  return L;
}

function summarize(results){
  const ok=results.filter(r=>r.kind==='codes'), n=ok.reduce((s,r)=>s+r.codes.length,0), frm=results.find(r=>r.addr===0x72), L=[];
  L.push('RESULT: '+ok.length+' of '+results.length+' modules gave their fault list, '+n+' fault'+(n===1?'':'s')+' in all.');
  if(frm){ if(frm.kind!=='codes') L.push('Footwell module: no fault list this time.');
    else if(frm.codes.some(c=>c.code==='9CBB')) L.push('Footwell module: 9CBB IS STORED, a light short circuit. Do not code anything until it is found.');
    else L.push('Footwell module: 9CBB (light short circuit) is not stored.'); }
  return L;
}

async function run(transport,addrs,opts){ const o=opts||{}, say=o.say||(()=>{}), results=[];
  for(const a of addrs){ const r=await askOne(transport,a,o.timing); results.push(r); describe(r).forEach(l=>say(l)); say(''); if(o.pauseMs!==0) await new Promise(ok=>setTimeout(ok,o.pauseMs||150)); }
  summarize(results).forEach(l=>say(l)); return results; }

async function main(argv){
  let o; try{ o=P.parseArgs(argv); }catch(e){ console.log(e.message); return 2; }
  if(!o.port){ console.log('Use: node bridge/faults.js --port COM4 [--addr 72]'); return 2; }
  const started=new Date(), lines=[]; let file=null;
  try{ const dir=path.join(__dirname,'logs'); fs.mkdirSync(dir,{recursive:true}); file=path.join(dir,'faults-'+P.stamp(started)+'.txt'); }catch(e){}
  const say=l=>{ lines.push(l); if(file) try{ fs.writeFileSync(file,lines.join('\r\n')+'\r\n'); }catch(e){ file=null; } console.log(l); };
  say("E90 fault codes. Read-only: it cannot clear or change anything."); say(started.toString()+', port '+o.port);
  say('Do not click inside this window while it runs: that freezes it. Esc releases it.'); say('');
  let tr=null, code=1;
  try{ try{ tr=await P.openSerial(o.port,say); }catch(e){ say(P.explainOpenError(e,o.port)); return 2; }
    say(P.describeLines(await tr.lines())); say('');
    const addrs=argv.includes('--addr')?[o.addr]:ORDER, results=await run(tr,addrs,{say}); code=results.some(r=>r.kind==='codes')?0:1; }
  catch(e){ say('Stopped: '+(e&&e.message||e)); code=2; }
  finally{ if(tr) await tr.close(); if(file) console.log('\nSaved to '+file); }
  return code;
}
module.exports={ORDER,NAMES,buildRequest,guarded,readAnswer,askOne,describe,summarize,run};
if(require.main===module) main(process.argv.slice(2)).then(c=>process.exit(c),e=>{ console.log('Stopped: '+(e&&e.message||e)); process.exit(2); });
