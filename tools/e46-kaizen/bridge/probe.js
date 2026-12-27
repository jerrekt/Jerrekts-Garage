// Cable probe for a BMW E90 (D-CAN): "do the cable and the car talk at all?"
//
//   node bridge/probe.js --list                 show the serial (COM) ports this laptop has
//   node bridge/probe.js --port COM4            ask the engine computer (address 12) who it is
//   node bridge/probe.js --port COM4 --addr 18  ask one other address (hex)
//   node bridge/probe.js --port COM4 --all      ask the usual E90 addresses one after another
//
// WHAT IT SENDS, AND WHY THAT IS SAFE
// The program can send exactly one kind of message: "who are you?"
// (KWP2000 service 1A = ReadEcuIdentification, option 80). On the wire that is
//     82 <address> F1 1A 80 <checksum>
// It is the same read-only question BMW's own tools ask first. It reads a label out of the
// control unit. It does not write, clear fault codes, code, reset, or change a session.
// There is no other request in this file, and every write to the cable is checked against
// that exact shape first (see guardedTransport). Anything else is refused, not sent.
//
// It needs no BMW module files (.prg). Framing comes from bmwfast.js.
//
// Tried on BJ's E90 on 2026-12-27: seven of nine modules answered; the reading bugs it showed are fixed here and in port.js.

const fs=require('fs'), os=require('os'), path=require('path');
const {telLength,checksum,transact}=require('./bmwfast.js');

const TESTER=0xF1;            // the address a diagnostic tool uses for itself
const SERVICE=0x1A;           // ReadEcuIdentification
const OPTION=0x80;            // "the identification block"
const BAUD=115200;            // K+DCAN cable speed in D-CAN mode, 8 data bits, no parity, 1 stop bit

// How long to wait. About 1.5 s per address in the worst normal case, so --all stays well under 20 s.
const TIMING={stdMs:1200, endMs:20, nr78Ms:3000, nr78Retries:3};
const PAUSE_MS=150;           // rest between two addresses
const QUIET_MS=60;            // after a bad answer, keep listening this long to show all of it

// Asked in this order by --all.
const ADDRESS_NOTE='usual E90 addresses, not confirmed for this car';
const ALL_ADDRESSES=[
  {addr:0x12,label:'engine computer'},
  {addr:0x18,label:'gearbox'},
  {addr:0x29,label:'stability control'},
  {addr:0x40,label:'car access'},
  {addr:0x60,label:'instrument cluster'},
  {addr:0x72,label:'footwell module'},
  {addr:0x00,label:'junction box'},
  {addr:0x01,label:'airbag'},
  {addr:0x78,label:'climate'},
];
const labelFor=addr=>{ const hit=ALL_ADDRESSES.find(a=>a.addr===addr); return hit?hit.label:'address '+hex2(addr); };

// What a control unit means by the third byte of a refusal (7F 1A xx).
const REFUSAL_REASONS={0x10:'general reject',0x11:'service not supported',0x12:'option not supported',0x21:'busy, repeat request',
  0x22:'conditions not correct',0x31:'request out of range',0x33:'security access denied',0x80:'not supported in the current session'};

const hex2=n=>n.toString(16).toUpperCase().padStart(2,'0');
const hex=bytes=>Array.from(bytes).map(hex2).join(' ');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// ---- the one request -------------------------------------------------------------------------

// DF and EF are "everyone at once" addresses. The probe asks one module at a time, so they are refused.
const isAddress=a=>Number.isInteger(a)&&a>=0&&a<=0xFF&&a!==TESTER&&a!==0xDF&&a!==0xEF;

// The only request this program can build: 82 addr F1 1A 80 (bmwfast adds the checksum).
function buildRequest(addr){
  if(!isAddress(addr)) throw new Error('Probe: the address must be 00 to FF (hex) and not F1');
  return [0x82,addr,TESTER,SERVICE,OPTION];
}

// Throws unless `bytes` is exactly the identification request for `addr`, with or without its checksum.
function assertIsTheOneRequest(bytes,addr){
  const got=Array.from(bytes||[]), want=buildRequest(addr), full=[...want,checksum(want,want.length)];
  const same=list=>got.length===list.length&&list.every((v,i)=>got[i]===v);
  if(!same(want)&&!same(full)) throw new Error('Probe: refused to send '+(got.length?hex(got):'nothing')+'. This program only ever sends '+hex(full)+'.');
}

