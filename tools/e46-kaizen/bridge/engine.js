// The two engines the bridge can run jobs on.
//  real: EdiabasX (open-source engine, npm) running BMW's module files from a folder on this laptop.
//  sim:  made-up modules and faults, for trying the page without a car. Always labelled SIMULATED.
const fs=require('fs'), path=require('path'), CAR=require('../src/car.js'), {steadyPort}=require('./port.js');

// Results cross to the page as JSON: bytes become hex text.
const plain=sets=>(sets||[]).map(set=>set.map(r=>({name:r.name,type:r.type,value:r.value instanceof Uint8Array||Buffer.isBuffer(r.value)?Buffer.from(r.value).toString('hex').toUpperCase():typeof r.value==='bigint'?Number(r.value):r.value,unit:r.unit||''})));

async function realEngine(cfg){
  const {Ediabas}=await import('@emdzej/ediabasx-ediabas');
  const {createInterface}=await import('@emdzej/ediabasx-interfaces');
  const {addBmwFast}=require('./bmwfast.js');
  let ed=null, loaded=null;
  const err=(kind,message)=>Object.assign(new Error(message),{kind});
  const list=()=>fs.existsSync(cfg.ecuPath)?fs.readdirSync(cfg.ecuPath).filter(f=>/\.(grp|prg)$/i.test(f)):[];
  const resolve=ecu=>{ const want=ecu.toUpperCase(), all=list(); return all.find(f=>f.toUpperCase()===want+'.GRP')||all.find(f=>f.toUpperCase()===want+'.PRG')||null; };
  const portTrouble=e=>/ENOENT|EACCES|EBUSY|Access denied|cannot open|Opening|Port is not open|port is closed|Serial port (not open|closed)|File not found/i.test(String(e&&e.message));
  const close=async()=>{ const e=ed; ed=null; loaded=null; if(e){ try{ await e.disconnect(); }catch(x){} } };
  // On connect the library normally sends two test telegrams meant for a special adapter. A plain cable on a D-CAN car
  // should not get those, so "probeAdapter": false in the config builds the interface without that probe.
  // Leave the probe on for K-line cars (E46, E36): the library's K-line path relies on it.
  async function makeIface(){ const o=cfg.options||{}; let iface;
    if(cfg.interface==='kdcan'&&o.probeAdapter===false){ const {SerialInterface}=await import('@emdzej/ediabasx-interface-serial'), {NodeSerialTransport}=await import('@emdzej/ediabasx-interface-serial/node');
      iface=new SerialInterface({port:o.port,baudRate:115200,dataBits:8,parity:'none',stopBits:1,timeoutMs:o.timeoutMs||5000,probeAdapterOnConnect:false,transport:new NodeSerialTransport()}); }
    else iface=createInterface(cfg.interface,o);
    if(iface.transport&&iface.transport.portClass) iface.transport.portClass=steadyPort(iface.transport.portClass); // see port.js
    return iface; }
  // Open the cable. Only kept once the connect worked, so a failed try is tried again next time.
  async function open(){ if(!cfg.makeInterface&&(!cfg.options||!cfg.options.port)) throw err('port','No cable port is set. Put "options": {"port": "COM4"} in bridge/config.json.');
    const iface=cfg.makeInterface?cfg.makeInterface():await makeIface(); addBmwFast(iface,cfg.log); // makeInterface: tests pass a fake cable
    const e=new Ediabas({ecuPath:cfg.ecuPath,interface:iface,timeout:cfg.timeoutMs}); await e.connect(); ed=e; }
  const stillGroup=()=>/\.grp$/i.test(String((ed.getSgbdInfo()||{}).path||''));
  // Job names in the loaded file: the described jobs, or the bare job table when a file has no descriptions.
  function jobList(){ const a=ed.getJobs().map(j=>({name:j.name,comment:j.comment||'',args:j.args||[]})); if(a.length) return a; const p=ed.prg; return p&&Array.isArray(p.binaryJobs)?p.binaryJobs.map(j=>({name:j.name,comment:'',args:[]})):[]; }
  // Load the module file. A group file only becomes the real module's file once the module has
  // answered, and INFO (which sends nothing itself) makes the engine do that hand-over.
  async function load(ecu){
    if(!ed) await open();
    if(loaded===ecu) return;
    const file=resolve(ecu); if(!file) throw err('nofile',`No module file named ${ecu} in the BMW files folder.`);
    loaded=null; await ed.loadSgbd(file);
    if(/\.grp$/i.test(file)){ try{ await ed.executeJob('INFO'); }catch(e){} if(stillGroup()) throw err('timeout','No answer from this module (it did not identify itself).'); }
    loaded=ecu;
  }
  // Run something against the car. After any failure the module is loaded fresh next time, and a cable
  // problem closes the port so the next try reopens it.
  async function guarded(fn){ try{ return await fn(); }catch(e){ loaded=null; if(portTrouble(e)||e.kind==='port') await close(); throw e; } }
  return {
    makeIface,   // for the tests
    name:'EdiabasX', simulated:false,
    describe:()=>({ecuPath:cfg.ecuPath,ecuPathFound:fs.existsSync(cfg.ecuPath),fileCount:list().length,port:(cfg.options&&cfg.options.port)||'',interface:cfg.interface}),
    makeIface,   // for the tests
    files:async()=>{ loaded=null; return list(); },   // the page lists files when it connects: identify modules afresh
    jobs:ecu=>guarded(async()=>{ await load(ecu); return jobList(); }),
    run:(ecu,job)=>guarded(async()=>{ if(CAR.jobClass(job)!=='read') throw err('blocked','Not a read job.'); await load(ecu);
      // The engine has no "no such job" error: an unknown name would run from the start of the file. Check first.
      if(!jobList().some(j=>String(j.name).toUpperCase()===job)) throw err('nojob',`This module's file has no job named ${job}.`);
      return plain(await ed.executeJob(job)); }),
    close
  };
}

