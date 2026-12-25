#!/usr/bin/env node
// Kaizen bridge: lets the Kaizen page read BMW modules through a cable on this laptop.
//
//   node bridge/bridge.js            real car (needs bridge/config.json and `npm install` in bridge/)
//   node bridge/bridge.js --sim      simulated car, no cable or BMW files needed
//
// Safety:
//  - Read only. Each job name is checked against src/car.js jobClass(); anything that is
//    not a known read is refused here, whatever the page sends.
//  - Listens on 127.0.0.1 only. Every /api call needs the token that is put into the page
//    this bridge serves, and the Host and Origin must be this bridge. Other web pages and
//    other computers can't use it.
//  - Every job is written to bridge/logs/ with the time and outcome.
const http=require('http'), fs=require('fs'), path=require('path'), crypto=require('crypto'), {spawn}=require('child_process');
const CAR=require('../src/car.js'), {realEngine,simEngine}=require('./engine.js'), {ediabasLibEngine}=require('./ediabaslib.js');
const ROOT=path.join(__dirname,'..'), VERSION='0.2.0';

function readConfig(argv){
  const sim=argv.includes('--sim'), arg=k=>{ const i=argv.indexOf(k); return i>=0?argv[i+1]:undefined; };
  let file={}; const p=arg('--config')||path.join(__dirname,'config.json');
  if(fs.existsSync(p)){ try{ file=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')); }catch(e){ throw new Error(`${p} is not valid JSON: ${e.message}. In a Windows path write / or \\\\ , not a single \\ .`); } }
  const cfg={sim,engine:String(arg('--engine')||file.engine||'ediabasx').toLowerCase(),ediabasLib:file.ediabasLib||{},open:argv.includes('--open'),port:+(arg('--port')||file.port||6810),ecuPath:arg('--ecu-path')||file.ecuPath||'C:\\EDIABAS\\Ecu',interface:file.interface||'kdcan',options:{...(file.options||{})},timeoutMs:file.timeoutMs||10000,configFound:fs.existsSync(p)};
  if(arg('--serial-port')) cfg.options.port=arg('--serial-port');
  if(!['ediabasx','ediabaslib'].includes(cfg.engine)) throw new Error('"engine" must be "ediabasx" or "ediabaslib".');
  if(!Number.isInteger(cfg.port)||cfg.port<1024||cfg.port>65535) throw new Error('Port must be a number from 1024 to 65535.');
  return cfg;
}
// Plain-English reasons for the failures we can recognise. The engine's own words go along as detail.
function explainError(e){
  const m=String(e&&e.message||e), k=e&&e.kind;
  if(k==='nofile'||k==='nojob'||k==='blocked'||k==='bad'||k==='setup') return {kind:k,message:m};
  if(k==='timeout'||/timeout|timed out|IFH_0009|no response|DS2: (incomplete|short)/i.test(m)) return {kind:'timeout',message:'No answer from this module. Either the car does not have it, the ignition is off, or the cable is in the wrong mode.',detail:m};
  if(k==='port'||/ENOENT|cannot open|File not found|Access denied|EACCES|EBUSY|Opening COM|Error: Opening|Port is not open|port is closed|Serial port (not open|closed)/i.test(m)) return {kind:'port',message:'The cable port could not be opened. Check the cable is plugged into the same USB port and no other program (ByteLogger, INPA) is using it.',detail:m};
  if(/Cannot find (module|package)|ERR_MODULE_NOT_FOUND/i.test(m)) return {kind:'setup',message:'The engine is not installed yet. Run "npm install" in the bridge folder.',detail:m};
  return {kind:'engine',message:'The engine reported an error.',detail:m};
}

function makeBridge(cfg,engine,opts={}){
  const token=opts.token||crypto.randomBytes(24).toString('hex');
  const logDir=opts.logDir===undefined?path.join(__dirname,'logs'):opts.logDir;
  const log=o=>{ if(!logDir) return; try{ fs.mkdirSync(logDir,{recursive:true}); fs.appendFileSync(path.join(logDir,`bridge-${new Date().toISOString().slice(0,10)}.jsonl`),JSON.stringify({t:new Date().toISOString(),...o})+'\n'); }catch(e){} };
  let chain=Promise.resolve(), busy=0;
  const queue=fn=>{ busy++; const p=chain.then(fn,fn); chain=p.catch(()=>{}); return p.finally(()=>busy--); }; // one job on the wire at a time
  const page=()=>fs.readFileSync(path.join(ROOT,'e46-kaizen.html'),'utf8').replace('<script>',()=>`<script>window.KAIZEN_BRIDGE=${JSON.stringify({token,version:VERSION,simulated:engine.simulated})};</script><script>`);
  const send=(res,code,body)=>{ const s=JSON.stringify(body); res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}); res.end(s); };
  const fail=(res,code,kind,message)=>send(res,code,{ok:false,error:{kind,message}});
  const body=req=>new Promise((ok,no)=>{ let n=0; const parts=[]; req.on('data',c=>{ n+=c.length; if(n>65536){ no(Object.assign(new Error('Request too large.'),{kind:'bad'})); req.destroy(); } else parts.push(c); }); req.on('end',()=>{ try{ ok(parts.length?JSON.parse(Buffer.concat(parts).toString('utf8')):{}); }catch(e){ no(Object.assign(new Error('Request is not valid JSON.'),{kind:'bad'})); } }); req.on('error',no); });

  const hosts=[`127.0.0.1:${cfg.port}`,`localhost:${cfg.port}`];
  async function api(req,res,url){
    if(!hosts.includes(req.headers.host)) return fail(res,403,'forbidden','Wrong host.');
    if(req.headers.origin&&!hosts.map(h=>'http://'+h).includes(req.headers.origin)) return fail(res,403,'forbidden','Wrong origin.');
    const given=Buffer.from(String(req.headers['x-kaizen-token']||'')), want=Buffer.from(token);
    if(given.length!==want.length||!crypto.timingSafeEqual(given,want)) return fail(res,403,'forbidden','Open the page from the bridge, not from the file.');
    const route=req.method+' '+url.pathname;
    try{
      if(route==='GET /api/state') return send(res,200,{ok:true,version:VERSION,engine:engine.name,simulated:engine.simulated,readOnly:true,busy:busy>0,configFound:cfg.configFound,...engine.describe()});
      if(route==='GET /api/files') return send(res,200,{ok:true,files:await engine.files()});
      if(route==='GET /api/jobs'){ const ecu=url.searchParams.get('ecu'); if(!CAR.okEcu(ecu)) return fail(res,400,'bad','That is not a module file name.');
        const jobs=await queue(()=>engine.jobs(ecu)); return send(res,200,{ok:true,ecu,jobs:jobs.map(j=>({...j,kind:CAR.jobClass(j.name)}))}); }
      if(route==='POST /api/job'){ const b=await body(req); if(!b||typeof b!=='object'||Array.isArray(b)) return fail(res,400,'bad','Request is not valid JSON.'); const ecu=b.ecu, job=String(b.job||'').trim().toUpperCase(), params=[];
        if(!CAR.okEcu(ecu)) return fail(res,400,'bad','That is not a module file name.');
        // Arguments are what turn some BMW read jobs into something else (an address, a block to set up), and the page sends none. So none are accepted.
        if(b.params!==undefined&&!(Array.isArray(b.params)&&b.params.length===0)) return fail(res,400,'bad','Job arguments are not accepted in this version.');
        if(CAR.jobClass(job)!=='read'){ log({ecu,job,refused:true}); return fail(res,403,'blocked',`${job||'That job'} is not a read job. This version only reads.`); }
        const t0=Date.now();
        try{ const sets=await queue(()=>engine.run(ecu,job,params)); const ms=Date.now()-t0; log({ecu,job,params,ms,status:CAR.jobStatus(sets),sets:sets.length}); return send(res,200,{ok:true,ecu,job,ms,sets}); }
        catch(e){ const x=explainError(e); log({ecu,job,params,ms:Date.now()-t0,error:x}); return send(res,200,{ok:false,ecu,job,error:x}); } }
      return fail(res,404,'bad','No such call.');
    }catch(e){ const x=explainError(e); return send(res,x.kind==='bad'?400:200,{ok:false,error:x}); }
  }
  const server=http.createServer((req,res)=>{
    let url; try{ url=new URL(req.url,'http://127.0.0.1'); }catch(e){ res.writeHead(400,{'Content-Type':'text/plain'}); return res.end('Bad request'); }
    if(url.pathname.startsWith('/api/')) return void api(req,res,url).catch(()=>{ try{ fail(res,500,'engine','The bridge hit an error.'); }catch(e){} });
    if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/index.html')){ if(!hosts.includes(req.headers.host)){ res.writeHead(403,{'Content-Type':'text/plain'}); return res.end('Wrong host'); }
      try{ const html=page(); res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}); return res.end(html); }catch(e){ res.writeHead(500,{'Content-Type':'text/plain'}); return res.end('e46-kaizen.html is missing. Run: node src/build.js'); } }
    res.writeHead(404,{'Content-Type':'text/plain'}); res.end('Not found');
  });
  return {server,token,start:()=>new Promise((ok,no)=>{ server.once('error',no); server.listen(cfg.port,'127.0.0.1',()=>ok(`http://127.0.0.1:${cfg.port}/`)); }),stop:async()=>{ await new Promise(r=>server.close(r)); await engine.close(); }};
}