// Wraps the cable so that (1) nothing but the one request for `addr` can be written to it,
// and (2) every byte sent and received is kept for the report.
function guardedTransport(tr,addr){
  const want=buildRequest(addr), full=[...want,checksum(want,want.length)];
  const seen={written:[],received:[],pieces:[],t0:0};
  return {seen,
    write:async data=>{ const got=Array.from(data||[]);
      if(got.length!==full.length||!full.every((v,i)=>got[i]===v)) throw new Error('Probe: refused to send '+(got.length?hex(got):'nothing')+'. This program only ever sends '+hex(full)+'.');
      seen.written.push(...got); seen.t0=Date.now(); return tr.write(Uint8Array.from(got)); },
    read:async(n,ms)=>{ const got=await tr.read(n,ms); if(got&&got.length) { seen.received.push(...got); seen.pieces.push({at:Date.now()-seen.t0,n:got.length}); } return got; },
    purge:async()=>{ if(tr.purge) await tr.purge(); },
  };
}

// ---- reading the answer ------------------------------------------------------------------------

// Printable text of 4 or more characters in a row, for example a part number.
function asciiRuns(bytes,min=4){
  const out=[]; let run='';
  for(const b of [...bytes,0]){ if(b>=0x20&&b<=0x7E) run+=String.fromCharCode(b); else { if(run.length>=min) out.push(run); run=''; } }
  return out;
}

// Sort a well-formed answer (checksum already checked by bmwfast) into answered / refused / unexpected.
function classifyReply(telegram,addr){
  const tel=Array.from(telegram); let len=tel[0]&0x3F, at=3; if(len===0){ len=tel[3]; at=4; }
  const data=tel.slice(at,at+len), from=tel[2], notes=[];
  if(tel[2]===TESTER&&tel[1]===addr) return {verdict:'garbled',talks:false,data,ascii:[],notes:['This is the request itself coming back from the cable, not an answer from the car.']};
  if(from!==addr) notes.push('The answer came from address '+hex2(from)+', not '+hex2(addr)+' that was asked.');
  if(tel[1]!==TESTER) notes.push('The answer was addressed to '+hex2(tel[1])+', not to this tool (F1).');
  if(data[0]===SERVICE+0x40){ // 5A = "here is the identification"
    if(data[1]!==OPTION) notes.push('The answer names option '+(data.length>1?hex2(data[1]):'(none)')+' instead of 80.');
    return {verdict:'answered',talks:true,data,ascii:asciiRuns(data.slice(2)),notes};
  }
  if(data[0]===0x7F&&data[1]===SERVICE&&data.length>=3) return {verdict:'refused',talks:true,data,refusalCode:data[2],ascii:[],notes};
  return {verdict:'unexpected',talks:true,data,ascii:[],notes};
}

// The last complete telegram from `addr` to us in these bytes, or null. "Answer coming" (7F xx 78) is not an answer.
function wholeAnswer(bytes,addr){
  let found=null;
  for(let i=0;i+5<=bytes.length;){
    const rest=bytes.slice(i), n=(rest[0]&0xC0)===0x80&&rest[1]===TESTER&&rest[2]===addr?telLength(rest):0;
    if(!(n>=4)||rest.length<n+1||checksum(rest,n)!==rest[n]) { i++; continue; }
    const tel=rest.slice(0,n+1), at=(tel[0]&0x3F)?3:4;
    if(!(tel[at]===0x7F&&tel[at+2]===0x78)) found=Uint8Array.from(tel);
    i+=n+1;
  }
  return found;
}

