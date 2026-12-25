// Fallback engine: runs each job through EdiabasTest.exe, the console tool that ships with
// EdiabasLib (C#, GPL-3.0, https://github.com/uholeschak/ediabaslib). EdiabasLib is proven
// with plain FTDI K+DCAN cables; EdiabasX (engine.js) is not yet proven on our car.
//
// The tool is a separate program started once per job. None of its code is copied here.
// Everything this file knows about the tool comes from reading its source, not from running
// it (see EDIABASLIB.md, "Not verified"). Source read at commit bb11b118 (2026-12-24):
//   T  = EdiabasLib/EdiabasTest/Program.cs
//   EN = EdiabasLib/EdiabasLib/EdiabasNet.cs
//
// What the tool does with our arguments:
//   --ifh=STD:OBD   interface handler for serial K-line/D-CAN cables         (T:57, T:136-138)
//   -p COM4         the cable's COM port                                     (T:51, T:179-182)
//   -s <path>       module file. Its FOLDER becomes the ECU path and its name WITHOUT the
//                   extension is looked up there, so the extension we pass does not choose
//                   between .grp and .prg: a .prg of that name wins          (T:200, T:258, EN:5433-5447)
//   -o <file>       output goes to this file in Windows-1252                 (T:18, T:98)
//   -j <job>        job to run. A "#" would start job arguments (T:214-253); this engine
//                   never sends one for a job the page asked for.
//
// Read only: run() starts the tool with exactly the job name it was given. The one job this
// engine runs by itself is _JOBS (lists a module file's job names, sends nothing job-specific).
const fs=require('fs'), os=require('os'), path=require('path'), childProcess=require('child_process');

const NAME=/^[A-Za-z0-9_]{1,32}$/;        // module file name, same rule as CAR.okEcu
const JOB=/^[A-Z][A-Z0-9_]{1,63}$/;       // same rule as CAR.jobClass: no leading "_", no "#"
const err=(kind,message,extra)=>Object.assign(new Error(message),{kind},extra||{});

// ---- reading the tool's output ------------------------------------------------------------
// Lines the tool writes, in order (all through _outputWriter, one WriteLine each):
//   "API Version: 7.7.3"                                   T:114
//   "JOB: <name>"                                          T:255
//   "Progress: ..."                                        T:343   (only if a job reports progress)
//   "Error occured: 0x00000013 IFH-0009: NO RESPONSE ..."  T:355   (their spelling; code is the
//                                                                   number of EN:610-1011, text EN:1015-)
//   "ResolveSgbdFile failed: <text>"                       T:264   (module file not found, or the
//                                                                   module did not identify itself)
//   "Job execution failed: <text>"                         T:277
//       <text> is the exception message, then inner messages, then a .NET stack trace on
//       further lines ("   at ...")                        EN:3817-3864
//   "Variant: <VARIANTE of set 0>"                         T:366-370
//   "DATASET: <n>"   n counts from 0; 0 is the system set  T:377   (system set: EN:4633-4641)
//   "<NAME>: <value>"   results of a set, sorted by name   T:378, T:536
//   ""                  one empty line after the last set  T:540
// Other one-line failures: "No sgbd file specified" T:104, "No jobs specified" T:110,
// "Interface not valid" T:158, any other exception's message T:316. Exit code is 0 when all
// jobs ran and 1 for every failure (T:89, 105, 111, 159, 266, 288, 317, 324).
//
// How a value is written (T:383-449):
//   string   as it is                                      T:385
//   real     "R: 12.345000"   always 6 decimals            T:389
//   integer  "<T>: <decimal> 0x<HEX>" where <T> is B (8 bit), C (char), W (16 bit),
//            I (16 bit signed), D (32 bit), L (32 bit signed, 8 hex digits),
//            QW (64 bit), L (64 bit signed, 16 hex digits) T:396-426
//   binary   "AA BB CC " two hex digits and a space per byte, so the line ends in a space  T:447
// The text does not say which kind a value is, so it is recognised by its look. A string that
// happens to look exactly like one of the other forms would be misread; an empty binary and
// an empty string look the same and come out as ''.
const INT_TYPES={B:'byte',C:'char',W:'word',I:'int',D:'dword',L:'long',QW:'qword'};
function parseValue(raw){
  let m=/^R: (.+)$/.exec(raw);
  if(m){ const n=Number(m[1]); if(/^-?\d+\.\d{6}$/.test(m[1])&&Number.isFinite(n)) return {type:'real',value:n}; }
  m=/^(B|C|W|I|D|L|QW): (-?\d+) 0x([0-9A-F]+)$/.exec(raw);
  if(m){ const n=Number(m[2]); return {type:m[1]==='L'&&m[3].length===16?'longlong':INT_TYPES[m[1]],value:Number.isSafeInteger(n)?n:m[2]}; } // too big for a JS number: keep the digits
  if(/^([0-9A-F]{2} )+$/.test(raw)) return {type:'binary',value:raw.replace(/ /g,'')};
  return {type:'string',value:raw};
}
// "EDIABAS_IFH_0009" or "IFH-0009: ..." -> "IFH-0009"
const errorId=s=>{ const m=/\b(?:EDIABAS_)?([A-Z]{3})[-_](\d{4})\b/.exec(String(s||'')); return m?m[1]+'-'+m[2]:''; };

