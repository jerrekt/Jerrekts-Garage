#!/usr/bin/env node
// Dry run, no cable and no car needed: shows which connection types each BMW module file tries, in order.
//
//   node bridge/dryrun.js "C:/EDIABAS/Ecu"                 (the usual E90 files)
//   node bridge/dryrun.js "C:/EDIABAS/Ecu" D_MOTOR D_CAS    (these files)
//
// Why: a group file (.grp) tries one connection type after another until a module answers, but the
// engine gives up at the first one that gets no answer. If a file's first try is not D-CAN (0x110)
// or BMW-FAST (0x10f), the bridge cannot reach that module on an E90 through the group file.
// Nothing is sent anywhere: the "cable" here is a dummy that never answers.
const {realEngine}=require('./engine.js'), CAR=require('../src/car.js');
const dummy={open:async()=>{},close:async()=>{},configure:async()=>{},setDtr:async()=>{},setRts:async()=>{},setBreak:async()=>{},purge:async()=>{},write:async()=>{},read:async(n,ms)=>{ await new Promise(r=>setTimeout(r,Math.min(ms,5))); throw new Error('Serial read timed out'); }};
(async()=>{
  const folder=process.argv[2]; if(!folder){ console.log('Give the BMW files folder, for example: node bridge/dryrun.js "C:/EDIABAS/Ecu"'); process.exit(2); }
  const {SerialInterface}=await import('@emdzej/ediabasx-interface-serial');
  const files=process.argv.slice(3).length?process.argv.slice(3):[...new Set(CAR.MODULES.e90.flatMap(m=>m.try))];
  for(const ecu of files){ if(!CAR.okEcu(ecu)){ console.log(ecu,'| not a module file name'); continue; }
    const seen=[], t=Date.now();
    const eng=await realEngine({ecuPath:folder,interface:'kdcan',options:{port:'DRYRUN'},log:o=>o.concept&&seen.push(o.concept+' (D-CAN framing ok, waits '+o.stdMs+' ms)'),
      makeInterface:()=>{ const i=new SerialInterface({port:'DRYRUN',transport:dummy,probeAdapterOnConnect:false,timeoutMs:300}), s=i.setCommParameter.bind(i); i.setCommParameter=async p=>{ seen.push('0x'+(p[0]>>>0).toString(16)+' (K-line type, not D-CAN)'); return s(p); }; return i; }});
    let out; try{ await eng.run(ecu,'IDENT'); out='answered, which a dummy cable should never do'; }catch(e){ out=e.kind==='nofile'?'file not in the folder':'no answer (expected here)'; }
    console.log(ecu.padEnd(10),'|',seen.join(' -> ')||'no connection type set','|',(Date.now()-t)+' ms','|',out); await eng.close(); }
})().catch(e=>{ console.error(e.message); process.exit(1); });
