// Bridge tests: node bridge/test.js  (must end with BRIDGE ALL PASS). Simulated car only.
const A=require('assert'), http=require('http'), net=require('net'), fs=require('fs'), os=require('os'), path=require('path');
const CAR=require('../src/car.js'), {makeBridge,readConfig,explainError}=require('./bridge.js'), {simEngine,plain}=require('./engine.js');

const freePort=()=>new Promise((ok,no)=>{ const s=net.createServer(); s.once('error',no); s.listen(0,'127.0.0.1',()=>{ const p=s.address().port; s.close(()=>p>=1024?ok(p):no(new Error('no port'))); }); });
// The simulated car, with every call to it counted and overlap between jobs noticed.
function watched(){ const e=simEngine(), w={calls:[],jobsCalls:0,inside:0,most:0};
  const one=fn=>async(...a)=>{ w.inside++; w.most=Math.max(w.most,w.inside); try{ return await fn(...a); } finally{ w.inside--; } };
  const run=one(e.run), jobs=one(e.jobs);
  return {engine:{...e,run:(ecu,job,params)=>{ w.calls.push({ecu,job,params}); return run(ecu,job,params); },jobs:ecu=>{ w.jobsCalls++; return jobs(ecu); }},w}; }
// Raw request, so headers a browser would never let a page set (Host) can be set here.
const raw=(port,o={})=>new Promise((ok,no)=>{ const r=http.request({host:'127.0.0.1',port,path:o.path||'/api/state',method:o.method||'GET',headers:o.headers||{}},res=>{ const c=[]; res.on('data',d=>c.push(d)); res.on('end',()=>{ const text=Buffer.concat(c).toString('utf8'); let json=null; try{ json=JSON.parse(text); }catch(e){} ok({status:res.statusCode,headers:res.headers,text,json}); }); }); r.on('error',no); r.end(o.body); });

