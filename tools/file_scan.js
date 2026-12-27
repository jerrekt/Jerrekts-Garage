#!/usr/bin/env node
// Files a fault read from Jerrekt's Tuning into this repo, and prints the matching block for the vault note.
//
//   node tools/file_scan.js "<...>.scan.json" [--note "text for the history entry"] [--root <repo>]
//
// Input: the .scan.json the fault reader saves next to its log (bridge/faults.js). This repo is public, so only
// known fields in known shapes are copied; anything else in the file is ignored, and a bad value stops the run.
// Writes data/diagnostics/<car>.json (codes, scans) and data/logs/<car>.json (one history visit per scan).
// Running it again with the same scan changes nothing. It does not commit or push.
const fs=require('fs'), path=require('path');
const CHECKS=require('./e46-kaizen/bridge/e90codes.js');
const want=(ok,what)=>{ if(!ok) throw new Error('Scan file: '+what); };
const plain=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&!/[<>\\]|\d+\.\d+\.\d+\.\d+|[A-HJ-NPR-Z0-9]{17}/.test(s);

function clean(j){
  want(j&&/^e(36|46|90)$/.test(j.car),'car must be e36, e46 or e90'); want(/^20\d\d-\d\d-\d\d$/.test(j.date),'bad date'); want(/^\d\d:\d\d$/.test(j.time),'bad time');
  want(Array.isArray(j.modules)&&j.modules.length>0&&j.modules.length<60,'no modules');
  return {car:j.car,date:j.date,time:j.time,modules:j.modules.map(m=>{ want(/^[0-9A-F]{2}$/.test(m.address)&&plain(m.name,40)&&Array.isArray(m.codes),'bad module');
    return {address:m.address,name:m.name,answered:m.answered===true,codes:m.codes.map(c=>{ want(/^[0-9A-F]{4,6}$/.test(c.code)&&/^[0-9A-F]{2}$/.test(c.status)&&plain(c.state,60)&&(c.meaning===null||plain(c.meaning,120)),'bad code in '+m.name);
      return {code:c.code,status:c.status,state:c.state,light:c.light===true,meaning:c.meaning}; })}; })};
}
function file(scan,diag,log,note){
  const key=scan.date+' '+scan.time, all=scan.modules.flatMap(m=>m.codes.map(c=>({...c,m}))), ok=scan.modules.filter(m=>m.answered);
  const now=all.filter(c=>/(^|and )there right now$/.test(c.state)).length, sum=all.length+' codes from '+ok.length+' of '+scan.modules.length+' modules, '+now+' there right now';
  const before=diag.codes||[], newer=(diag.scans||[]).some(s=>s.at>key); if(newer) throw new Error('Scan file: the garage already has a newer read of this car');
  // codes from an earlier read that a module no longer lists are gone; codes from other sources stay. A hand-written note stays with its code.
  const codes=before.filter(o=>!(o.seen&&ok.some(m=>m.address===o.module))&&!all.some(c=>o.code===c.code&&o.module===c.m.address));
  for(const c of all){ const note=(before.find(o=>o.code===c.code&&o.module===c.m.address)||{}).note, k=scan.car==='e90'?CHECKS.lookup(c.m.address,c.code):null;
    codes.push({code:c.code,meaning:c.meaning?'Likely: '+c.meaning:'Meaning not found yet',system:c.m.name,module:c.m.address,check_first:[c.state[0].toUpperCase()+c.state.slice(1)+' ('+scan.date+', status '+c.status+')',k&&k.check,note].filter(Boolean).join('. '),status:c.status,seen:scan.date,...(note?{note}:{})}); }
  diag.codes=codes; diag.scans=[...(diag.scans||[]).filter(s=>s.at!==key),{at:key,result:sum,read_only:true}].sort((a,b)=>a.at<b.at?-1:1); diag.updated=diag.updated>scan.date?diag.updated:scan.date; diag.tested_on_car=true;
  const raw="Read with Jerrekt's Tuning "+key+': '+sum+'. Nothing cleared or coded.'+(note?' '+note:''), tag="Read with Jerrekt's Tuning "+key;
  const visit={date:scan.date,miles:null,raw,jobs:[{name:'Fault codes read, all modules ('+all.length+' codes)',system:'electrical',type:'diagnostic'}]}, at=log.visits.findIndex(v=>String(v.raw||'').startsWith(tag));
  if(at>=0){ if(!note) visit.raw=log.visits[at].raw; log.visits[at]=visit; } else log.visits.push(visit);
  const md=['**Fault read '+key+'** ('+sum+'; read only)','','| Module | Code | Likely meaning | State | Status |','|---|---|---|---|---|',...all.map(c=>'| '+[c.m.name+' ('+c.m.address+')',c.code,c.meaning||'not found',c.state+(c.light?', asks for a warning light':''),c.status].join(' | ')+' |'),'','No codes: '+(ok.filter(m=>!m.codes.length).map(m=>m.name).join(', ')||'none')+'.'+(ok.length<scan.modules.length?' No list from: '+scan.modules.filter(m=>!m.answered).map(m=>m.name).join(', ')+'.':'')];
  return md.join('\n');
}
module.exports={clean,file};
if(require.main===module) try{
  const a=process.argv.slice(2), opt=n=>{ const i=a.indexOf(n); return i<0?null:a.splice(i,2)[1]; }, note=opt('--note'), root=opt('--root')||path.join(__dirname,'..');
  want(a.length===1,'give one .scan.json file'); if(note) want(plain(note,240),'the note has something that does not belong in a public repo, or is too long');
  const scan=clean(JSON.parse(fs.readFileSync(a[0],'utf8'))), dp=path.join(root,'data/diagnostics',scan.car+'.json'), lp=path.join(root,'data/logs',scan.car+'.json');
  const read=p=>{ const t=fs.readFileSync(p,'utf8'); return [JSON.parse(t),(/\n( +)"/.exec(t)||[,'  '])[1].length]; }, [d,di]=read(dp), [l,li]=read(lp);
  const md=file(scan,d,l,note); fs.writeFileSync(dp,JSON.stringify(d,null,di)+'\n'); fs.writeFileSync(lp,JSON.stringify(l,null,li)+'\n'); console.log(md);
}catch(e){ console.error(e.message); process.exit(1); }