async function main(){
  const cfg=readConfig(process.argv.slice(2));
  let engine;
  if(cfg.sim) engine=simEngine();
  else if(cfg.engine==='ediabaslib') engine=ediabasLibEngine(cfg); // fallback engine, see bridge/EDIABASLIB.md
  else { try{ engine=await realEngine({...cfg,log:o=>{ if(process.env.KAIZEN_VERBOSE) console.log(JSON.stringify(o)); }}); }catch(e){ console.error(explainError(e).message+'\n  '+e.message); process.exit(1); } }
  const b=makeBridge(cfg,engine); let url;
  try{ url=await b.start(); }catch(e){ console.error(e.code==='EADDRINUSE'?`Port ${cfg.port} is in use. ${CAR.APP_NAME} may already be running; close its other window first.`:e.message); process.exit(1); }
  const d=engine.describe();
  console.log(`${CAR.APP_NAME} bridge ${VERSION} (${engine.name}), read only`);
  if(!cfg.sim){ console.log(`  BMW files: ${d.ecuPath} ${d.ecuPathFound?`(${d.fileCount} module files)`:'(FOLDER NOT FOUND)'}`); console.log(`  Cable:     ${d.port||'(no port set in bridge/config.json)'}`); }
  console.log(`  Open:      ${url}\n  Close this window to stop.`);
  if(cfg.open){ try{ const c=process.platform==='win32'?spawn('cmd',['/c','start','',url],{detached:true,stdio:'ignore'}):spawn(process.platform==='darwin'?'open':'xdg-open',[url],{detached:true,stdio:'ignore'}); c.on('error',()=>{}); c.unref(); }catch(e){} }
  const end=async()=>{ await b.stop(); process.exit(0); }; process.on('SIGINT',end); process.on('SIGTERM',end);
}
if(require.main===module) main().catch(e=>{ console.error(e.message); process.exit(1); });
module.exports={makeBridge,readConfig,explainError};
