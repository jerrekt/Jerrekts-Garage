// Tests for bridge/ediabaslib.js. Plain node: `node bridge/ediabaslib-test.js`.
// No car, no cable and no EdiabasTest.exe here: the tool is replaced by a fake spawn that writes
// the text the real tool would write. That text is built strictly from the tool's source
// (EdiabasLib commit bb11b118), T = EdiabasLib/EdiabasTest/Program.cs, EN = EdiabasLib/EdiabasLib/EdiabasNet.cs:
//   T:114  _outputWriter.WriteLine("API Version: {0}", EdiabasNet.EdiabasVersionString);     -> "7.7.3" (EN:595, EN:2532-2538)
//   T:255  _outputWriter.WriteLine("JOB: " + jobName);
//   T:264  _outputWriter.WriteLine("ResolveSgbdFile failed: " + EdiabasNet.GetExceptionText(ex));
//   T:277  _outputWriter.WriteLine("Job execution failed: " + EdiabasNet.GetExceptionText(ex));
//   T:355  WriteLine(string.Format(Culture, "Error occured: 0x{0:X08} {1}", (UInt32)error, errorText));
//   T:370  _outputWriter.WriteLine("Variant: " + data);
//   T:377  _outputWriter.WriteLine(string.Format(Culture, "DATASET: {0}", dataSet));
//   T:378  foreach (string key in resultDict.Keys.OrderBy(x => x))                            -> names sorted
//   T:385  string: the text itself
//   T:389  "R: {0:0.000000}"
//   T:397-425  "B: {0} 0x{1:X02}", "C: ...X02", "W: {0} 0x{1:X04}", "I: ...X04", "D: {0} 0x{1:X08}",
//              "L: ...X08", "QW: {0} 0x{1:X016}", "L: {0} 0x{1:X016}"
//   T:447  binary: "{0:X02} " per byte
//   T:536  _outputWriter.WriteLine(resultData.Name + ": " + sbResult);
//   T:540  _outputWriter.WriteLine();   after the last set
//   EN:4633-4664  system set: VARIANTE (upper case), GRUPPE and FAMILIE (lower case), OBJECT, JOBNAME, SAETZE (W),
//                 JOBSTATUS, UBATTCURRENT/UBATTHISTORY/IGNITIONCURRENT/IGNITIONHISTORY (I, -1 with no reading)
//   EN:4184  exception message "Error occurred: {errorCode}"; EN:619-622 IFH_0009 = 19; EN:1026 its text
//   EN:703 SYS_0008 = 98; EN:1105 "SYS-0008: JOB NOT FOUND"
//   EN:5927-5951  _JOBS: one set per job with JOBNAME
const assert=require('assert'), fs=require('fs'), os=require('os'), path=require('path'), {EventEmitter}=require('events');
const {ediabasLibEngine,parseOutput}=require('./ediabaslib.js'), CAR=require('../src/car.js');

const CRLF=lines=>lines.join('\r\n')+'\r\n';
const sysSet=(variant,group,job,n)=>['DATASET: 0','FAMILIE: ',`GRUPPE: ${group}`,'IGNITIONCURRENT: I: -1 0xFFFF','IGNITIONHISTORY: I: -1 0xFFFF',`JOBNAME: ${job}`,'JOBSTATUS: ',`OBJECT: ${variant.toLowerCase()}`,`SAETZE: W: ${n} 0x${n.toString(16).toUpperCase().padStart(4,'0')}`,'UBATTCURRENT: I: -1 0xFFFF','UBATTHISTORY: I: -1 0xFFFF',`VARIANTE: ${variant}`];
const head=job=>['API Version: 7.7.3',`JOB: ${job}`];

const IDENT=(group='d_motor')=>CRLF([...head('IDENT'),'Variant: MSD80',...sysSet('MSD80',group,'IDENT',1),
  'DATASET: 1','ID_BMW_NR: 7599902','ID_DATUM_KW: B: 12 0x0C','ID_LIEF_TEXT: Siemens VDO','ID_SW_NR_FSV: 8.2','JOB_STATUS: OKAY','_TEL_ANTWORT: 9F F1 12 5A 80 ','']);