// Pure: the tool's whole output text -> what it said. Never throws.
//   {apiVersion, job, variant, sets, error:{code,id,text}|null, failed:{stage,text}|null, other:[lines]}
// sets is in the bridge's shape: set 0 is the system set (with VARIANTE), each value {name,type,value,unit}.
function parseOutput(text){
  const out={apiVersion:'',job:'',variant:'',sets:[],error:null,failed:null,other:[]};
  let set=null, last=null, m;
  for(const line of String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/)){
    if(out.failed){ if(line.trim()) out.failed.text+='\n'+line; continue; }   // exception text and stack trace run to the end
    if((m=/^DATASET: (\d+)$/.exec(line))&&+m[1]===out.sets.length){ set=[]; last=null; out.sets.push(set); continue; }   // the number must be the next one, so a text line that looks like a header is not taken for one
    if(set){
      if((m=/^([A-Za-z_][A-Za-z0-9_]*): ?(.*)$/.exec(line))){ last={name:m[1],...parseValue(m[2]),unit:''}; set.push(last); }
      else if(line!==''&&last&&last.type==='string') last.value+='\n'+line;      // a text value that itself had a line break
      else if(line!=='') out.other.push(line);
      continue;
    }
    if((m=/^API Version: (.*)$/.exec(line))) out.apiVersion=m[1].trim();
    else if((m=/^JOB: (.*)$/.exec(line))) out.job=m[1].trim();
    else if((m=/^Variant: (.*)$/.exec(line))) out.variant=m[1].trim();
    else if((m=/^Error occured: 0x([0-9A-Fa-f]{8}) ?(.*)$/.exec(line))){ if(!out.error) out.error={code:parseInt(m[1],16),id:errorId(m[2]),text:m[2].trim()}; }
    else if((m=/^(ResolveSgbdFile failed|Job execution failed): ?(.*)$/.exec(line))) out.failed={stage:m[1][0]==='R'?'resolve':'job',text:m[2]};
    else if(/^Progress: /.test(line)||line.trim()===''){ /* nothing to keep */ }
    else out.other.push(line);
  }
  // Set 0 normally carries VARIANTE itself (EN:4633). If it ever does not, take the "Variant:" line.
  const sys=out.sets[0], own=sys&&sys.find(r=>r.name.toUpperCase()==='VARIANTE');
  if(own&&!out.variant) out.variant=String(own.value).trim();
  if(sys&&!own&&out.variant) sys.unshift({name:'VARIANTE',type:'string',value:out.variant,unit:''});
  return out;
}