// Ask one address once. Never throws for "nothing came back"; the result says what happened.
async function probeOne(transport,addr,timing){
  const par={...TIMING,...(timing||{})}, request=buildRequest(addr), sent=[...request,checksum(request,request.length)];
  const tr=guardedTransport(transport,addr);
  const r={addr,label:labelFor(addr),sent,wrote:false,echoed:false,raw:[],verdict:'silent',talks:false,ascii:[],notes:[]};
  let reply=null, error=null;
  try{ assertIsTheOneRequest(request,addr); reply=await transact(tr,request,par); }catch(e){ error=e; }
  r.wrote=tr.seen.written.length>0; r.pieces=tr.seen.pieces;
  if(error&&!(error.kind==='timeout'&&tr.seen.received.length===0)){
    // Something came back that was not a clean answer. Listen a little longer so the report shows all of it.
    for(let quietSince=Date.now(), stop=Date.now()+500; Date.now()<stop&&Date.now()-quietSince<QUIET_MS;){
      let got=null; try{ got=await tr.read(64,QUIET_MS); }catch(e){ break; }
      if(got&&got.length) quietSince=Date.now(); else await sleep(5);
    }
  }
  const rx=tr.seen.received;
  r.echoed=rx.length>=sent.length&&sent.every((v,i)=>rx[i]===v);
  r.raw=r.echoed?rx.slice(sent.length):rx.slice();
  // The bytes decide, not the clock: a complete answer from this address with a right checksum counts, even if it came late.
  if(!reply) reply=wholeAnswer(r.raw,addr);
  if(reply){ Object.assign(r,classifyReply(reply,addr)); return r; }
  const msg=String(error&&error.message||error);
  if(error.kind==='timeout') r.verdict=r.raw.length?'garbled':'silent';
  else if(/checksum|does not start like a telegram/i.test(msg)) r.verdict='garbled';
  else r.verdict='error';
  r.detail=msg;
  return r;
}

// ---- the report --------------------------------------------------------------------------------

// The lines printed for one address.
function describeResult(r){
  const L=[], head='Address '+hex2(r.addr)+' ('+r.label+')';
  L.push(head);
  L.push('  Sent:        '+(r.wrote?hex(r.sent):'nothing (the request did not go out)'));
  L.push('  Cable echo:  '+(r.echoed?'yes, the cable repeated the request':'no, the cable did not repeat the request'));
  L.push('  Raw reply:   '+(r.raw.length?hex(r.raw):'(nothing)'));
  if(r.pieces&&r.pieces.length) L.push('  Timing:      '+r.pieces.map(p=>p.n+' at '+p.at+' ms').slice(0,12).join(', ')+(r.pieces.length>12?' ...':''));
  if(r.verdict==='answered'){
    L.push('  Verdict:     Answered ('+hex(r.data.slice(0,2))+' ... = "here is my identification", '+r.data.length+' bytes)');
    L.push('  Text found:  '+(r.ascii.length?r.ascii.map(s=>'"'+s+'"').join('  '):'(no readable text of 4 or more characters)'));
    L.push('               The part number and the other fields are not decoded here. The raw reply above has them.');
  }else if(r.verdict==='refused'){
    const why=REFUSAL_REASONS[r.refusalCode];
    L.push('  Verdict:     Answered with a refusal (7F 1A '+hex2(r.refusalCode)+(why?' = '+why:'')+')');
    L.push('               A refusal still proves the cable and this control unit talk.');
  }else if(r.verdict==='unexpected'){
    L.push('  Verdict:     Answered, but not with the expected reply ('+hex(r.data)+')');
    L.push('               It is a well-formed answer, so the cable and the car talk.');
  }else if(r.verdict==='silent'){
    L.push('  Verdict:     No answer');
  }else if(r.verdict==='garbled'){
    L.push('  Verdict:     Garbled ('+r.detail+')');
    L.push('               Bytes came back but they are not a clean answer: '+(r.raw.length?hex(r.raw):'(nothing)'));
  }else{
    L.push('  Verdict:     Problem with the cable or port ('+r.detail+')');
  }
  for(const n of r.notes||[]) L.push('  Note:        '+n);
  return L;
}

const CHECKLIST=[
  'Ignition on, engine off.',
  'Cable in D-CAN mode. On the BimmerGeeks cable that is the button OUT.',
  'Right COM port. Run this with --list to see the ports (the cable is the FTDI one, vendor 0403).',
  'Close ByteLogger, INPA and anything else that may be holding the port.',
  'Latency timer: Device Manager > Ports > the cable > Port Settings > Advanced > set it to 1 ms.',
];

