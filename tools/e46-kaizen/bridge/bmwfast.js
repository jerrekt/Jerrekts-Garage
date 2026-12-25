// BMW-FAST framing for a plain K+DCAN cable in D-CAN mode (E9x cars).
//
// EdiabasX 0.8.0 only frames DS2 (older K-line cars such as the E46). For the two
// concepts an E90 module file asks for (0x010F BMW-FAST and 0x0110 D-CAN) it sends the
// bytes bare, with no checksum, so nothing answers. This file adds the missing framing,
// ported from EdiabasLib (EdInterfaceObd.cs TransKwp2000 and EdInterfaceBase.cs
// TelLengthBmwFast, GPL-3.0, github.com/uholeschak/ediabaslib).
//
// NOT TRIED ON A CAR YET (2026-12-24). Checked against a fake cable in bridge/test.js, and reviewed
// line by line against EdiabasLib's stock-cable path.

function telLength(b){ let n=b[0]&0x3F; if(n===0) return b[3]===0?((b[4]<<8)+b[5]+6):b[3]+4; return n+3; }
const checksum=(b,n)=>{ let s=0; for(let i=0;i<n;i++) s=(s+b[i])&0xFF; return s; };
const timeoutError=what=>Object.assign(new Error(`BMW-FAST: ${what} (timed out)`),{kind:'timeout'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hex=a=>a.map(x=>x.toString(16).padStart(2,'0')).join(' ');

// Read up to n bytes within ms. Returns what arrived (possibly fewer than n, possibly none); never drops bytes.
async function readUpTo(tr,n,ms){ const out=[], end=Date.now()+ms;
  while(out.length<n){ const left=end-Date.now(); if(left<=0) break; let got; try{ got=await tr.read(n-out.length,Math.max(1,left)); }catch(e){ if(/time/i.test(String(e&&e.message))) break; throw e; } if(got&&got.length) out.push(...got); else await sleep(2); }
  return out; }

async function transact(tr,request,par){
  const req=Array.from(request); let pending=[], echoed=true, sent=null;
  if(req.length){ // an empty request means "listen for one more answer" (EdInterfaceObd.cs TransKwp2000, sendDataLength==0)
    const n=telLength(req); if(!(n>=4&&n<=4096)) throw new Error('BMW-FAST: request length is wrong');
    const out=req.slice(0,n); if(out.length<n) throw new Error('BMW-FAST: request is shorter than its length byte says'); out.push(checksum(out,n)); sent=out;
    if(tr.purge) await tr.purge();
    await tr.write(Uint8Array.from(out));
    const first=await readUpTo(tr,out.length,par.echoMs||100), isPrefix=first.every((v,i)=>v===out[i]);
    if(isPrefix&&first.length===out.length){ /* echo, taken off */ }
    else if(isPrefix&&first.length){ throw new Error('BMW-FAST: the cable repeated only part of the request ('+hex(first)+')'); }
    else if(!first.length) echoed=false;
    else { echoed=false; pending=first; } // no echo on this cable: these bytes are the answer
  }
  const take=async(k,ms)=>{ if(pending.length<k) pending.push(...await readUpTo(tr,k-pending.length,ms)); return pending.length>=k?pending.splice(0,k):null; };
  let waiting=false, nr78=0;
  for(;;){
    const head=await take(4,waiting?par.nr78Ms:par.stdMs);
    if(!head) throw timeoutError(waiting?'the module said "wait" and then went quiet':echoed?'no answer':'no answer, and the cable did not repeat the request. Is it plugged into the car with the ignition on?');
    if((head[0]&0xC0)!==0x80) throw new Error('BMW-FAST: answer does not start like a telegram ('+hex(head)+')');
    const tailMs=Math.max(par.endMs+20,200);
    if((head[0]&0x3F)===0&&head[3]===0){ const len2=await take(2,tailMs); if(!len2) throw timeoutError('answer stopped in the header'); head.push(...len2); }
    const total=telLength(head), tail=await take(total-head.length+1,tailMs); if(!tail) throw timeoutError('answer stopped part way');
    const tel=[...head,...tail]; if(checksum(tel,total)!==tel[total]) throw new Error('BMW-FAST: checksum of the answer is wrong');
    // A request is itself a valid telegram. If the cable's echo came late it must not be taken for the car's answer.
    if(sent&&!echoed&&tel.length===sent.length&&tel.every((v,i)=>v===sent[i])){ echoed=true; continue; }
    let len=tel[0]&0x3F, at=3; if(len===0){ len=tel[3]; at=4; }
    // 7F xx 78: "request received, answer coming". EdiabasLib accepts retries+1 of them, then hands the last one to the job.
    if(len===3&&tel[at]===0x7F&&tel[at+2]===0x78&&++nr78<=par.nr78Retries+1){ waiting=true; continue; }
    return Uint8Array.from(tel);
  }
}

function addBmwFast(iface,log){
  const tr=iface.transport; if(!tr||typeof iface.setCommParameter!=='function') return false;
  const setPar=iface.setCommParameter.bind(iface), send=iface.transmitData.bind(iface); let par=null, last=0;
  iface.setCommParameter=async p=>{ const c=p&&p.length?p[0]>>>0:0;
    if(c===0x010F&&p.length>=7) par={concept:c,baud:p[1]||115200,stdMs:p[2]||1200,regenMs:p[3]||0,endMs:p[4]||20,nr78Retries:p[5]||0,nr78Ms:p[6]||5000};
    else if(c===0x0110&&p.length>=30) par={concept:c,baud:115200,stdMs:p[7]||1200,regenMs:p[8]||0,endMs:10,nr78Ms:p[9]||5000,nr78Retries:p[10]||0};
    else if(c===0x0110||c===0x010F){ par={refuse:true}; throw new Error('BMW-FAST: the module file gave too few connection settings'); }
    else { par=null; return setPar(p); }
    // Every job sets its parameters again. Reopening the port each time is slow and can fail on Windows, so only do it when the settings change.
    const cur=tr.config, same=cur&&tr.port&&tr.port.isOpen&&cur.baudRate===par.baud&&cur.dataBits===8&&cur.parity==='none'&&cur.stopBits===1;
    if(!same) await tr.configure({baudRate:par.baud,dataBits:8,parity:'none',stopBits:1});
    // DTR on, RTS off (EdInterfaceObd.cs: stateDtr=HasAdapterEcho, stateRts=false). serialport's set() resets every line it is not told about
    // to its default (dtr on, rts ON), so both lines go in one call; through the transport the order must stay setDtr then setRts.
    try{ if(tr.port&&typeof tr.port.set==='function') await new Promise((ok,no)=>tr.port.set({dtr:true,rts:false,brk:false},e=>e?no(e):ok())); else { await tr.setDtr(true); await tr.setRts(false); } }catch(e){ if(log) log({bmwfast:'could not set DTR/RTS',error:String(e&&e.message)}); }
    if(log) log({bmwfast:'on',concept:'0x'+c.toString(16),baud:par.baud,stdMs:par.stdMs,endMs:par.endMs,nr78Ms:par.nr78Ms,nr78Retries:par.nr78Retries,reopened:!same}); };
  iface.transmitData=async req=>{ if(!par) return send(req); if(par.refuse) throw new Error('BMW-FAST: no valid connection settings');
    const reps=Math.min(typeof iface.getRepeatCounter==='function'?iface.getRepeatCounter():0,par.maxRepeats==null?1:par.maxRepeats); let err;
    for(let i=0;i<=reps;i++){ const wait=par.regenMs-(Date.now()-last); if(wait>0) await sleep(Math.min(wait,1000));
      try{ const r=await transact(tr,req,par); last=Date.now(); return r; }catch(e){ err=e; last=Date.now(); if(log) log({bmwfast:'try '+(i+1)+' failed',error:String(e&&e.message)}); if(!req.length) break; } }
    throw err; };
  return true;
}
module.exports={telLength,checksum,transact,addBmwFast};