const FAULTS=CRLF([...head('FS_LESEN'),'Variant: MSD80',...sysSet('MSD80','d_motor','FS_LESEN',3),
  'DATASET: 1','F_ART1_TEXT: Signal oder Wert oberhalb Schwelle','F_ART2_TEXT: --','F_HFK: B: 4 0x04','F_ORT_NR: W: 10701 0x29CD','F_ORT_TEXT: 29CD Verbrennungsaussetzer, Zylinder 1','F_PCODE: W: 769 0x0301','F_UW1_EINH: km','F_UW1_TEXT: Kilometerstand','F_UW1_WERT: R: 180432.000000','F_VORHANDEN_TEXT: Fehler momentan vorhanden','F_WARNUNG_TEXT: Warnlampe an',
  'DATASET: 2','F_ART1_TEXT: --','F_HFK: B: 1 0x01','F_ORT_NR: W: 10882 0x2A82','F_ORT_TEXT: 2A82 VANOS Einlass, Regelfehler (Prüfung)','F_PCODE: W: 18 0x0012','F_VORHANDEN_TEXT: Fehler momentan nicht vorhanden',
  'DATASET: 3','JOB_STATUS: OKAY','']);
const NO_ANSWER_GROUP=CRLF([...head('IDENT'),'Error occured: 0x00000013 IFH-0009: NO RESPONSE FROM CONTROLUNIT','ResolveSgbdFile failed: Error occurred: EDIABAS_IFH_0009','   at EdiabasLib.EdiabasNet.RaiseError(ErrorCodes error)','   at EdiabasLib.EdiabasNet.ResolveSgbdFile(String fileName)']);
const NO_ANSWER_JOB=CRLF([...head('FS_LESEN'),'Error occured: 0x00000013 IFH-0009: NO RESPONSE FROM CONTROLUNIT','Job execution failed: Error occurred: EDIABAS_IFH_0009','   at EdiabasLib.EdiabasNet.RaiseError(ErrorCodes error)']);
const NO_JOB=CRLF([...head('STATUS_NIX'),'Error occured: 0x00000062 SYS-0008: JOB NOT FOUND','Job execution failed: Error occurred: EDIABAS_SYS_0008','   at EdiabasLib.EdiabasNet.RaiseError(ErrorCodes error)']);
const NO_FILE=CRLF([...head('IDENT'),'ResolveSgbdFile failed: GetFileType: File not found','Parameter name: C:\\EDIABAS\\Ecu\\d_nix','   at EdiabasLib.EdiabasNet.GetFileType(String fileName)']);
const PORT_FAIL=CRLF([...head('IDENT'),'Error occured: 0x0000001C IFH-0018: INITIALIZATION ERROR','ResolveSgbdFile failed: Error occurred: EDIABAS_IFH_0018']);
const JOBS=CRLF([...head('_JOBS'),'Variant: MSD80',...sysSet('MSD80','d_motor','_JOBS',4),'DATASET: 1','JOBNAME: INFO','DATASET: 2','JOBNAME: IDENT','DATASET: 3','JOBNAME: FS_LESEN','DATASET: 4','JOBNAME: STATUS_MOTORDREHZAHL','']);
const TYPES=CRLF([...head('STATUS_X'),'Variant: MSD80','DATASET: 0','VARIANTE: MSD80','DATASET: 1',
  'A_BIN: 01 AB FF ','A_BYTE: B: 255 0xFF','A_CHAR: C: -1 0xFF','A_DWORD: D: 4294967295 0xFFFFFFFF','A_EMPTY: ','A_INT: I: -2 0xFFFE','A_LONG: L: -5 0xFFFFFFFB','A_LONGLONG: L: -5 0xFFFFFFFFFFFFFFFB','A_QWORD: QW: -1 0xFFFFFFFFFFFFFFFF','A_BIGQ: QW: 9007199254740993 0x0020000000000001','A_REAL: R: -12.345000','A_STR: R: not a number','A_TEXT: 12','A_WORD: W: 700 0x02BC','']);