// The closing lines. The first one is the single summary line.
function summarize(results){
  const talked=results.filter(r=>r.talks), L=[];
  if(talked.length){
    L.push('CABLE AND CAR TALK: '+talked.length+' of '+results.length+' address'+(results.length===1?'':'es')+' answered ('+talked.map(r=>hex2(r.addr)+' '+r.label).join(', ')+').');
    return L;
  }
  L.push('NO ANSWER: nothing answered on '+results.length+' address'+(results.length===1?'':'es')+'.');
  if(results.some(r=>r.verdict==='garbled')) L.push('Some bytes did come back but were garbled. That usually means the wrong cable mode or the wrong port.');
  if(results.length&&results.every(r=>!r.echoed)) L.push('The cable did not even repeat what was sent. Suspect the port or the cable before the car.');
  L.push('Check:');
  CHECKLIST.forEach((c,i)=>L.push('  '+(i+1)+'. '+c));
  return L;
}

// Ask each address in turn, saying what happens as it goes. Returns the results.
async function runProbe(transport,addrs,opts){
  const o=opts||{}, say=o.say||(()=>{}), pauseMs=o.pauseMs==null?PAUSE_MS:o.pauseMs, results=[];
  for(let i=0;i<addrs.length;i++){
    if(i>0&&pauseMs>0) await sleep(pauseMs);
    const r=await probeOne(transport,addrs[i],o.timing);
    results.push(r); for(const line of describeResult(r)) say(line); say('');
  }
  for(const line of summarize(results)) say(line);
  return results;
}

// One line on whether the cable senses the car's power. A hint only: not every cable wires this up.
function describeLines(s){
  if(!s) return 'Car power sensed by the cable: could not be read.';
  return 'Car power sensed by the cable: '+(s.dsr?'yes':'no (plug not seated, no 12 V at the port, ignition off, or this cable does not report it)')+'. Lines: DSR '+(s.dsr?1:0)+', CTS '+(s.cts?1:0)+', DCD '+(s.dcd?1:0)+'.';
}

// ---- command line ------------------------------------------------------------------------------

const USAGE=[
  'Usage:',
  '  node bridge/probe.js --list                  show the serial (COM) ports',
  '  node bridge/probe.js --port COM4             ask the engine computer (address 12)',
  '  node bridge/probe.js --port COM4 --addr 18   ask one other address (hex, 00 to FF)',
  '  node bridge/probe.js --port COM4 --all       ask the usual E90 addresses',
];

// Turn the words after "probe.js" into {list, all, help, port, addr}. Throws with a plain message.
function parseArgs(argv){
  const o={list:false,all:false,help:false,port:null,addr:0x12}; let addrGiven=false;
  const a=Array.from(argv||[]);
  for(let i=0;i<a.length;i++){
    const k=String(a[i]), value=()=>{ if(i+1>=a.length||String(a[i+1]).startsWith('--')) throw new Error(k+' needs a value after it'); return String(a[++i]).trim(); };
    if(k==='--list') o.list=true;
    else if(k==='--all') o.all=true;
    else if(k==='--help'||k==='-h'||k==='/?') o.help=true;
    else if(k==='--port'){ const v=value();
      if(/^COM\d{1,3}$/i.test(v)) o.port=v.toUpperCase();
      else if(/^\/dev\/[A-Za-z0-9._\-\/]+$/.test(v)&&!v.includes('..')) o.port=v;
      else throw new Error('"'+v+'" does not look like a port name. Use something like COM4.'); }
    else if(k==='--addr'){ const v=value(), m=/^(?:0x)?([0-9a-f]{1,2})$/i.exec(v);
      if(!m) throw new Error('"'+v+'" is not an address. Use two hex digits, for example 12.');
      o.addr=parseInt(m[1],16); addrGiven=true;
      if(!isAddress(o.addr)) throw new Error('Address F1 is this tool itself. Pick a control unit address, for example 12.'); }
    else throw new Error('Unknown option "'+k+'"');
  }
  if(o.help||o.list) return o;
  if(o.all&&addrGiven) throw new Error('Use either --addr or --all, not both');
  if(!o.port) throw new Error('Say which port the cable is on, for example --port COM4 (see --list)');
  return o;
}

