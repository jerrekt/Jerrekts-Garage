// Sends the newest fault read to Jerrekt's Garage, after showing it and asking.
//
//   node bridge/send.js            the newest .scan.json in bridge/logs
//   node bridge/send.js <file>     that one
//
// Uses the git sign-in already saved on this computer; it never asks for, prints or stores one. Works in a fresh
// temporary copy of the garage repo, runs that repo's own tools/file_scan.js (which copies known fields only, so no
// port, path, raw bytes or VIN), checks that nothing but the car's two data files changed, then pushes to main.
// The garage repo is PUBLIC. Nothing here talks to the car.
const fs=require('fs'), os=require('os'), path=require('path'), readline=require('readline'), {execFileSync}=require('child_process');
const REPO='https://github.com/jerrekt/Jerrekts-Garage.git', SITE='https://jerrekts-garage.adsuaracloud.com/#car-';
const newest=dir=>{ const f=(fs.existsSync(dir)?fs.readdirSync(dir):[]).filter(n=>/\.scan\.json$/.test(n)).sort(); return f.length?path.join(dir,f[f.length-1]):null; };

function summary(j){ const all=j.modules.flatMap(m=>m.codes.map(c=>`  ${c.code}  ${m.name}: ${c.meaning||'meaning not found yet'} (${c.state})`)); return [`${String(j.car).toUpperCase()}, ${j.date} ${j.time}, ${all.length} codes`,...all]; }

function send(file,{repo=REPO,say=console.log}={}){
  const car=JSON.parse(fs.readFileSync(file,'utf8')).car; if(!/^e(36|46|90)$/.test(car)) throw new Error('This scan is not for a car the garage knows.');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'garage-send-')), dir=path.join(tmp,'repo');
  const env={...process.env,GIT_TERMINAL_PROMPT:'0'}, git=(...a)=>execFileSync('git',a,{cwd:fs.existsSync(dir)?dir:tmp,env,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  try{
    for(let turn=1;;turn++){
      fs.rmSync(dir,{recursive:true,force:true}); say(turn>1?'The garage changed meanwhile, trying once more...':'Getting the garage...');
      git('-c','core.autocrlf=false','clone','-q','--depth','1','--branch','main',repo,dir);
      execFileSync(process.execPath,[path.join(dir,'tools','file_scan.js'),path.resolve(file)],{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']});
      const want=[`data/diagnostics/${car}.json`,`data/logs/${car}.json`], got=git('status','--porcelain').split('\n').filter(Boolean).map(l=>l.slice(3));
      if(!got.length) return 'already';
      if(got.some(f=>!want.includes(f))) throw new Error('More than the car\'s data files changed. Nothing was sent.');
      git('add','--',...got); git('-c',"user.name=Jerrekt's Tuning",'-c','user.email=tuning@localhost','commit','-q','-m',`${car.toUpperCase()}: fault read from Jerrekt's Tuning`);
      say('Sending...'); try{ git('push','-q','origin','HEAD:main'); return 'sent'; }catch(e){ if(turn>1||!/rejected|fetch first|non-fast/.test(String(e.stderr))) throw e; }
    }
  } finally{ fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3}); }
}

async function main(argv){
  const file=argv[0]||newest(path.join(__dirname,'logs')); if(!file){ console.log('No scan to send yet. Run "Read E90 faults.cmd" first.'); return 1; }
  const j=JSON.parse(fs.readFileSync(file,'utf8')); console.log('Scan to send:\n'+summary(j).join('\n')+'\n\nThis goes on your public garage site and repo.');
  const rl=readline.createInterface({input:process.stdin,output:process.stdout}), a=await new Promise(r=>{ rl.on('close',()=>r('')); rl.question('Send it? Type Y and press Enter: ',r); }); rl.close();
  if(!/^y(es)?$/i.test(a.trim())){ console.log('Not sent.'); return 0; }
  try{ const r=send(file); console.log(r==='already'?'That scan is already in the garage.':'Sent. It shows in the garage within about 10 minutes: '+SITE+j.car); return 0; }
  catch(e){ console.log('Not sent. '+String(e.stderr||e.message||e).trim().split('\n').slice(-2).join(' ')); return 1; }
}
module.exports={newest,summary,send};
if(require.main===module) main(process.argv.slice(2)).then(c=>process.exit(c),e=>{ console.log('Not sent. '+e.message); process.exit(1); });
