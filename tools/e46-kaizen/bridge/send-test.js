// node bridge/send-test.js   Sends to a throwaway local copy of the garage, never to GitHub.
const A=require('assert').strict, fs=require('fs'), os=require('os'), path=require('path'), {execFileSync}=require('child_process'), S=require('./send.js');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'send-test-')), root=path.join(__dirname,'..','..','..'), src=path.join(tmp,'src'), bare=path.join(tmp,'bare.git'), git=(cwd,...a)=>execFileSync('git',a,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
try{
  if(!fs.existsSync(path.join(root,'tools','file_scan.js'))){ console.log('SEND skipped: needs the whole garage repo around it'); process.exit(0); }
  for(const f of ['data/diagnostics/e90.json','data/logs/e90.json','tools/file_scan.js','tools/e46-kaizen/bridge/e90codes.js']){ fs.mkdirSync(path.dirname(path.join(src,f)),{recursive:true}); fs.copyFileSync(path.join(root,f),path.join(src,f)); }
  git(src,'init','-q','-b','main'); git(src,'add','-A'); git(src,'-c','user.name=t','-c','user.email=t@t','commit','-qm','start'); git(tmp,'clone','-q','--bare',src,bare);
  const scan={car:'e90',kind:'fault read',date:'2099-01-02',time:'03:04',read_only:true,secret:'COM4',modules:[{address:'72',name:'footwell module',answered:true,codes:[{code:'A8AB',status:'64',state:'stored and there right now',light:false,meaning:'low beam, right'}]}]}, f=path.join(tmp,'a.scan.json'); fs.writeFileSync(f,JSON.stringify(scan));
  const o={repo:'file://'+bare,say:()=>{}}; A.equal(S.send(f,o),'sent'); const d=JSON.parse(git(bare,'show','main:data/diagnostics/e90.json')); A(d.scans.some(s=>s.at==='2099-01-02 03:04')); A(!/COM4/.test(git(bare,'show','main'))); A.deepEqual(git(bare,'show','--name-only','--format=','main').trim().split('\n'),['data/diagnostics/e90.json','data/logs/e90.json']);
  A.equal(S.send(f,o),'already'); fs.writeFileSync(f,JSON.stringify({...scan,car:'x5'})); A.throws(()=>S.send(f,o),/not for a car/); fs.writeFileSync(f,JSON.stringify({...scan,time:'<b>'})); A.throws(()=>S.send(f,o)); A.equal(git(bare,'rev-list','--count','main').trim(),'2');
  fs.writeFileSync(path.join(tmp,'faults-2026-01-01.scan.json'),'{}'); fs.writeFileSync(path.join(tmp,'faults-2026-02-01.scan.json'),'{}'); A(/2026-02-01/.test(S.newest(tmp))); A.equal(S.newest(path.join(tmp,'none')),null);
  console.log('SEND ALL PASS');
} finally{ fs.rmSync(tmp,{recursive:true,force:true}); }