// ---- simulated car. Every text says SIMULATED so it can't be mistaken for a real read.
function simEngine(){
  const sys=(ecu,v,job,n)=>[{name:'VARIANTE',value:v},{name:'OBJECT',value:v.toLowerCase()},{name:'JOBNAME',value:job},{name:'SAETZE',value:n},{name:'GRUPPE',value:ecu.toLowerCase()}];
  const ok={name:'JOB_STATUS',value:'OKAY'};
  const fault=(nr,txt,o={})=>[{name:'F_ORT_NR',value:nr},{name:'F_ORT_TEXT',value:'SIMULATED: '+txt},{name:'F_HFK',value:o.n??1},{name:'F_VORHANDEN_TEXT',value:o.now===false?'Fault not present now':'Fault present now'},{name:'F_ART1_TEXT',value:o.kind||'--'},...(o.p?[{name:'F_PCODE',value:o.p}]:[]),...(o.km?[{name:'F_UW1_TEXT',value:'Mileage'},{name:'F_UW1_WERT',value:o.km},{name:'F_UW1_EINH',value:'km'}]:[])];
  const M={
    D_MOTOR:{v:'SIMDME',faults:[fault(0x29CD,'misfire, cylinder 1',{n:4,p:0x0301,km:180432}),fault(0x2A82,'intake VANOS, control fault',{now:false,p:0x0012})],status:{STATUS_MOTORDREHZAHL:()=>[{name:'STAT_MOTORDREHZAHL_WERT',value:700+Math.round(Math.random()*40),unit:'1/min'}],STATUS_MOTORTEMPERATUR:()=>[{name:'STAT_MOTORTEMPERATUR_WERT',value:88+Math.random()*2,unit:'degC'}],STATUS_UBATT:()=>[{name:'STAT_UBATT_WERT',value:12.4+Math.random()*0.1,unit:'V'}]}},
    D_CAS:{v:'SIMCAS',faults:[],status:{C_FA_LESEN:()=>[{name:'FAHRZEUGAUFTRAG',value:'E90_#0311*SIMU%0000&SIMU$1CA$205$2VB$4AD$521'}]}},
    D_KOMBI:{v:'SIMKOMBI',faults:[fault(0xA3B1,'tire pressure module, no message',{n:12})],status:{}},
    D_LM:{v:'SIMFRM',faults:[],status:{C_FA_LESEN:()=>[{name:'FAHRZEUGAUFTRAG',value:'E90_#0311*SIMU%0000&SIMU$1CA$205$2VB$4AD$521'}]}},
    D_DSC:{v:'SIMDSC',faults:[fault(0x5E20,'tire pressure, signal missing',{now:true})],status:{}},
    D_RDC:{v:'SIMRDC',faults:[fault(0x4B01,'wheel sensor front left, no signal'),fault(0x4B02,'wheel sensor front right, no signal'),fault(0x4B03,'wheel sensor rear left, no signal'),fault(0x4B04,'wheel sensor rear right, no signal')],status:{}},
    D_KLIMA:{v:'SIMIHKA',faults:[],status:{}}
  };
  const silent=new Set(['D_EGS','D_KBM','D_SIM']); // present as files, no answer from the "car"
  const get=ecu=>{ const m=M[ecu.toUpperCase()]; if(m) return m; if(silent.has(ecu.toUpperCase())) throw Object.assign(new Error('SIMULATED: no answer from this module.'),{kind:'timeout'}); throw Object.assign(new Error(`No module file named ${ecu}.`),{kind:'nofile'}); };
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  return {
    name:'Simulated car', simulated:true,
    describe:()=>({ecuPath:'(simulated)',ecuPathFound:true,fileCount:Object.keys(M).length+silent.size,port:'(none)',interface:'simulation'}),
    files:async()=>[...Object.keys(M),...silent].map(k=>k+'.GRP'),
    jobs:async ecu=>{ const m=get(ecu); return ['IDENT','FS_LESEN','FS_LOESCHEN','STEUERN_SIMULATED_OUTPUT',...Object.keys(m.status)].map(name=>({name,comment:'SIMULATED',args:[]})); },
    run:async(ecu,job)=>{ await wait(60); const m=get(ecu), J=job.toUpperCase();
      if(J==='IDENT') return [sys(ecu,m.v,J,1),[{name:'ID_BMW_NR',value:'0000000'},{name:'ID_SW_NR_FSV',value:'SIM'},ok]];
      if(J==='FS_LESEN') return [sys(ecu,m.v,J,m.faults.length+1),...m.faults,[ok]];
      if(m.status[J]) return [sys(ecu,m.v,J,1),[...m.status[J](),ok]];
      throw Object.assign(new Error(`SIMULATED: this module has no job ${job}.`),{kind:'nojob'}); },
    close:async()=>{}
  };
}
module.exports={realEngine,simEngine,plain};