// ---- parseOutput
{
  const p=parseOutput(IDENT());
  assert.strictEqual(p.apiVersion,'7.7.3'); assert.strictEqual(p.job,'IDENT'); assert.strictEqual(p.variant,'MSD80');
  assert.strictEqual(p.error,null); assert.strictEqual(p.failed,null); assert.deepStrictEqual(p.other,[]);
  assert.strictEqual(p.sets.length,2);
  assert.strictEqual(CAR.variant(p.sets),'MSD80'); assert.strictEqual(CAR.jobStatus(p.sets),'OKAY');
  assert.deepStrictEqual(p.sets[0].find(r=>r.name==='SAETZE'),{name:'SAETZE',type:'word',value:1,unit:''});
  assert.deepStrictEqual(p.sets[0].find(r=>r.name==='UBATTCURRENT'),{name:'UBATTCURRENT',type:'int',value:-1,unit:''});
  assert.deepStrictEqual(p.sets[0].find(r=>r.name==='JOBSTATUS'),{name:'JOBSTATUS',type:'string',value:'',unit:''});
  assert.deepStrictEqual(p.sets[1].find(r=>r.name==='ID_BMW_NR'),{name:'ID_BMW_NR',type:'string',value:'7599902',unit:''}); // a text of digits stays text
  assert.deepStrictEqual(p.sets[1].find(r=>r.name==='_TEL_ANTWORT'),{name:'_TEL_ANTWORT',type:'binary',value:'9FF1125A80',unit:''});
}
{ // every value form
  const s=parseOutput(TYPES).sets[1], v=n=>{ const r=s.find(x=>x.name===n); return [r.type,r.value]; };
  assert.deepStrictEqual(v('A_BIN'),['binary','01ABFF']); assert.deepStrictEqual(v('A_BYTE'),['byte',255]); assert.deepStrictEqual(v('A_CHAR'),['char',-1]);
  assert.deepStrictEqual(v('A_DWORD'),['dword',4294967295]); assert.deepStrictEqual(v('A_EMPTY'),['string','']); assert.deepStrictEqual(v('A_INT'),['int',-2]);
  assert.deepStrictEqual(v('A_LONG'),['long',-5]); assert.deepStrictEqual(v('A_LONGLONG'),['longlong',-5]); assert.deepStrictEqual(v('A_QWORD'),['qword',-1]);
  assert.deepStrictEqual(v('A_BIGQ'),['qword','9007199254740993']); // past what a JS number holds exactly: digits kept as text
  assert.deepStrictEqual(v('A_REAL'),['real',-12.345]); assert.deepStrictEqual(v('A_STR'),['string','R: not a number']);
  assert.deepStrictEqual(v('A_TEXT'),['string','12']); assert.deepStrictEqual(v('A_WORD'),['word',700]);
  for(const r of s) assert.deepStrictEqual(Object.keys(r),['name','type','value','unit']);
  JSON.stringify(s);
}
{ // errors
  let p=parseOutput(NO_ANSWER_GROUP);
  assert.deepStrictEqual(p.error,{code:19,id:'IFH-0009',text:'IFH-0009: NO RESPONSE FROM CONTROLUNIT'}); assert.strictEqual(p.failed.stage,'resolve'); assert.ok(/RaiseError/.test(p.failed.text)); assert.strictEqual(p.sets.length,0);
  p=parseOutput(NO_JOB); assert.strictEqual(p.error.code,98); assert.strictEqual(p.error.id,'SYS-0008'); assert.strictEqual(p.failed.stage,'job');
  p=parseOutput(NO_FILE); assert.strictEqual(p.error,null); assert.strictEqual(p.failed.stage,'resolve'); assert.ok(p.failed.text.startsWith('GetFileType: File not found'));
  p=parseOutput('No sgbd file specified\r\n'); assert.deepStrictEqual(p.other,['No sgbd file specified']); assert.strictEqual(p.sets.length,0);
  for(const junk of ['',null,undefined,'\r\n\r\n','DATASET: x\nfoo',': :',42]) assert.doesNotThrow(()=>parseOutput(junk));
}
{ // set 0 without VARIANTE gets it from the "Variant:" line; a text value with a line break is kept whole; LF-only text works
  const p=parseOutput('API Version: 7.7.3\nJOB: X\nVariant: ABC\nDATASET: 0\nJOBNAME: X\nDATASET: 1\nTXT: line one\n  line two\nNEXT: W: 1 0x0001\n\n');
  assert.strictEqual(CAR.variant(p.sets),'ABC'); assert.strictEqual(p.sets[1][0].value,'line one\n  line two'); assert.strictEqual(p.sets[1][1].value,1);
}