(async()=>{
  const port=await freePort(), {engine,w}=watched(), cfg={port,configFound:false};
  const b=makeBridge(cfg,engine,{logDir:null}), base=await b.start(); A.equal(base,`http://127.0.0.1:${port}/`);
  const T={'X-Kaizen-Token':b.token};
  const get=async(p,headers=T)=>{ const r=await fetch(base+p.slice(1),{headers}); return {status:r.status,json:await r.json(),headers:r.headers}; };
  const post=async(body,headers=T,p='/api/job')=>{ const r=await fetch(base+p.slice(1),{method:'POST',headers:{'Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)}); return {status:r.status,json:await r.json()}; };
  const forbidden=r=>{ A.equal(r.status,403); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'forbidden'); };
  try{
    // ---- the page, with this bridge's token put in
    A(/^[0-9a-f]{48}$/.test(b.token)); A.notEqual(makeBridge(cfg,engine,{logDir:null}).token,b.token,'a new token each start');
    for(const p of ['/','/index.html']){ const r=await fetch(base+p.slice(1)), html=await r.text(); A.equal(r.status,200); A(/text\/html/.test(r.headers.get('content-type'))); A.equal(r.headers.get('cache-control'),'no-store'); A.equal(r.headers.get('x-frame-options'),'DENY');
      const m=/<script>window\.KAIZEN_BRIDGE=(\{.*?\});<\/script>/.exec(html); A(m,'token is in the page'); A.deepEqual(JSON.parse(m[1]),{token:b.token,version:'0.2.0',simulated:true}); A.equal(html.split('window.KAIZEN_BRIDGE=').length,2,'put in once');
      A(html.indexOf('window.KAIZEN_BRIDGE=')<html.indexOf('const BR=window.KAIZEN_BRIDGE'),'before the page code reads it'); A(html.includes('id="tCar"')); }
    A(!fs.readFileSync(path.join(__dirname,'..','e46-kaizen.html'),'utf8').includes(b.token)); A(!fs.readFileSync(path.join(__dirname,'..','e46-kaizen.html'),'utf8').includes('window.KAIZEN_BRIDGE='),'the file on disk has no token');
    for(const p of ['/nope','/bridge/bridge.js','/src/car.js','/bridge/config.json','/../README.md','/e46-kaizen.html']){ const r=await raw(port,{path:p}); A.equal(r.status,404,p); A(!r.text.includes(b.token)); }
    A.equal((await raw(port,{path:'/',method:'POST'})).status,404);

    // ---- who may call /api
    for(const p of ['/api/state','/api/files','/api/jobs?ecu=D_MOTOR','/api/nope']) forbidden(await get(p,{}));
    forbidden(await post({ecu:'D_MOTOR',job:'IDENT'},{}));
    forbidden(await get('/api/state',{'X-Kaizen-Token':'0'.repeat(48)})); forbidden(await get('/api/state',{'X-Kaizen-Token':b.token+'0'})); forbidden(await get('/api/state',{'X-Kaizen-Token':b.token.slice(0,-1)})); forbidden(await get('/api/state',{'X-Kaizen-Token':b.token.toUpperCase()})); forbidden(await get('/api/state?token='+b.token,{}));
    for(const host of ['evil.example','evil.example:'+port,'127.0.0.1','127.0.0.1:'+(port+1),'localhost','127.0.0.1.evil.example:'+port,'[::1]:'+port,'0.0.0.0:'+port]) forbidden(await raw(port,{headers:{...T,Host:host}}));
    for(const host of ['127.0.0.1:'+port,'localhost:'+port]) A.equal((await raw(port,{headers:{...T,Host:host}})).status,200,host);
    for(const origin of ['http://evil.example','https://127.0.0.1:'+port,'http://127.0.0.1:'+(port+1),'http://127.0.0.1','null','file://','http://localhost:'+port+'.evil.example']){ forbidden(await raw(port,{headers:{...T,Origin:origin}})); forbidden(await raw(port,{method:'POST',path:'/api/job',headers:{...T,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ecu:'D_MOTOR',job:'IDENT'})})); }
    for(const origin of ['http://127.0.0.1:'+port,'http://localhost:'+port]) A.equal((await raw(port,{headers:{...T,Origin:origin}})).status,200,origin);
    A.equal(w.calls.length,0,'nothing reached the car while being refused');
    { const r=await raw(port,{headers:T}); A.equal(r.headers['access-control-allow-origin'],undefined,'no cross-origin permission is given'); A.equal(r.headers['cache-control'],'no-store'); }

    // ---- state, files, job list
    { const r=await get('/api/state'); A.equal(r.status,200); const s=r.json; A.equal(s.ok,true); A.equal(s.version,'0.2.0'); A.equal(s.engine,'Simulated car'); A.equal(s.simulated,true); A.equal(s.readOnly,true); A.equal(s.busy,false); A.equal(s.configFound,false); A.equal(s.ecuPathFound,true); A.equal(s.fileCount,10); A(!JSON.stringify(s).includes(b.token)); }
    { const r=await get('/api/files'); A.equal(r.status,200); A.equal(r.json.ok,true); A.equal(r.json.files.length,10); A(r.json.files.includes('D_MOTOR.GRP')&&r.json.files.includes('D_EGS.GRP')); A(r.json.files.every(f=>/^[A-Z0-9_]+\.GRP$/.test(f)));
      const plan=CAR.planModules('e90',r.json.files); A.equal(plan.filter(m=>m.ecu).length,10,'the simulated car covers the E90 list'); }
    { const r=await get('/api/jobs?ecu=D_MOTOR'); A.equal(r.status,200); A.equal(r.json.ecu,'D_MOTOR'); const k=Object.fromEntries(r.json.jobs.map(j=>[j.name,j.kind]));
      A.equal(k.IDENT,'read'); A.equal(k.FS_LESEN,'read'); A.equal(k.STATUS_MOTORDREHZAHL,'read'); A.equal(k.FS_LOESCHEN,'blocked'); A.equal(k.STEUERN_SIMULATED_OUTPUT,'blocked'); for(const j of r.json.jobs){ A.equal(j.kind,CAR.jobClass(j.name)); if(/^STEUERN_|LOESCHEN/.test(j.name)) A.equal(j.kind,'blocked',j.name); }
      A.deepEqual(CAR.orderJobs((await get('/api/jobs?ecu=D_CAS')).json.jobs),['C_FA_LESEN']); }
    for(const e of ['../x','a/b','..','D_MOTOR.GRP','a\\b','','X'.repeat(33),'D MOTOR']){ const r=await get('/api/jobs?ecu='+encodeURIComponent(e)); A.equal(r.status,400,e); A.equal(r.json.error.kind,'bad'); }
    { const r=await get('/api/jobs'); A.equal(r.status,400); const n=await get('/api/jobs?ecu=D_NOPE'); A.equal(n.json.ok,false); A.equal(n.json.error.kind,'nofile'); const s=await get('/api/jobs?ecu=D_EGS'); A.equal(s.json.ok,false); A.equal(s.json.error.kind,'timeout'); }
    { const r=await get('/api/nope'); A.equal(r.status,404); A.equal(r.json.ok,false); const p=await post({},T,'/api/state'); A.equal(p.status,404); const g=await get('/api/job'); A.equal(g.status,404,'jobs are POST only'); const q=await get('/api/job?ecu=D_MOTOR&job=FS_LESEN'); A.equal(q.status,404); }

    // ---- reading
    A.equal(w.calls.length,0);
    { const r=await post({ecu:'D_MOTOR',job:'IDENT'}); A.equal(r.status,200); A.equal(r.json.ok,true); A.equal(r.json.ecu,'D_MOTOR'); A.equal(r.json.job,'IDENT'); A(r.json.ms>=0); A.equal(CAR.variant(r.json.sets),'SIMDME'); A.equal(CAR.jobStatus(r.json.sets),'OKAY'); A.deepEqual(w.calls.pop(),{ecu:'D_MOTOR',job:'IDENT',params:[]}); }
    { const r=await post({ecu:'D_MOTOR',job:'FS_LESEN',params:[]}); A.equal(r.json.ok,true); A.equal(CAR.jobStatus(r.json.sets),'OKAY'); const f=CAR.parseFaults(r.json.sets); A.equal(f.length,2);
      A.equal(f[0].code,'29CD'); A.equal(f[0].pcode,'P0301'); A.equal(f[0].count,4); A.equal(f[0].present,'Fault present now'); A(/^SIMULATED: /.test(f[0].text)); A.deepEqual(f[0].extra,[{name:'Mileage',value:180432,unit:'km'}]); A.deepEqual(f[0].kinds,[]);
      A.equal(f[1].code,'2A82'); A.equal(f[1].pcode,'P0012'); A.equal(f[1].present,'Fault not present now'); w.calls.pop(); }
    { const r=await post({ecu:'D_RDC',job:'fs_lesen'}); A.equal(r.json.job,'FS_LESEN'); const f=CAR.parseFaults(r.json.sets); A.equal(f.length,4); A(f.every(x=>x.pcode===null&&/^SIMULATED/.test(x.text))); A.equal(w.calls.pop().job,'FS_LESEN','the car gets the checked, upper-case name'); }
    { const r=await post({ecu:'D_KLIMA',job:'FS_LESEN'}); A.deepEqual(CAR.parseFaults(r.json.sets),[]); A.equal(CAR.jobStatus(r.json.sets),'OKAY'); w.calls.pop(); }
    { const r=await post({ecu:'D_MOTOR',job:'STATUS_UBATT'}); const v=CAR.liveValues(r.json.sets); A.equal(v.length,1); A.equal(v[0].name,'STAT_UBATT_WERT'); A.equal(v[0].unit,'V'); A(v[0].value>=12.4&&v[0].value<=12.5); w.calls.pop(); }
    { const r=await post({ecu:'D_CAS',job:'C_FA_LESEN'}); const o=CAR.orderOptions(r.json.sets); A(CAR.hasOption(o,'2VB')); A.equal(o.options.length,5); w.calls.pop(); }
    { const r=await post({ecu:'D_MOTOR',job:'STATUS_UBATT',params:[]}); A.equal(r.json.ok,true); A.deepEqual(w.calls.pop().params,[]); }
    { const r=await post({ecu:'D_MOTOR',job:' ident '}); A.equal(r.json.ok,true); A.equal(r.json.job,'IDENT'); A.equal(w.calls.pop().job,'IDENT','no stray spaces reach the car'); }
    // modules that do not answer, are not there, or lack the job: a plain answer, never a crash
    for(const e of ['D_EGS','D_KBM','D_SIM']){ const r=await post({ecu:e,job:'IDENT'}); A.equal(r.status,200); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'timeout'); A(/No answer from this module/.test(r.json.error.message)); A(/SIMULATED/.test(r.json.error.detail)); A.equal(r.json.sets,undefined); }
    { const r=await post({ecu:'D_NOPE',job:'IDENT'}); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'nofile'); const j=await post({ecu:'D_MOTOR',job:'STATUS_NOT_THERE'}); A.equal(j.json.ok,false); A.equal(j.json.error.kind,'nojob'); }
    w.calls.length=0;

    // ---- the read-only rule: refused here, and the car is never asked
    for(const job of ['FS_LOESCHEN','fs_loeschen','IS_LOESCHEN','STEUERN_SIMULATED_OUTPUT','STEUERN_X','C_FA_SCHREIBEN','C_S_AUFTRAG','SG_PROGRAMMIEREN','SG_CODIEREN','STEUERGERAETE_RESET','STATUS_LOESCHEN','STATUS_STEUERN_X','FS_LESEN;FS_LOESCHEN','FS_LESEN FS_LOESCHEN','FS_LESEN\nFS_LOESCHEN','../FS_LESEN','FS-LESEN','HELLO','',null,undefined,5,{},['FS_LOESCHEN'],['IDENT','FS_LOESCHEN']]){
      for(const ecu of ['D_MOTOR','D_EGS','D_NOPE']){ const r=await post({ecu,job}); A.equal(r.status,403,JSON.stringify(job)); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'blocked'); A.equal(r.json.sets,undefined); } }
    A.equal(w.calls.length,0,'a blocked job never reaches the car');
    // a read name with the write hidden in the arguments still only runs the read
    { const n=w.calls.length, r=await post({ecu:'D_MOTOR',job:'FS_LESEN',params:['FS_LOESCHEN']}); A.equal(r.status,400); A.equal(w.calls.length,n,'a job with arguments never reaches the engine'); }
    // every job the car lists: the blocked ones are refused, the read ones run
    { const jobs=(await get('/api/jobs?ecu=D_MOTOR')).json.jobs; let ran=0; for(const j of jobs){ const r=await post({ecu:'D_MOTOR',job:j.name}); if(j.kind==='read'){ A.equal(r.status,200); A.equal(r.json.ok,true,j.name); ran++; } else A.equal(r.status,403,j.name); } A.equal(w.calls.length,ran); A(w.calls.every(c=>CAR.jobClass(c.job)==='read'&&/^[A-Z0-9_]+$/.test(c.job))); w.calls.length=0; }

    // ---- bad requests
    for(const ecu of ['../x','a/b','..\\x','D_MOTOR.PRG','C:\\EDIABAS\\Ecu\\D_MOTOR','','X'.repeat(33),null,undefined,5,{},['D_MOTOR','x'],'D_MOTOR\n']){ const r=await post({ecu,job:'IDENT'}); A.equal(r.status,400,JSON.stringify(ecu)); A.equal(r.json.error.kind,'bad'); }
    for(const params of [['1'],['a','b'],Array(9).fill('a'),['x'.repeat(65)],[1],[null],[{}],[['a']],'x',5,{},null]){ const r=await post({ecu:'D_MOTOR',job:'IDENT',params}); A.equal(r.status,400,JSON.stringify(params).slice(0,40)); A.equal(r.json.error.kind,'bad'); }
    for(const body of ['{not json','[1,2','"','{"ecu":"D_MOTOR","job":"IDENT"']){ const r=await post(body); A.equal(r.status,400,body); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'bad'); }
    for(const body of ['null','5','"IDENT"','[]','true']){ const r=await post(body); A.equal(r.status,400,body); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'bad'); }
    A.equal(w.calls.length,0,'a bad request never reaches the car');
    // too big: refused (the connection may be cut instead of answered), and the car is not asked
    for(const size of [70000,400000]){ const big=JSON.stringify({ecu:'D_MOTOR',job:'IDENT',pad:'x'.repeat(size)}); let r=null; try{ r=await raw(port,{method:'POST',path:'/api/job',headers:{...T,'Content-Type':'application/json'},body:big}); }catch(e){ A(/ECONNRESET|EPIPE|socket hang up/i.test(e.code+' '+e.message),e.message); }
      if(r){ A.equal(r.status,400); A.equal(r.json.ok,false); A.equal(r.json.error.kind,'bad'); } }
    await new Promise(r=>setTimeout(r,150)); A.equal(w.calls.length,0,'an oversized request never reaches the car');
    { const r=await post({ecu:'D_MOTOR',job:'IDENT',pad:'x'.repeat(60000)}); A.equal(r.json.ok,true,'just under the limit still works, and the bridge is still up'); w.calls.length=0; }

    // ---- one job on the wire at a time
    { w.most=0; const t0=Date.now(), mix=[['D_MOTOR','IDENT'],['D_MOTOR','FS_LESEN'],['D_EGS','IDENT'],['D_CAS','C_FA_LESEN'],['D_RDC','FS_LESEN'],['D_NOPE','IDENT'],['D_MOTOR','STATUS_UBATT'],['D_KOMBI','FS_LESEN']];
      const busy=[]; const all=await Promise.all([...mix.map(([ecu,job])=>post({ecu,job})),get('/api/jobs?ecu=D_DSC'),(async()=>{ await new Promise(r=>setTimeout(r,100)); busy.push((await get('/api/state')).json.busy); })()]);
      A.equal(w.most,1,'jobs overlapped'); A.equal(w.inside,0); A.equal(w.calls.length,mix.length); A(Date.now()-t0>=mix.length*55,'they ran one after another');
      A.deepEqual(all.slice(0,8).map(r=>r.json.ok),[true,true,false,true,true,false,true,true],'a failed job does not block the ones behind it'); A.deepEqual(all.slice(0,8).map(r=>r.json.ecu),mix.map(x=>x[0]),'each caller gets its own answer'); A.equal(all[8].json.ok,true);
      A.deepEqual(busy,[true]); A.equal((await get('/api/state')).json.busy,false); w.calls.length=0; }
    // an engine that throws something odd is reported, and the next job still runs
    { const run=engine.run; engine.run=async()=>{ throw new Error('IFH_0009: no response from control unit'); }; const r=await post({ecu:'D_MOTOR',job:'IDENT'}); A.equal(r.status,200); A.equal(r.json.error.kind,'timeout'); A.equal(r.json.error.detail,'IFH_0009: no response from control unit');
      engine.run=()=>{ throw 'plain text'; }; const s=await post({ecu:'D_MOTOR',job:'IDENT'}); A.equal(s.json.ok,false); A.equal(s.json.error.kind,'engine'); A.equal(s.json.error.detail,'plain text');
      engine.run=run; A.equal((await post({ecu:'D_MOTOR',job:'IDENT'})).json.ok,true); A.equal((await get('/api/state')).json.busy,false); w.calls.length=0; }
  } finally { await b.stop(); }
  await A.rejects(fetch(base),'the bridge is down after stop');

  // ---- the log: one line per job, refusals included, no token
  { const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kaizen-bridge-test-')), p2=await freePort(), x=watched(), b2=makeBridge({port:p2,configFound:false},x.engine,{logDir:path.join(dir,'logs'),token:'t'.repeat(48)});
    try{ A.equal(b2.token,'t'.repeat(48)); const u=await b2.start(), H={'Content-Type':'application/json','X-Kaizen-Token':b2.token}, job=o=>fetch(u+'api/job',{method:'POST',headers:H,body:JSON.stringify(o)}).then(r=>r.json());
      await fetch(u+'api/state',{headers:H}); A(!fs.existsSync(path.join(dir,'logs')),'nothing is logged until a job is asked for');
      await job({ecu:'D_MOTOR',job:'FS_LESEN'}); await job({ecu:'D_MOTOR',job:'FS_LOESCHEN'}); await job({ecu:'D_EGS',job:'IDENT'}); await job({ecu:'D_MOTOR',job:'STATUS_UBATT'});
      const files=fs.readdirSync(path.join(dir,'logs')); A.equal(files.length,1); A(/^bridge-\d{4}-\d\d-\d\d\.jsonl$/.test(files[0]));
      const text=fs.readFileSync(path.join(dir,'logs',files[0]),'utf8'), lines=text.trim().split('\n').map(l=>JSON.parse(l)); A(text.endsWith('\n')); A.equal(lines.length,4); A(!text.includes(b2.token)); for(const l of lines) A(!isNaN(Date.parse(l.t)));
      A.equal(lines[0].ecu,'D_MOTOR'); A.equal(lines[0].job,'FS_LESEN'); A.equal(lines[0].status,'OKAY'); A.equal(lines[0].sets,4); A(lines[0].ms>=0);
      A.equal(lines[1].job,'FS_LOESCHEN'); A.equal(lines[1].refused,true); A.equal(lines[1].status,undefined);
      A.equal(lines[2].ecu,'D_EGS'); A.equal(lines[2].error.kind,'timeout'); A.deepEqual(lines[3].params,[]);
      A.deepEqual(x.w.calls.map(c=>c.job),['FS_LESEN','IDENT','STATUS_UBATT']);
    } finally { await b2.stop(); fs.rmSync(dir,{recursive:true,force:true}); } }

  // ---- settings
  { const none=path.join(os.tmpdir(),'kaizen-no-such-config-'+process.pid+'.json'), rc=(...a)=>readConfig(['--config',none,...a]);
    const d=rc(); A.equal(d.sim,false); A.equal(d.port,6810); A.equal(d.ecuPath,'C:\\EDIABAS\\Ecu'); A.equal(d.interface,'kdcan'); A.deepEqual(d.options,{}); A.equal(d.timeoutMs,10000); A.equal(d.configFound,false);
    A.equal(rc('--sim').sim,true); A.equal(rc('--sim','--port','6811').port,6811); A.equal(rc('--port','1024').port,1024); A.equal(rc('--port','65535').port,65535);
    A.equal(rc('--ecu-path','D:\\BMW\\Ecu').ecuPath,'D:\\BMW\\Ecu'); A.deepEqual(rc('--serial-port','COM7').options,{port:'COM7'});
    { const c=rc('--serial-port','COM3','--sim','--ecu-path','/x/y','--port','7000'); A.equal(c.sim,true); A.equal(c.port,7000); A.equal(c.ecuPath,'/x/y'); A.equal(c.options.port,'COM3'); }
    for(const p of ['80','0','1023','65536','-1','abc','6810.5','1e9','6810x']) A.throws(()=>rc('--port',p),/Port must be a number from 1024 to 65535/,JSON.stringify(p));
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kaizen-bridge-cfg-')), f=path.join(dir,'config.json');
    try{ fs.writeFileSync(f,JSON.stringify({ecuPath:'E:\\Ecu',interface:'kdcan',options:{port:'COM4',baud:115200},port:6900,timeoutMs:4000}));
      const c=readConfig(['--config',f]); A.equal(c.configFound,true); A.equal(c.port,6900); A.equal(c.ecuPath,'E:\\Ecu'); A.deepEqual(c.options,{port:'COM4',baud:115200}); A.equal(c.timeoutMs,4000); A.equal(c.sim,false);
      const o=readConfig(['--config',f,'--port','6901','--ecu-path','F:\\Ecu','--serial-port','COM9']); A.equal(o.port,6901,'flags win over the file'); A.equal(o.ecuPath,'F:\\Ecu'); A.deepEqual(o.options,{port:'COM9',baud:115200});
      fs.writeFileSync(f,JSON.stringify({port:80})); A.throws(()=>readConfig(['--config',f]),/Port must be/); fs.writeFileSync(f,JSON.stringify({port:'6810; rm'})); A.throws(()=>readConfig(['--config',f]),/Port must be/);
      fs.writeFileSync(f,'{ecuPath:'); A.throws(()=>readConfig(['--config',f]),/not valid JSON/);
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
    A.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname,'config.example.json'),'utf8')).options,{port:'COM4',baudRate:115200,probeAdapter:false}); }

  // ---- failure reasons in plain English
  { const E=(m,kind)=>Object.assign(new Error(m),kind?{kind}:{}), x=explainError;
    for(const k of ['nofile','nojob','blocked','bad']) A.deepEqual(x(E('as given',k)),{kind:k,message:'as given'});
    A.equal(x(E('anything','timeout')).kind,'timeout'); A.equal(x(E('anything','timeout')).detail,'anything');
    for(const m of ['Timeout waiting for response','request timed out','IFH_0009: NO RESPONSE FROM CONTROLUNIT','No response from ECU']){ const r=x(E(m)); A.equal(r.kind,'timeout',m); A.equal(r.detail,m); A(/No answer from this module/.test(r.message)); }
    for(const m of ['ENOENT: no such file or directory, open COM4','Error: Opening COM4: Access denied','Opening COM7: File not found','EACCES: permission denied','EBUSY: resource busy','cannot open /dev/ttyUSB0']){ const r=x(E(m)); A.equal(r.kind,'port',m); A.equal(r.detail,m); A(/cable port could not be opened/.test(r.message)); }
    for(const m of ["Cannot find package '@emdzej/ediabasx-ediabas' imported from bridge/engine.js","Cannot find module 'x'",'ERR_MODULE_NOT_FOUND']){ const r=x(E(m)); A.equal(r.kind,'setup',m); A(/npm install/.test(r.message)); }
    A.deepEqual(x(E('ERROR_ECU_REJECTED')),{kind:'engine',message:'The engine reported an error.',detail:'ERROR_ECU_REJECTED'}); A.equal(x('just text').kind,'engine'); A.equal(x('just text').detail,'just text'); A.equal(x(null).kind,'engine'); A.equal(x(undefined).kind,'engine'); A.equal(x(E('odd','something else')).kind,'engine'); }

  // ---- results cross to the page as JSON
  A.deepEqual(plain([[{name:'A',type:'binary',value:new Uint8Array([1,171,255])},{name:'B',value:Buffer.from([0,16])},{name:'C',value:12n,unit:'V'},{name:'D',value:1.5},{name:'E',value:'x'}]]),[[{name:'A',type:'binary',value:'01ABFF',unit:''},{name:'B',type:undefined,value:'0010',unit:''},{name:'C',type:undefined,value:12,unit:'V'},{name:'D',type:undefined,value:1.5,unit:''},{name:'E',type:undefined,value:'x',unit:''}]]); A.deepEqual(plain(null),[]);
  // ---- BMW-FAST framing (D-CAN cars) against a fake cable
  { const F=require('./bmwfast.js'), sum=b=>b.reduce((x,y)=>(x+y)&0xFF,0), tel=b=>[...b,sum(b)];
    A.equal(F.telLength([0x82,0x12,0xF1,0x1A,0x80]),5); A.equal(F.telLength([0x80,0x12,0xF1,0x05,1,2,3,4,5]),9); A.equal(F.telLength([0x80,0x12,0xF1,0x00,0x01,0x00]),262); A.equal(F.checksum([0x82,0x12,0xF1,0x1A,0x80],5),0x1F);
    // A fake cable: optional echo of what was written, then scripted answers, handed out in small pieces.
    const cable=(answers,o={})=>{ let buf=[]; const t={written:[],cfg:null,dtr:null,purge:async()=>{ if(o.purge!==false) buf=[]; },configure:async c=>{t.cfg=c;},setDtr:async v=>{t.dtr=v;},setRts:async()=>{},write:async d=>{ t.written.push([...d]); if(o.echo!==false) buf.push(...d); const a=answers.shift(); if(a) for(const x of [].concat(a[0]&&Array.isArray(a[0])?a:[a])) buf.push(...x); },read:async(n,ms)=>{ if(!buf.length){ await new Promise(r=>setTimeout(r,Math.min(ms,15))); if(!buf.length) throw new Error('Serial read timed out'); } return Uint8Array.from(buf.splice(0,Math.min(n,o.chunk||3))); }}; return t; };
    const par={stdMs:120,endMs:20,nr78Ms:200,nr78Retries:3,echoMs:60}, req=[0x82,0x12,0xF1,0x1A,0x80,0x00], ans=tel([0x83,0xF1,0x12,0x5A,0x80,0x42]);
    { const c=cable([ans]); A.deepEqual([...await F.transact(c,req,par)],ans); A.deepEqual(c.written,[tel(req.slice(0,5))],'checksum is added, extra buffer bytes are not sent'); }
    { const c=cable([ans],{echo:false}); A.deepEqual([...await F.transact(c,req,par)],ans,'a cable that does not echo still works'); }
    // The first real run on the E90 (2026-12-27): the echo came in two pieces with a long gap, then the engine computer's answer.
    { const real=Buffer.from('9FF1125A80000007614362000E0000363720100702040000000000000000 00FFFFFF3E'.replace(/ /g,''),'hex'), sent=[0x82,0x12,0xF1,0x1A,0x80,0x1F];
      const plan=[[0,sent.slice(0,4)],[150,sent.slice(4)],[180,[...real.subarray(0,9)]],[260,[...real.subarray(9)]]]; let t0=0,buf=[];
      const c={write:async()=>{ t0=Date.now(); },purge:async()=>{ buf=[]; },read:async(n,ms)=>{ const end=Date.now()+ms; for(;;){ while(plan.length&&Date.now()-t0>=plan[0][0]) buf.push(...plan.shift()[1]); if(buf.length) return Uint8Array.from(buf.splice(0,n)); if(Date.now()>=end) throw new Error('timed out'); await new Promise(r=>setTimeout(r,3)); } }};
      A.equal(real.length,35); A.deepEqual([...await F.transact(c,sent.slice(0,5),{...par,stdMs:1000})],[...real],'echo in pieces, then the answer'); }
    // The port class: drain and flush never touch the driver (there they can hang), writes still go out.
    { const {steadyPort}=require('./port.js'), {SerialPortMock}=require('serialport'); SerialPortMock.binding.createPort('/dev/fake',{echo:true,record:true});
      const p=new (steadyPort(SerialPortMock))({path:'/dev/fake',baudRate:115200,autoOpen:false}); await new Promise((ok,no)=>p.open(e=>e?no(e):ok()));
      p.port.drain=()=>new Promise(()=>{}); p.port.flush=()=>new Promise(()=>{}); const got=[]; p.on('data',d=>got.push(...d));
      await new Promise((ok,no)=>p.write(Buffer.from([1,2,3]),e=>e?no(e):p.drain(ok))); await new Promise(ok=>p.flush(ok)); await new Promise(r=>setTimeout(r,30));
      A.deepEqual(got.slice(-3),[1,2,3]); A(p.ticker,'a ticker runs while the port is open'); await new Promise(ok=>p.close(ok)); A(!p.ticker,'and stops when it closes');
      const bad=new (steadyPort(SerialPortMock))({path:'/dev/none',baudRate:115200,autoOpen:false}); await A.rejects(new Promise((ok,no)=>bad.open(e=>e?no(e):ok()))); A(!bad.ticker,'no ticker after a failed open'); }
    { const {realEngine}=require('./engine.js'); for(const probeAdapter of [false,true]){ const i=await (await realEngine({ecuPath:'.',interface:'kdcan',options:{port:'COM4',baudRate:9600,probeAdapter}})).makeIface(); A(Object.prototype.hasOwnProperty.call(i.transport.portClass.prototype,'drain'),'the engine uses the steady port'); } }
    { const wait=tel([0x83,0xF1,0x12,0x7F,0x1A,0x78]); const c=cable([[wait,wait,ans]]); A.deepEqual([...await F.transact(c,req,par)],ans,'"answer coming" telegrams are skipped'); }
    { const long=tel([0x80,0xF1,0x12,0x05,0x5A,1,2,3,4]); const c=cable([long]); A.deepEqual([...await F.transact(c,req,par)],long); }
    { const big=[0x80,0xF1,0x12,0x00,0x01,0x00,...Array(256).fill(7)]; const c=cable([tel(big)],{chunk:64}); A.equal((await F.transact(c,req,par)).length,263); }
    await A.rejects(()=>F.transact(cable([]),req,par),e=>e.kind==='timeout'&&/timed out/.test(e.message));
    await A.rejects(()=>F.transact(cable([[...ans.slice(0,-1),0]]),req,par),/checksum/);
    await A.rejects(()=>F.transact(cable([ans.slice(0,5)]),req,par),e=>e.kind==='timeout');
    await A.rejects(()=>F.transact(cable([[0x12,0x34,0x56,0x78]],{echo:true}),req,par),/does not start like a telegram/);
    { const w=tel([0x83,0xF1,0x12,0x7F,0x1A,0x78]); A.deepEqual([...await F.transact(cable([[w,w,w,w,w,w]]),req,par)],w,'after retries+1 "wait" telegrams the last one goes back to the job, as EdiabasLib does'); await A.rejects(()=>F.transact(cable([[w]]),req,par),e=>e.kind==='timeout'&&/wait/.test(e.message)); }
    // a cable that does not echo, with an answer shorter than the request: nothing is lost
    { const short=tel([0x81,0xF1,0x12,0x5A]); A.deepEqual([...await F.transact(cable([short],{echo:false}),[0x84,0x12,0xF1,0x18,0x02,0xFF,0xFF],par)],short); }
    await A.rejects(()=>F.transact(cable([],{echo:false}),req,par),/did not repeat the request/);
    // wiring into an interface: only the two D-CAN concepts are taken over
    { const c=cable([ans,ans]), seen=[], iface={transport:c,setCommParameter:async p=>{seen.push(['par',p[0]]);},transmitData:async r=>{seen.push(['tx']);return Uint8Array.of(1);}}; A.equal(F.addBmwFast(iface),true);
      await iface.setCommParameter([0x0006,9600,0,0,0,500,0,20]); A.deepEqual([...await iface.transmitData(req)],[1]); A.deepEqual(seen,[['par',6],['tx']]); A.equal(c.cfg,null);
      await iface.setCommParameter([0x0110,...Array(29).fill(0)]); A.deepEqual(c.cfg,{baudRate:115200,dataBits:8,parity:'none',stopBits:1}); A.equal(c.dtr,true); A.deepEqual([...await iface.transmitData(req)],ans); A.equal(seen.length,2);
      await iface.setCommParameter([0x010F,115200,150,0,20,2,300]); A.deepEqual([...await iface.transmitData(req)],ans);
      await iface.setCommParameter([0x0006,9600,0,0,0,500,0,20]); await iface.transmitData(req); A.equal(seen.length,4,'back to the library for K-line cars'); A.equal(F.addBmwFast({}),false); } }
  console.log('BRIDGE ALL PASS');
})().catch(e=>{ console.error(e); process.exit(1); });