// What went wrong, as an Error the bridge can explain. Codes: EN:610-1011, texts EN:1015-.
function failure(p,ecu,job,exit,consoleText){
  const id=(p.error&&p.error.id)||errorId(p.failed&&p.failed.text), first=((p.failed&&p.failed.text)||'').split('\n')[0];
  const said=[p.error&&p.error.text,first,...p.other,String(consoleText||'').trim()].filter(Boolean).join(' | ').slice(0,600)||`EdiabasTest ended with code ${exit} and no message.`;
  const more={detail:said,errorId:id,exitCode:exit};
  if(id==='IFH-0009') return err('timeout',`No answer from this module (${said}).`,more);                                     // NO RESPONSE FROM CONTROLUNIT
  if(/No variant found/.test(first)) return err('timeout',`No answer from this module (it did not identify itself: ${said}).`,more); // EN:5363
  if(id==='SYS-0008') return err('nojob',`This module's file has no job named ${job}.`,more);                                 // JOB NOT FOUND, EN:5667
  if(id==='SYS-0002'||id==='SYS-0005'||/GetFileType: File not found|SGBD not found/.test(said)) return err('nofile',`No module file named ${ecu} in the BMW files folder (${said}).`,more); // EN:5449, EN:5699
  if(['IFH-0002','IFH-0003','IFH-0018','IFH-0019'].includes(id)) return err('port',`The cable port could not be used (${id}).`,more); // interface / port open errors, e.g. EdInterfaceObd.cs:1387. Only the code: the tool's words for IFH-0002 ("NO RESPONSE FROM INTERFACE") would read as a silent module to the bridge; they are in .detail
  return err('engine',`EdiabasTest: ${said}`,more);
}

