// Probe tests: node bridge/probe-test.js  (must end with PROBE ALL PASS). Fake cable only, no real port is opened.
const A=require('assert'), fs=require('fs'), path=require('path');
const P=require('./probe.js'), {checksum}=require('./bmwfast.js');

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FAST={echoMs:15,stdMs:40,endMs:10,nr78Ms:40,nr78Retries:2};   // short waits so the tests are quick
const withSum=b=>[...b,checksum(b,b.length)];
const rejects=async(fn,re)=>{ let err=null; try{ await fn(); }catch(e){ err=e; } A(err,'should have thrown'); if(re) A(re.test(err.message),err.message); };

// A fake cable. `car(addr)` gives the bytes the car sends back for that address (or nothing).
// It keeps every write so the tests can check exactly what would have gone down the wire.
function fakeCable(car,o={}){
  const f={writes:[],purges:0,queue:[],echo:o.echo!==false};
  f.write=async data=>{ const b=Array.from(data); f.writes.push(b); f.queue=[...(f.echo?(o.badEcho||b):[]),...(car(b[1],b)||[])]; };
  f.read=async(n,ms)=>{ if(!f.queue.length){ await sleep(Math.min(ms,60)); throw new Error('fake read timed out'); } return Uint8Array.from(f.queue.splice(0,o.chunk||n)); };
  f.purge=async()=>{ f.purges++; f.queue=[]; };
  return f;
}
// What a control unit at `addr` would say: a positive identification answer with some text in it.
const ident=(addr,text='7599885 N51')=>{ const data=[0x5A,0x80,0x00,0x07,...Buffer.from(text,'latin1'),0x00,0x20,0x11]; return withSum([0x80|data.length,0xF1,addr,...data]); };
const refusal=(addr,code)=>withSum([0x83,0xF1,addr,0x7F,0x1A,code]);