// Why a port would not open, in plain words.
function explainOpenError(err,port){
  const msg=String(err&&err.message||err);
  if(/access (is )?denied|EBUSY|resource busy|EACCES|permission denied|cannot lock/i.test(msg))
    return port+' is in use by another program (or this user may not open it). Close ByteLogger, INPA, the Tuning window or anything else using the cable and try again. ['+msg+']';
  if(/file not found|ENOENT|no such file|cannot find|unknown error code 2\b/i.test(msg))
    return 'There is no port called '+port+' right now. Plug the cable in and run with --list to see its name. ['+msg+']';
  return port+' could not be opened: '+msg;
}

const two=n=>String(n).padStart(2,'0');
const stamp=d=>d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())+'_'+two(d.getHours())+'-'+two(d.getMinutes())+'-'+two(d.getSeconds());
const logFileName=d=>'probe-'+stamp(d||new Date())+'.txt';
// The text of the log file: a short header, then everything that was printed.
function logText(lines,info){
  const i=info||{}, head=['E90 cable probe log','When: '+(i.when||new Date()).toString(),'Command: '+(i.command||''),'Computer: '+(i.system||(os.platform()+' '+os.release()+', node '+process.version)),''];
  return [...head,...lines,''].join('\r\n');
}

// ---- the real cable (not used by the tests) ----------------------------------------------------

function portLines(ports){
  if(!ports.length) return ['No serial ports found. Is the cable plugged in and its driver installed?'];
  return ports.map(p=>{ const ftdi=String(p.vendorId||'').toLowerCase()==='0403';
    return '  '+p.path+'   maker: '+(p.manufacturer||'unknown')+'   vendor/product: '+(p.vendorId||'----')+'/'+(p.productId||'----')+(ftdi?'   <- FTDI, probably the K+DCAN cable':''); });
}
async function listPorts(){ const {SerialPort}=require('serialport'); return SerialPort.list(); }

// A port call that never comes back must not hang the probe: give up after ms.
const within=(ms,what,start)=>new Promise((ok,no)=>{ const t=setTimeout(()=>no(new Error(what+' did not finish within '+ms/1000+' s. Unplug the cable, plug it back in and try again.')),ms); start(v=>{ clearTimeout(t); ok(v); },e=>{ clearTimeout(t); no(e); }); });

// Open the cable: 115200 8N1, DTR on, RTS off. Gives back the small set of calls transact() needs.
async function openSerial(portName,say){
  const Port=require('./port.js').steadyPort(require('serialport').SerialPort);
  const port=new Port({path:portName,baudRate:BAUD,dataBits:8,parity:'none',stopBits:1,rtscts:false,autoOpen:false});
  await within(8000,'Opening the port',(ok,no)=>port.open(e=>e?no(e):ok()));
  let buffer=[], waiting=null, broken=null;
  const wake=()=>{ if(waiting){ const w=waiting; waiting=null; clearTimeout(w.timer); w.go(); } };
  port.on('data',d=>{ buffer.push(...d); wake(); });
  port.on('error',e=>{ broken=e; wake(); });
  port.on('close',e=>{ if(!broken) broken=e||new Error('The port closed (cable unplugged?)'); wake(); });
  // Both lines in ONE call: serialport puts every line it is not told about back to its default.
  try{ await within(3000,'Setting the lines',(ok,no)=>port.set({dtr:true,rts:false},e=>e?no(e):ok())); }
  catch(e){ if(say) say('Warning: could not set the DTR/RTS lines ('+e.message+'). Carrying on.'); }
  const tr={
    // Do not wait long for the driver to say "sent": listen right away. The echo is the proof that it went out.
    write:data=>new Promise((ok,no)=>{ const t=setTimeout(ok,100); port.write(Buffer.from(data),e=>{ clearTimeout(t); if(e) no(e); else ok(); }); }),
    // Give back up to n bytes as soon as any are there; if none arrive within ms, throw "timed out".
    read:async(n,ms)=>{
      if(!buffer.length&&!broken) await new Promise(go=>{ waiting={go,timer:setTimeout(()=>{ waiting=null; go(); },Math.max(1,ms))}; });
      if(buffer.length) return Uint8Array.from(buffer.splice(0,n));
      if(broken){ const e=broken; broken=null; throw e; }
      throw new Error('serial read timed out');
    },
    purge:async()=>{ buffer=[]; },   // bytes are taken in all the time, so this is everything there is
    // Input lines of the cable. EdiabasLib reads "ignition on" from DSR on wired cables.
    lines:()=>new Promise(ok=>{ const t=setTimeout(()=>ok(null),1000); port.get((e,s)=>{ clearTimeout(t); ok(e?null:s); }); }),
    close:()=>new Promise(ok=>{ const t=setTimeout(ok,1000); if(!port.isOpen){ clearTimeout(t); return ok(); } port.close(()=>{ clearTimeout(t); ok(); }); }),
  };
  await sleep(200); await tr.purge(); // let the cable settle, then throw away anything it said while waking up
  return tr;
}