// ---- the engine ---------------------------------------------------------------------------
// cfg: ecuPath, options.port, timeoutMs, ediabasLib:{exe, timeoutMs?, variantCacheMs?}, spawn? (tests)
function ediabasLibEngine(cfg){
  const lib=cfg.ediabasLib||{}, exe=lib.exe||'', spawn=cfg.spawn||childProcess.spawn;
  const port=()=>(cfg.options&&cfg.options.port)||'';
  // A whole run of the tool (start .NET, open the port, identify the module, run the job) gets this long.
  const timeoutMs=lib.timeoutMs||Math.max(cfg.timeoutMs||0,20000);   // each run starts the tool, opens the port and identifies the module
  // How long a group file's identified variant is reused. Kept short on purpose: if the cable is moved
  // to another car while the bridge stays open, the old car's variant must not be used for long.
  const cacheMs=lib.variantCacheMs===undefined?60*1000:lib.variantCacheMs;   // short, so moving the cable to another car is picked up
  const variants=new Map();   // 'D_MOTOR' -> {file:'msd80.prg', at:ms}
  let running=null, chain=Promise.resolve();
  const serial=fn=>{ const p=chain.then(fn,fn); chain=p.catch(()=>{}); return p; };   // one tool run at a time: one cable

  const list=()=>fs.existsSync(cfg.ecuPath)?fs.readdirSync(cfg.ecuPath).filter(f=>/\.(grp|prg)$/i.test(f)):[];
  const find=(all,name,ext)=>all.find(f=>f.toUpperCase()===name.toUpperCase()+ext)||null;
  const decode=buf=>{ try{ return new TextDecoder('windows-1252').decode(buf); }catch(e){ return buf.toString('latin1'); } };

  // Start the tool for one job string and give back its parsed output. Argument array, no shell.
  function tool(file,jobString){
    return new Promise((ok,no)=>{
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kaizen-ediabas-')), outFile=path.join(dir,'out.txt');
      const args=['--ifh=STD:OBD','-p',port(),'-s',path.join(cfg.ecuPath,file),'-o',outFile,'-j',jobString];
      let child, timer=null, done=false, stopped=false, consoleText='';
      const finish=(fn,v)=>{ if(done) return; done=true; clearTimeout(timer); if(running===child) running=null; let text=''; try{ text=decode(fs.readFileSync(outFile)); }catch(e){} try{ fs.rmSync(dir,{recursive:true,force:true}); }catch(e){} fn(typeof v==='function'?v(text):v); };
      const noExe=e=>err('setup',`EdiabasTest.exe could not be started (${e&&e.code||e&&e.message||'unknown reason'}). Check "ediabasLib": {"exe": ...} in bridge/config.json and that the .NET Framework 4.8.1 runtime is installed. See bridge/EDIABASLIB.md.`);
      try{ child=spawn(exe,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']}); }catch(e){ return finish(no,noExe(e)); }
      running=child;
      const keep=d=>{ if(consoleText.length<4000) consoleText+=d.toString('latin1'); };   // only used to explain a failure
      if(child.stdout) child.stdout.on('data',keep); if(child.stderr) child.stderr.on('data',keep);
      // Wait for the stopped tool to really exit (it holds the cable port), but no longer than 3 s.
      timer=setTimeout(()=>{ stopped=true; try{ child.kill(); }catch(e){} const end=()=>finish(no,err('timeout',`EdiabasTest did not finish within ${Math.round(timeoutMs/100)/10} s and was stopped. No answer from this module, or the cable is not responding.`,{killed:true})); child.once('close',end); setTimeout(end,3000).unref(); },timeoutMs);
      child.on('error',e=>stopped||finish(no,noExe(e)));
      child.on('close',code=>stopped||finish(ok,text=>({code,consoleText,...parseOutput(text)})));
    });
  }

  // Run one job on a module file name and return its result sets, or throw an explained Error.
  async function runJob(ecu,jobString,jobName){
    if(!exe||!fs.existsSync(exe)) throw err('setup',`EdiabasTest.exe was not found${exe?' at '+exe:''}. Set "ediabasLib": {"exe": "C:/path/EdiabasTest.exe"} in bridge/config.json. See bridge/EDIABASLIB.md.`);
    if(!port()) throw err('port','No cable port is set. Put "options": {"port": "COM4"} in bridge/config.json.');
    const all=list(), key=ecu.toUpperCase();
    const own=find(all,ecu,'.GRP')||find(all,ecu,'.PRG'); if(!own) throw err('nofile',`No module file named ${ecu} in the BMW files folder.`);
    // A group file makes the tool ask the module who it is on every start (EN:5337-5371). Once it has
    // told us the variant, later jobs go straight to that variant's own file.
    const hit=variants.get(key), cached=hit&&Date.now()-hit.at<cacheMs&&all.includes(hit.file)?hit.file:null;
    if(hit&&!cached) variants.delete(key);
    let r; try{ r=await tool(cached||own,jobString); }catch(e){ variants.delete(key); throw e; }
    if(r.code!==0||r.error||r.failed||!r.sets.length){ variants.delete(key); throw failure(r,ecu,jobName,r.code,r.consoleText); }   // after any failure, identify afresh next time
    // Cache only when: we went through a group file, the tool named a variant, it is a plain name,
    // and that variant's .prg is really in the folder.
    if(!cached&&/\.grp$/i.test(own)&&cacheMs>0&&NAME.test(r.variant)&&r.variant.toUpperCase()!==key){ const prg=find(all,r.variant,'.PRG'); if(prg) variants.set(key,{file:prg,at:Date.now()}); }
    return r.sets;
  }
  const checkEcu=ecu=>{ if(typeof ecu!=='string'||!NAME.test(ecu)) throw err('bad','That is not a module file name.'); };

  return {
    name:'EdiabasLib (EdiabasTest.exe)', simulated:false,
    describe:()=>({ecuPath:cfg.ecuPath,ecuPathFound:fs.existsSync(cfg.ecuPath),fileCount:list().length,port:port(),interface:'STD:OBD',exe,exeFound:!!exe&&fs.existsSync(exe)}),
    files:async()=>{ variants.clear(); return list(); },   // the page lists files when it connects: start fresh
    // _JOBS gives one set per job, each holding JOBNAME (EN:5927-5951). "ALL" is EdiabasLib's own
    // extension that also lists jobs living in a shared base file (EN:5933-5938), which can be run
    // like any other. Comments would need one more internal job per job name, so they are left empty.
    jobs:ecu=>serial(async()=>{ checkEcu(ecu);
      const sets=await runJob(ecu,'_JOBS#ALL','_JOBS'), seen=new Set(), out=[];
      for(const set of sets.slice(1)){ const r=set.find(x=>x.name.toUpperCase()==='JOBNAME'); const n=r?String(r.value).trim():''; if(n&&!seen.has(n.toUpperCase())){ seen.add(n.toUpperCase()); out.push({name:n,comment:'',args:[]}); } }
      return out; }),
    run:(ecu,job,params)=>serial(async()=>{ checkEcu(ecu);
      const j=typeof job==='string'?job.trim().toUpperCase():'';
      if(!JOB.test(j)) throw err('bad','That is not a job name.');
      if(params!==undefined&&!(Array.isArray(params)&&params.length===0)) throw err('bad','Job arguments are not accepted.');
      return runJob(ecu,j,j); }),
    close:async()=>{ variants.clear(); const c=running; running=null; if(c){ try{ c.kill(); }catch(e){} } }
  };
}
module.exports={ediabasLibEngine,parseOutput};