(async()=>{
  // ---- the request: exact bytes, and nothing else can be built or sent
  A.deepEqual(P.buildRequest(0x12),[0x82,0x12,0xF1,0x1A,0x80]);
  A.deepEqual(P.buildRequest(0x00),[0x82,0x00,0xF1,0x1A,0x80]);
  for(const bad of [-1,256,0xF1,1.5,'12',null,undefined,NaN]) A.throws(()=>P.buildRequest(bad),/address/);
  A.equal(P.buildRequest.length,1,'the request builder takes an address and nothing else');
  P.assertIsTheOneRequest([0x82,0x12,0xF1,0x1A,0x80],0x12); P.assertIsTheOneRequest([0x82,0x12,0xF1,0x1A,0x80,0x1F],0x12);
  for(const bad of [[0x82,0x12,0xF1,0x14,0xFF],[0x82,0x12,0xF1,0x1A,0x86],[0x82,0x18,0xF1,0x1A,0x80],[0x83,0x12,0xF1,0x1A,0x80,0x00],[0x82,0x12,0xF1,0x1A,0x80,0x20],[0x81,0x12,0xF1,0x10],[],null])
    A.throws(()=>P.assertIsTheOneRequest(bad,0x12),/refused to send/);

  { const f=fakeCable(a=>ident(a)), r=await P.probeOne(f,0x12,FAST);
    A.equal(f.writes.length,1,'one write per address'); A.deepEqual(f.writes[0],[0x82,0x12,0xF1,0x1A,0x80,0x1F]); A.equal(P.hex(f.writes[0]),'82 12 F1 1A 80 1F');
    A.deepEqual(r.sent,[0x82,0x12,0xF1,0x1A,0x80,0x1F]); A.equal(r.wrote,true); A(f.purges>=1); }

  // The guard on the cable: only the one request for its own address gets through.
  { const f=fakeCable(()=>null), g=P.guardedTransport(f,0x12);
    for(const bad of [[0x82,0x12,0xF1,0x14,0xFF,0x98],        // clear fault codes
                      [0x82,0x12,0xF1,0x10,0x86,0x1B],        // change session
                      [0x82,0x12,0xF1,0x1A,0x80],             // right request, checksum missing
                      [0x82,0x12,0xF1,0x1A,0x80,0x00],        // wrong checksum
                      [0x82,0x18,0xF1,0x1A,0x80,0x25],        // another address than the one being asked
                      [0x82,0x12,0xF1,0x1A,0x80,0x1F,0x00],   // something tacked on the end
                      [0x82,0x12,0xF1,0x1A,0x86,0x25],        // another option
                      [0x83,0x12,0xF1,0x3B,0x01,0x02,0xC4],   // a write
                      [],null])
      await rejects(()=>g.write(bad&&Uint8Array.from(bad)),/refused to send/);
    A.equal(f.writes.length,0,'nothing reached the cable');
    await g.write(Uint8Array.from([0x82,0x12,0xF1,0x1A,0x80,0x1F])); A.deepEqual(f.writes,[[0x82,0x12,0xF1,0x1A,0x80,0x1F]]); A.deepEqual(g.seen.written,[0x82,0x12,0xF1,0x1A,0x80,0x1F]);
    await rejects(()=>P.probeOne(f,0xF1,FAST),/address/); await rejects(()=>P.probeOne(f,300,FAST),/address/); A.equal(f.writes.length,1); }
  // Every address the tool knows goes out in the one shape.
  for(const {addr} of P.ALL_ADDRESSES){ const f=fakeCable(()=>null); await P.probeOne(f,addr,{...FAST,stdMs:5,echoMs:5}); A.deepEqual(f.writes,[withSum([0x82,addr,0xF1,0x1A,0x80])]); }
  // The source of probe.js has no other service byte to send: the only place a request is put together is buildRequest.
  { const src=fs.readFileSync(path.join(__dirname,'probe.js'),'utf8'); A.equal(src.split('return [0x82,addr,TESTER,SERVICE,OPTION]').length,2); A.equal((src.match(/transact\(/g)||[]).length,2,'one call to transact (plus its mention in a comment)'); A(!/\.write\((?!Uint8Array\.from\(got\)|Buffer\.from\(data\))/.test(src.replace(/\/\/.*$/gm,'')),'no write other than the guarded one and the port itself'); }

  // ---- answers
  { const f=fakeCable(a=>ident(a)), r=await P.probeOne(f,0x12,FAST);   // positive
    A.equal(r.verdict,'answered'); A.equal(r.talks,true); A.equal(r.echoed,true); A.deepEqual(r.raw,ident(0x12)); A.deepEqual(r.ascii,['7599885 N51']); A.deepEqual(r.data.slice(0,2),[0x5A,0x80]); A.deepEqual(r.notes,[]);
    const t=P.describeResult(r).join('\n'); A(/^Address 12 \(engine computer\)/.test(t)); A(t.includes('Sent:        82 12 F1 1A 80 1F')); A(t.includes('yes, the cable repeated')); A(t.includes('Raw reply:   '+P.hex(ident(0x12)))); A(/Verdict: +Answered \(5A 80/.test(t)); A(t.includes('"7599885 N51"')); A(/not decoded/.test(t)); }
  { const f=fakeCable(a=>ident(a),{chunk:1}), r=await P.probeOne(f,0x12,FAST); A.equal(r.verdict,'answered','answer arriving a byte at a time'); A.equal(r.echoed,true); }
  { const f=fakeCable(a=>refusal(a,0x11)), r=await P.probeOne(f,0x18,FAST);   // refusal
    A.equal(r.verdict,'refused'); A.equal(r.talks,true); A.equal(r.refusalCode,0x11); A.deepEqual(r.raw,[0x83,0xF1,0x18,0x7F,0x1A,0x11,0x36]);
    const t=P.describeResult(r).join('\n'); A(t.includes('Answered with a refusal (7F 1A 11 = service not supported)')); A(/still proves/.test(t)); A(/gearbox/.test(t)); }
  { const f=fakeCable(a=>refusal(a,0x5C)), r=await P.probeOne(f,0x12,FAST); A(P.describeResult(r).join('\n').includes('refusal (7F 1A 5C)'),'a code with no known meaning is just shown'); }
  { const f=fakeCable(()=>null), t0=Date.now(), r=await P.probeOne(f,0x12,FAST);   // silent
    A.equal(r.verdict,'silent'); A.equal(r.talks,false); A.equal(r.echoed,true); A.deepEqual(r.raw,[]); A(Date.now()-t0<1000);
    const t=P.describeResult(r).join('\n'); A(/Verdict: +No answer/.test(t)); A(t.includes('Raw reply:   (nothing)')); }
  { const f=fakeCable(()=>null,{echo:false}), r=await P.probeOne(f,0x12,FAST);   // silent and no echo
    A.equal(r.verdict,'silent'); A.equal(r.echoed,false); A.equal(r.wrote,true); A(P.describeResult(r).join('\n').includes('no, the cable did not repeat')); }
  { const f=fakeCable(a=>ident(a),{echo:false}), r=await P.probeOne(f,0x12,FAST);   // no echo, but the car answers
    A.equal(r.verdict,'answered'); A.equal(r.echoed,false); A.equal(r.talks,true); A.deepEqual(r.raw,ident(0x12)); A.deepEqual(r.ascii,['7599885 N51']); }
  { const bad=ident(0x12); bad[bad.length-1]^=0xFF; const f=fakeCable(()=>bad), r=await P.probeOne(f,0x12,FAST);   // garbled: bad checksum
    A.equal(r.verdict,'garbled'); A.equal(r.talks,false); A.equal(r.echoed,true); A.deepEqual(r.raw,bad); A(/checksum/.test(r.detail));
    const t=P.describeResult(r).join('\n'); A(/Verdict: +Garbled/.test(t)); A(t.includes(P.hex(bad))); }
  { const junk=[0x00,0x55,0x00,0x13,0x37,0x01,0x02]; const f=fakeCable(()=>junk), r=await P.probeOne(f,0x12,FAST);   // garbled: not a telegram
    A.equal(r.verdict,'garbled'); A.deepEqual(r.raw,junk,'all the stray bytes are shown, not only the first four'); A(/does not start like a telegram/.test(r.detail)); }
  { const half=ident(0x12).slice(0,9); const f=fakeCable(()=>half), r=await P.probeOne(f,0x12,FAST);   // garbled: answer stops part way
    A.equal(r.verdict,'garbled'); A.equal(r.talks,false); A.deepEqual(r.raw,half); }
  { const f=fakeCable(()=>null,{badEcho:[0xFF,0x00,0xFF,0x00,0xFF,0x00]}), r=await P.probeOne(f,0x12,FAST);   // the echo itself is wrong (wrong speed or mode)
    A.equal(r.verdict,'garbled'); A.equal(r.echoed,false); A.deepEqual(r.raw,[0xFF,0x00,0xFF,0x00,0xFF,0x00]); }
  { const f=fakeCable(a=>[...withSum([0x83,0xF1,a,0x7F,0x1A,0x78]),...ident(a)]), r=await P.probeOne(f,0x12,FAST);   // "answer coming", then the answer
    A.equal(r.verdict,'answered'); A.equal(f.writes.length,1,'not asked twice'); A.deepEqual(r.raw.slice(0,7),[0x83,0xF1,0x12,0x7F,0x1A,0x78,0x97]); }
  { const f=fakeCable(a=>withSum([0x83,0xF1,a,0x7F,0x1A,0x78])), r=await P.probeOne(f,0x12,FAST);   // "answer coming", then nothing
    A.equal(r.verdict,'garbled'); A.equal(r.talks,false); A(/wait/.test(r.detail)); }
  { const f=fakeCable(a=>withSum([0x81,0xF1,a,0x51])), r=await P.probeOne(f,0x12,FAST);   // well formed but not what was asked for
    A.equal(r.verdict,'unexpected'); A.equal(r.talks,true); A(/not with the expected reply \(51\)/.test(P.describeResult(r).join('\n'))); }
  { const f=fakeCable(()=>ident(0x13)), r=await P.probeOne(f,0x12,FAST);   // answer from another address
    A.equal(r.verdict,'answered'); A(r.notes.some(n=>/came from address 13, not 12/.test(n))); A(/Note: +The answer came from address 13/.test(P.describeResult(r).join('\n'))); }
  { const f=fakeCable(()=>null); f.write=async()=>{ throw new Error('port fell over'); }; const r=await P.probeOne(f,0x12,FAST);   // the cable breaks
    A.equal(r.verdict,'error'); A.equal(r.talks,false); A.equal(r.wrote,true); A(/Problem with the cable or port \(port fell over\)/.test(P.describeResult(r).join('\n'))); }
  // long answer with a separate length byte (80 F1 12 len ...)
  { const data=[0x5A,0x80,...Buffer.from('A'.repeat(70))], long=withSum([0x80,0xF1,0x12,data.length,...data]); const f=fakeCable(()=>long), r=await P.probeOne(f,0x12,FAST);
    A.equal(r.verdict,'answered'); A.equal(r.data.length,72); A.deepEqual(r.ascii,['A'.repeat(70)]); }

  // ---- text in the answer
  A.deepEqual(P.asciiRuns([0x00,...Buffer.from('7599885'),0x01,...Buffer.from('abc'),0xFF,...Buffer.from('N51 B30')]),['7599885','N51 B30']);
  A.deepEqual(P.asciiRuns([0x41,0x42,0x43]),[]); A.deepEqual(P.asciiRuns([0x41,0x42,0x43,0x44]),['ABCD']); A.deepEqual(P.asciiRuns([]),[]); A.deepEqual(P.asciiRuns([0x7F,0x80,0x1F,0x00]),[]);
  A.deepEqual(P.asciiRuns(Buffer.from('ab cd~')),['ab cd~']);
  A.deepEqual(P.classifyReply(withSum([0x83,0xF1,0x12,0x5A,0x80,0x41]),0x12).ascii,[],'the 5A 80 at the front is not counted as text');

  // ---- --all: the list, the order, and carrying on after a quiet address
  A.deepEqual(P.ALL_ADDRESSES.map(a=>a.addr),[0x12,0x18,0x29,0x40,0x60,0x72,0x00,0x01,0x78]);
  A.deepEqual(P.ALL_ADDRESSES.map(a=>a.label),['engine computer','gearbox','stability control','car access','instrument cluster','footwell module','junction box','airbag','climate']);
  A.equal(P.ADDRESS_NOTE,'usual E90 addresses, not confirmed for this car');
  { const lines=[], f=fakeCable(a=>a===0x12?null:a===0x18?refusal(a,0x12):a===0x60?ident(a,'KOMBI 9187'):null);
    const results=await P.runProbe(f,P.ALL_ADDRESSES.map(a=>a.addr),{say:l=>lines.push(l),timing:FAST,pauseMs:1});
    A.deepEqual(f.writes.map(w=>w[1]),[0x12,0x18,0x29,0x40,0x60,0x72,0x00,0x01,0x78],'asked in order, once each, even though the first was silent');
    for(const w of f.writes) A.deepEqual(w,withSum([0x82,w[1],0xF1,0x1A,0x80]));
    A.deepEqual(results.map(r=>r.verdict),['silent','refused','silent','silent','answered','silent','silent','silent','silent']);
    const summary=lines.filter(l=>/^(CABLE AND CAR TALK|NO ANSWER)/.test(l)); A.equal(summary.length,1,'one summary line'); A.equal(summary[0],'CABLE AND CAR TALK: 2 of 9 addresses answered (18 gearbox, 60 instrument cluster).');
    A.equal(lines[lines.length-1],summary[0]); A.equal(lines.filter(l=>/^Address /.test(l)).length,9); A(!lines.some(l=>/^Check:/.test(l)));

    // ---- the log text
    const when=new Date(2026,11,25,19,3,7); A.equal(P.logFileName(when),'probe-2026-12-25_19-03-07.txt');
    const log=P.logText(lines,{when,command:'node bridge/probe.js --port COM4 --all',system:'test'});
    A(log.startsWith('E90 cable probe log\r\n')); A(log.includes('Command: node bridge/probe.js --port COM4 --all\r\n')); A(log.includes('2026')); A(!/[^\r]\n/.test(log),'Windows line ends throughout');
    for(const l of lines) A(log.includes(l+'\r\n'));
    A(log.includes('Sent:        82 12 F1 1A 80 1F')); A(log.includes('"KOMBI 9187"')); A(log.includes(summary[0])); A(log.endsWith('\r\n')); }
  { const lines=[], f=fakeCable(()=>null), results=await P.runProbe(f,[0x12,0x18],{say:l=>lines.push(l),timing:FAST,pauseMs:1});   // nobody home
    A.equal(results.some(r=>r.talks),false); const at=lines.findIndex(l=>/^NO ANSWER/.test(l)); A(at>0); A.equal(lines[at],'NO ANSWER: nothing answered on 2 addresses.'); A.equal(lines.filter(l=>/^(CABLE AND CAR TALK|NO ANSWER)/.test(l)).length,1);
    const tail=lines.slice(at).join('\n'); for(const re of [/Ignition on, engine off/,/D-CAN mode/,/button OUT/,/--list/,/ByteLogger, INPA/,/Latency timer/]) A(re.test(tail),String(re));
    A(!/did not even repeat/.test(tail)); }
  { const s=P.summarize([{addr:0x12,label:'engine computer',talks:false,echoed:false,verdict:'silent'}]).join('\n'); A(/^NO ANSWER: nothing answered on 1 address\./.test(s)); A(/did not even repeat/.test(s)); }
  { const s=P.summarize([{addr:0x12,label:'engine computer',talks:false,echoed:true,verdict:'garbled'}]).join('\n'); A(/^NO ANSWER/.test(s)); A(/garbled/.test(s)); }
  A.equal(P.summarize([{addr:0x12,label:'engine computer',talks:true,echoed:true,verdict:'refused'}])[0],'CABLE AND CAR TALK: 1 of 1 address answered (12 engine computer).');
  await A.rejects(P.within(20,'Sending',()=>{}),/Sending did not finish/); A.equal(await P.within(500,'x',ok=>ok(7)),7);
  { const f=fakeCable(a=>ident(a),{chunk:2}), r=await P.probeOne(f,0x72,FAST); A.equal(r.verdict,'answered'); A.equal(r.echoed,true); A(/Timing: +2 at \d+ ms/.test(P.describeResult(r).join('\n'))); }
  // The second real run on the E90 (2026-12-27): every answer was whole but arrived after the wait had run out.
  { const frm=[...Buffer.from('BCF1725A800000092410100632 0E605645201007200900130 90C32000414000000000000092062440000818930303932454730303039324547304631353041 5D'.replace(/ /g,''),'hex')], sent=[0x82,0x72,0xF1,0x1A,0x80,0x7F];
    A.equal(frm.length,64); A.deepEqual([...P.wholeAnswer(frm,0x72)],frm); A.equal(P.wholeAnswer(frm,0x12),null); A.equal(P.wholeAnswer(frm.slice(0,-1),0x72),null); A.equal(P.wholeAnswer([...frm.slice(0,-1),0],0x72),null);
    const wait=[0x83,0xF1,0x29,0x7F,0x1A,0x78,0xAE]; A.equal(P.wholeAnswer(wait,0x29),null,'"answer coming" is not an answer'); A.equal(P.wholeAnswer([...wait,...refusal(0x29,0x12)],0x29)[5],0x12);
    let calls=0; const late={write:async()=>{},purge:async()=>{},read:async(n,ms)=>{ calls++; if(calls===1) return Uint8Array.from(sent.slice(0,4)); if(calls===2) return Uint8Array.from(sent.slice(4)); if(calls===3){ await sleep(ms+5); throw new Error('timed out'); } if(calls===4) return Uint8Array.from(frm); await sleep(ms); throw new Error('timed out'); }};
    const r=await P.probeOne(late,0x72,FAST); A.equal(r.verdict,'answered'); A.equal(r.talks,true); A(P.summarize([r])[0].startsWith('CABLE AND CAR TALK')); }
  A.match(P.describeLines({dsr:true,cts:false,dcd:false}),/cable: yes\. Lines: DSR 1, CTS 0, DCD 0/); A.match(P.describeLines({dsr:false}),/cable: no /); A.match(P.describeLines(null),/could not be read/);
  { const f=fakeCable(a=>ident(a)), results=await P.runProbe(f,[0x12],{timing:FAST}); A.equal(results.length,1); A.equal(results[0].talks,true); }   // works with no "say"

  // ---- the command line
  A.deepEqual(P.parseArgs(['--port','COM4']),{list:false,all:false,help:false,port:'COM4',addr:0x12});
  A.deepEqual(P.parseArgs(['--port','com11','--all']),{list:false,all:true,help:false,port:'COM11',addr:0x12});
  A.equal(P.parseArgs(['--port',' COM4 ']).port,'COM4'); A.equal(P.parseArgs(['--port','/dev/ttyUSB0']).port,'/dev/ttyUSB0');
  A.equal(P.parseArgs(['--port','COM4','--addr','18']).addr,0x18); A.equal(P.parseArgs(['--addr','0x60','--port','COM4']).addr,0x60); A.equal(P.parseArgs(['--port','COM4','--addr','0']).addr,0); A.equal(P.parseArgs(['--port','COM4','--addr','7f']).addr,0x7F);
  A.equal(P.parseArgs(['--list']).list,true); A.equal(P.parseArgs(['--list','--port','COM4']).list,true); A.equal(P.parseArgs(['--help']).help,true);
  for(const bad of ['COM','COM4; del x','COM4 --addr 12','4','LPT1','COM1234','C:\\Windows\\x','\\\\.\\COM4','../etc/passwd','/dev/../etc/passwd','/etc/passwd','COM4&calc','"COM4"',''])
    A.throws(()=>P.parseArgs(['--port',bad]),/port name|needs a value/,bad);
  A.throws(()=>P.parseArgs(['--port']),/needs a value/); A.throws(()=>P.parseArgs(['--port','--all']),/needs a value/); A.throws(()=>P.parseArgs(['--addr']),/needs a value/);
  for(const bad of ['zz','123','0x123','1g','-1','12h','18 19','']) A.throws(()=>P.parseArgs(['--port','COM4','--addr',bad]),/not an address/,bad);
  A.throws(()=>P.parseArgs(['--port','COM4','--addr','F1']),/this tool itself/);
  A.throws(()=>P.parseArgs([]),/which port/); A.throws(()=>P.parseArgs(['--all']),/which port/);
  A.throws(()=>P.parseArgs(['--port','COM4','--all','--addr','12']),/either --addr or --all/);
  for(const bad of ['--write','--clear','--service','COM4','--data']) A.throws(()=>P.parseArgs(['--port','COM4',bad]),/Unknown option/,bad);

  // ---- why a port would not open
  A(/in use by another program/.test(P.explainOpenError(new Error('Opening COM4: Access denied'),'COM4')));
  A(/in use by another program/.test(P.explainOpenError(new Error('Error Resource temporarily unavailable Cannot lock port'),'/dev/ttyUSB0')));
  A(/no port called COM9/.test(P.explainOpenError(new Error('Opening COM9: File not found'),'COM9')));
  A(/no port called/.test(P.explainOpenError(new Error('Error: No such file or directory, cannot open COM4'),'COM4')));
  A.equal(P.explainOpenError(new Error('something odd'),'COM4'),'COM4 could not be opened: something odd');

  // ---- the port list
  A.deepEqual(P.portLines([]),['No serial ports found. Is the cable plugged in and its driver installed?']);
  { const l=P.portLines([{path:'COM4',manufacturer:'FTDI',vendorId:'0403',productId:'6001'},{path:'COM1'}]); A(/COM4.*FTDI.*0403\/6001.*probably the K\+DCAN cable/.test(l[0])); A(/COM1.*unknown.*----\/----$/.test(l[1])); }

  // ---- the Windows starter
  { const cmd=fs.readFileSync(path.join(__dirname,'..','Probe E90.cmd'),'utf8'); A(!/[^\r]\n/.test(cmd),'CRLF line ends'); A(cmd.includes('cd /d "%~dp0"')); A(cmd.includes('node bridge\\probe.js --list')); A(/set PORT=COM4\b/.test(cmd)); A(/set \/p PORT=/.test(cmd)); A(cmd.includes('node bridge\\probe.js --port "%PORT%" --all')); A(cmd.includes("Jerrekt's Tuning.cmd")); A(/\r\npause\r\n$/.test(cmd)); }

  console.log('PROBE ALL PASS');
})().catch(e=>{ console.error(e); process.exit(1); });