async function main(argv){
  const lines=[]; let save=()=>{};
  const say=line=>{ lines.push(line); save(); console.log(line); };   // saved first: a click in the window can freeze console output
  let o; try{ o=parseArgs(argv); }catch(e){ console.log(e.message); console.log(''); USAGE.forEach(l=>console.log(l)); return 2; }
  if(o.help){ USAGE.forEach(l=>console.log(l)); return 0; }
  if(o.list){
    console.log('Serial ports on this computer:');
    try{ portLines(await listPorts()).forEach(l=>console.log(l)); }catch(e){ console.log('Could not list the ports: '+e.message); return 2; }
    return 0;
  }
  const started=new Date(), addrs=o.all?ALL_ADDRESSES.map(a=>a.addr):[o.addr];
  let code=1, tr=null, file=null;
  const writeLog=()=>fs.writeFileSync(file,logText(lines,{when:started,command:'node bridge/probe.js '+argv.join(' ')}));
  try{ const dir=path.join(__dirname,'logs'); fs.mkdirSync(dir,{recursive:true}); file=path.join(dir,logFileName(started)); save=()=>{ try{ writeLog(); }catch(e){} }; }catch(e){}
  try{
    say('E90 cable probe. Read-only: it only asks each control unit "who are you?" (1A 80).');
    say('Port '+o.port+', '+BAUD+' baud, 8 data bits, no parity, 1 stop bit, DTR on, RTS off.');
    if(o.all) say('Addresses: '+ADDRESS_NOTE+'.');
    say('Takes about 15 seconds. Do not click inside this window while it runs: that freezes it. Esc releases it.'); say('');
    try{ tr=await openSerial(o.port,say); }
    catch(e){ say('NO ANSWER: '+explainOpenError(e,o.port)); return 2; }
    say(describeLines(await tr.lines())); say('');
    const results=await runProbe(tr,addrs,{say});
    code=results.some(r=>r.talks)?0:1;
  }catch(e){ say('The probe stopped: '+(e&&e.message||e)); code=2; }
  finally{
    if(tr) await tr.close();
    try{ // the ports this computer has go in the log only, to help whoever reads it later
      lines.push('','Serial ports seen:',...portLines(await listPorts()));
    }catch(e){}
    try{
      if(!file) throw new Error('the logs folder could not be made'); writeLog();
      console.log(''); console.log('Saved to '+file+' (send this file back if it did not work).');
    }catch(e){ console.log('Could not save the log: '+e.message); }
  }
  return code;
}

module.exports={openSerial,listPorts,isAddress,labelFor,hex2,stamp,REFUSAL_REASONS,within,wholeAnswer,TESTER,SERVICE,OPTION,BAUD,TIMING,ALL_ADDRESSES,ADDRESS_NOTE,CHECKLIST,USAGE,
  buildRequest,assertIsTheOneRequest,guardedTransport,asciiRuns,classifyReply,probeOne,describeResult,describeLines,summarize,runProbe,
  parseArgs,explainOpenError,logFileName,logText,portLines,hex,telLength};

if(require.main===module) main(process.argv.slice(2)).then(code=>process.exit(code),e=>{ console.log('The probe stopped: '+(e&&e.message||e)); process.exit(2); });