// ---- the engine with a fake tool
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kaizen-edl-test-'));
const ecuPath=path.join(tmp,'Ecu'), exe=path.join(tmp,'EdiabasTest.exe');
fs.mkdirSync(ecuPath); fs.writeFileSync(exe,'');
for(const f of ['d_motor.grp','MSD80.prg','d_egs.grp','d_cas.grp','notes.txt']) fs.writeFileSync(path.join(ecuPath,f),'');

// reply(args) -> {out, code, console} or 'hang'. The fake writes `out` (Windows-1252) to the -o file, then exits.
function fakeSpawn(reply){
  const calls=[];
  const spawn=(cmd,args,opts)=>{
    const c=new EventEmitter(); c.stdout=new EventEmitter(); c.stderr=new EventEmitter(); c.killed=false; c.kill=()=>{ c.killed=true; setImmediate(()=>c.emit('close',null)); return true; };
    calls.push({cmd,args:[...args],opts,child:c});
    const r=reply(args);
    if(r!=='hang') setImmediate(()=>{ if(r.error) return c.emit('error',r.error); if(r.out!=null) fs.writeFileSync(args[args.indexOf('-o')+1],Buffer.from(r.out,'latin1')); if(r.console) c.stdout.emit('data',Buffer.from(r.console)); c.emit('close',r.code??0); });
    return c;
  };
  return {spawn,calls};
}
const make=(reply,over={})=>{ const f=fakeSpawn(reply); return {f,e:ediabasLibEngine({ecuPath,options:{port:'COM4'},timeoutMs:2000,ediabasLib:{exe},spawn:f.spawn,...over})}; };
const fails=async(p,kind,re)=>{ try{ await p; }catch(e){ assert.strictEqual(e.kind,kind,`${e.kind}: ${e.message}`); if(re) assert.ok(re.test(e.message),e.message); return e; } assert.fail('should have failed with '+kind); };
const jobOf=args=>args[args.indexOf('-j')+1], fileOf=args=>path.basename(args[args.indexOf('-s')+1]);
const leftovers=()=>fs.readdirSync(os.tmpdir()).filter(f=>f.startsWith('kaizen-ediabas-'));

(async()=>{
  const before=leftovers().length;

  { // normal IDENT: results, exact arguments, no shell
    const {f,e}=make(()=>({out:IDENT()}));
    assert.strictEqual(e.simulated,false);
    const d=e.describe(); assert.strictEqual(d.ecuPath,ecuPath); assert.strictEqual(d.ecuPathFound,true); assert.strictEqual(d.fileCount,4); assert.strictEqual(d.port,'COM4'); assert.strictEqual(d.interface,'STD:OBD'); assert.strictEqual(d.exeFound,true);
    assert.deepStrictEqual((await e.files()).sort(),['MSD80.prg','d_cas.grp','d_egs.grp','d_motor.grp']);
    const sets=await e.run('D_MOTOR','IDENT');
    assert.strictEqual(CAR.variant(sets),'MSD80'); assert.strictEqual(CAR.jobStatus(sets),'OKAY'); assert.strictEqual(CAR.field(sets[1],'ID_LIEF_TEXT'),'Siemens VDO');
    assert.strictEqual(f.calls.length,1);
    const c=f.calls[0], out=c.args[6];
    assert.strictEqual(c.cmd,exe);
    assert.ok(Array.isArray(c.args));
    assert.deepStrictEqual(c.args,['--ifh=STD:OBD','-p','COM4','-s',path.join(ecuPath,'d_motor.grp'),'-o',out,'-j','IDENT']);
    assert.strictEqual(c.opts.shell,false); assert.strictEqual(c.opts.windowsHide,true);
    assert.ok(path.basename(path.dirname(out)).startsWith('kaizen-ediabas-')); assert.ok(!fs.existsSync(path.dirname(out)),'temp folder is removed');
    await e.close();
  }
  { // FS_LESEN: several sets, read by the page's own fault reader; Windows-1252 text survives
    const {e}=make(()=>({out:FAULTS}));
    const sets=await e.run('d_motor','fs_lesen'), faults=CAR.parseFaults(sets);
    assert.strictEqual(sets.length,4); assert.strictEqual(faults.length,2);
    assert.deepStrictEqual(faults[0],{nr:0x29CD,code:'29CD',text:'29CD Verbrennungsaussetzer, Zylinder 1',present:'Fehler momentan vorhanden',warn:'Warnlampe an',kinds:['Signal oder Wert oberhalb Schwelle'],count:4,pcode:'P0301',extra:[{name:'Kilometerstand',value:180432,unit:'km'}]});
    assert.strictEqual(faults[1].code,'2A82'); assert.strictEqual(faults[1].text,'2A82 VANOS Einlass, Regelfehler (Prüfung)'); assert.strictEqual(faults[1].pcode,'P0012'); assert.strictEqual(faults[1].count,1);
    assert.strictEqual(CAR.jobStatus(sets),'OKAY');
  }
  { // the job name reaches the tool unchanged, and nothing else can: no arguments, no internal jobs, no paths
    const {f,e}=make(()=>({out:IDENT()}));
    await e.run('D_MOTOR','ident'); assert.strictEqual(jobOf(f.calls[0].args),'IDENT');
    for(const bad of ['_JOBS','IDENT#1','IDENT;X','FS_LESEN#0x1#A','ID ENT','',null,undefined,5,'A'.repeat(70)]) await fails(e.run('D_MOTOR',bad),'bad');
    for(const bad of ['../d_motor','d_motor.grp','C:\\x','a b','',null,{}]) await fails(e.run(bad,'IDENT'),'bad');
    await fails(e.run('D_MOTOR','IDENT',['1']),'bad');
    await fails(e.jobs('..\\x'),'bad');
    assert.strictEqual(f.calls.length,1,'refused requests never start the tool');
  }
  { // no answer: through a group file (module never identifies) and from a job
    let {f,e}=make(()=>({out:NO_ANSWER_GROUP,code:1}));
    let x=await fails(e.run('D_EGS','IDENT'),'timeout',/No answer from this module.*IFH-0009/); assert.strictEqual(x.errorId,'IFH-0009'); assert.strictEqual(x.exitCode,1); assert.ok(!/RaiseError/.test(x.message),'stack trace stays out of the message');
    ({f,e}=make(()=>({out:NO_ANSWER_JOB,code:1}))); await fails(e.run('D_MOTOR','FS_LESEN'),'timeout');
    ({f,e}=make(()=>({out:CRLF([...head('IDENT'),'ResolveSgbdFile failed: ResolveSgbdFile: No variant found','Parameter name: variantName']),code:1}))); await fails(e.run('D_EGS','IDENT'),'timeout',/did not identify/);
  }
  { // unknown job, missing module file, port trouble, anything else
    let {f,e}=make(()=>({out:NO_JOB,code:1}));
    await fails(e.run('D_MOTOR','STATUS_NIX'),'nojob',/no job named STATUS_NIX/);
    await fails(e.run('D_NIX','IDENT'),'nofile',/No module file named D_NIX/); assert.strictEqual(f.calls.length,1,'a file that is not in the folder never starts the tool');
    ({f,e}=make(()=>({out:NO_FILE,code:1}))); await fails(e.run('D_CAS','IDENT'),'nofile');
    ({f,e}=make(()=>({out:PORT_FAIL,code:1}))); await fails(e.run('D_CAS','IDENT'),'port',/IFH-0018/);
    ({f,e}=make(()=>({out:'Interface not valid\r\n',code:1}))); await fails(e.run('D_CAS','IDENT'),'engine',/Interface not valid/);
    ({f,e}=make(()=>({out:null,code:1,console:'EdiabasTest: Missing required value for option \'-j\'.\r\n'}))); await fails(e.run('D_CAS','IDENT'),'engine',/Missing required value/);
    ({f,e}=make(()=>({out:CRLF(head('IDENT')),code:0}))); await fails(e.run('D_CAS','IDENT'),'engine');   // "worked" but printed no results
    ({f,e}=make(()=>({out:IDENT(),code:0}),{options:{}})); await fails(e.run('D_CAS','IDENT'),'port',/No cable port/); assert.strictEqual(f.calls.length,0);
  }
  { // missing exe: plain words, and the tool is never started
    let {f,e}=make(()=>({out:IDENT()}),{ediabasLib:{exe:path.join(tmp,'nope','EdiabasTest.exe')}});
    assert.strictEqual(e.describe().exeFound,false);
    await fails(e.run('D_MOTOR','IDENT'),'setup',/EdiabasTest\.exe was not found at .*nope.*config\.json/); await fails(e.jobs('D_MOTOR'),'setup'); assert.strictEqual(f.calls.length,0);
    ({f,e}=make(()=>({out:IDENT()}),{ediabasLib:{}})); await fails(e.run('D_MOTOR','IDENT'),'setup',/was not found\. Set/);
    ({f,e}=make(()=>({error:Object.assign(new Error('spawn ENOENT'),{code:'ENOENT'})}))); await fails(e.run('D_MOTOR','IDENT'),'setup',/could not be started \(ENOENT\)/);   // there but will not start
    const real=ediabasLibEngine({ecuPath,options:{port:'COM4'},ediabasLib:{exe:path.join(tmp,'nope.exe')}}); await fails(real.run('D_MOTOR','IDENT'),'setup');           // with the real spawn too
  }
  { // variant caching: the group file is identified once, later jobs go straight to the variant's file
    const {f,e}=make(a=>({out:jobOf(a)==='FS_LESEN'?FAULTS:jobOf(a)==='_JOBS#ALL'?JOBS:IDENT()}));
    await e.run('D_MOTOR','IDENT'); await e.run('d_motor','FS_LESEN'); const jobs=await e.jobs('D_MOTOR');
    assert.deepStrictEqual(f.calls.map(c=>fileOf(c.args)),['d_motor.grp','MSD80.prg','MSD80.prg']);
    assert.deepStrictEqual(jobs,[{name:'INFO',comment:'',args:[]},{name:'IDENT',comment:'',args:[]},{name:'FS_LESEN',comment:'',args:[]},{name:'STATUS_MOTORDREHZAHL',comment:'',args:[]}]);
    assert.deepStrictEqual(f.calls[2].args.slice(-2),['-j','_JOBS#ALL']);
    for(const j of jobs) assert.ok(['read','blocked'].includes(CAR.jobClass(j.name)));
    await e.close(); await e.run('D_MOTOR','IDENT'); assert.strictEqual(fileOf(f.calls[3].args),'d_motor.grp','close() forgets the variant');
  }
  { // a failure on the cached variant drops it; a variant with no file of its own, or an odd name, is never cached; cache can be turned off or expire
    let n=0, {f,e}=make(()=>(++n===2?{out:NO_ANSWER_JOB,code:1}:{out:IDENT()}));
    await e.run('D_MOTOR','IDENT'); await fails(e.run('D_MOTOR','FS_LESEN'),'timeout'); await e.run('D_MOTOR','IDENT');
    assert.deepStrictEqual(f.calls.map(c=>fileOf(c.args)),['d_motor.grp','MSD80.prg','d_motor.grp']);
    ({f,e}=make(()=>({out:IDENT('d_cas').replace(/MSD80/g,'CAS3')}))); await e.run('D_CAS','IDENT'); await e.run('D_CAS','IDENT');
    assert.deepStrictEqual(f.calls.map(c=>fileOf(c.args)),['d_cas.grp','d_cas.grp'],'CAS3.prg is not in the folder');
    ({f,e}=make(()=>({out:IDENT().replace(/MSD80/g,'..\\MSD80')}))); await e.run('D_MOTOR','IDENT'); await e.run('D_MOTOR','IDENT'); assert.strictEqual(fileOf(f.calls[1].args),'d_motor.grp');
    ({f,e}=make(()=>({out:IDENT()}),{ediabasLib:{exe,variantCacheMs:0}})); await e.run('D_MOTOR','IDENT'); await e.run('D_MOTOR','IDENT'); assert.strictEqual(fileOf(f.calls[1].args),'d_motor.grp');
    ({f,e}=make(()=>({out:IDENT()}),{ediabasLib:{exe,variantCacheMs:30}})); await e.run('D_MOTOR','IDENT'); await new Promise(r=>setTimeout(r,60)); await e.run('D_MOTOR','IDENT'); assert.strictEqual(fileOf(f.calls[1].args),'d_motor.grp','expired');
    ({f,e}=make(()=>({out:IDENT()}))); await e.run('MSD80','IDENT'); await e.run('MSD80','IDENT'); assert.deepStrictEqual(f.calls.map(c=>fileOf(c.args)),['MSD80.prg','MSD80.prg']);   // asked for the variant directly
  }
  { // a hung tool is stopped after timeoutMs, and the engine works again afterwards
    let n=0; const {f,e}=make(()=>(++n===1?'hang':{out:IDENT()}),{ediabasLib:{exe,timeoutMs:120}});
    const t0=Date.now(), x=await fails(e.run('D_MOTOR','IDENT'),'timeout',/did not finish within 0\.1 s and was stopped/), ms=Date.now()-t0;
    assert.strictEqual(x.killed,true); assert.strictEqual(f.calls[0].child.killed,true); assert.ok(ms>=100&&ms<1500,`took ${ms} ms`);
    assert.strictEqual(CAR.variant(await e.run('D_MOTOR','IDENT')),'MSD80');
    const own=make(()=>'hang',{timeoutMs:60000,ediabasLib:{exe,timeoutMs:80}}); await fails(own.e.run('D_MOTOR','IDENT'),'timeout');   // its own, separate limit
  }
  { // close() stops a running tool; runs are one at a time
    const {f,e}=make(()=>'hang',{timeoutMs:5000}); const p=e.run('D_MOTOR','IDENT').catch(x=>x); await new Promise(r=>setTimeout(r,20));
    await e.close(); assert.strictEqual(f.calls[0].child.killed,true); await p;
    let live=0, most=0; const g=make(()=>{ live++; most=Math.max(most,live); setImmediate(()=>live--); return {out:IDENT()}; });
    await Promise.all([g.e.run('D_MOTOR','IDENT'),g.e.run('D_EGS','IDENT'),g.e.run('D_CAS','IDENT')]); assert.strictEqual(most,1); assert.strictEqual(g.f.calls.length,3);
  }

  assert.strictEqual(leftovers().length,before,'no temp folders left behind');
  fs.rmSync(tmp,{recursive:true,force:true});
  console.log('EDIABASLIB ALL PASS');
})().catch(e=>{ console.error(e); process.exit(1); });
