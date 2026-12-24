// BMW-FAST framing for a plain K+DCAN cable in D-CAN mode (E9x cars).
//
// EdiabasX 0.8.0 only frames DS2 (older K-line cars such as the E46). For the two
// concepts an E90 module file asks for (0x010F BMW-FAST and 0x0110 D-CAN) it sends the
// bytes bare, with no checksum, so nothing answers. This file adds the missing framing,
// ported from EdiabasLib (EdInterfaceObd.cs TransKwp2000 and EdInterfaceBase.cs
// TelLengthBmwFast, GPL-3.0, github.com/uholeschak/ediabaslib).
//
// NOT TRIED ON A CAR YET (2026-12-24). Checked only against a fake cable in bridge/test.js.

// Telegram length without the checksum byte.
function telLength(b){ let n=b[0]&0x3F; if(n===0) return b[3]===0?((b[4]<<8)+b[5]+6):b[3]+4; return n+3; }
const checksum=(b,n)=>{ let s=0; for(let i=0;i<n;i++) s=(s+b[i])&0xFF; return s; };
const timeoutError=what=>Object.assign(new Error(`BMW-FAST: ${what} (timed out)`),{kind:'timeout'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// Read exactly n bytes or give up after ms. A cable read may come back short or throw on its own timeout.
async function readExact(tr,n,ms){ const out=[], end=Date.now()+ms;
  while(out.length<n){ const left=end-Date.now(); if(left<=0) return null; let got; try{ got=await tr.read(n-out.length,Math.max(1,left)); }catch(e){ if(/time/i.test(String(e&&e.message))) return null; throw e; } if(got&&got.length) out.push(...got); else await sleep(2); }
  return out; }

// Send one request, return the module's answer including its checksum byte.
async function transact(tr,request,par){
  const req=Array.from(request), n=telLength(req); if(n<4||n>4096) throw new Error('BMW-FAST: request length is wrong');
  const out=req.slice(0,n); if(out.length<n) throw new Error('BMW-FAST: request is shorter than its length byte says'); out.push(checksum(out,n));
  if(tr.purge) await tr.purge();
  await tr.write(Uint8Array.from(out));
  // The cable repeats what was sent. Take that off the front; if the first bytes are not the echo, they are the answer.
  let pending=[]; const echo=await readExact(tr,out.length,par.echoMs||100);
  if(echo&&!echo.every((v,i)=>v===out[i])) pending=echo;
  const take=async(k,ms)=>{ if(pending.length>=k) return pending.splice(0,k); const more=await readExact(tr,k-pending.length,ms); if(!more) return null; const r=[...pending,...more]; pending=[]; return r; };
  let waiting=false, tries=0;
  for(;;){
    const ms=waiting?par.nr78Ms:par.stdMs, head=await take(4,ms); if(!head) throw timeoutError(waiting?'the module said "wait" and then went quiet':'no answer');
    if((head[0]&0xC0)!==0x80) throw new Error('BMW-FAST: answer does not start like a telegram ('+head.map(x=>x.toString(16).padStart(2,'0')).join(' ')+')');
    if((head[0]&0x3F)===0&&head[3]===0){ const len2=await take(2,par.endMs); if(!len2) throw timeoutError('answer stopped in the header'); head.push(...len2); }
    const total=telLength(head), tail=await take(total-head.length+1,Math.max(par.endMs,200)); if(!tail) throw timeoutError('answer stopped part way');
    const tel=[...head,...tail]; if(checksum(tel,total)!==tel[total]) throw new Error('BMW-FAST: checksum of the answer is wrong');
    let len=tel[0]&0x3F, at=3; if(len===0){ len=tel[3]; at=4; }
    // 7F xx 78: "request received, answer coming". Keep listening.
    if(len===3&&tel[at]===0x7F&&tel[at+2]===0x78){ waiting=true; if(++tries>(par.nr78Retries||50)) throw timeoutError('the module kept saying "wait"'); continue; }
    return Uint8Array.from(tel);
  }
}

// Teach an EdiabasX SerialInterface the two concepts. Everything else goes to the library as before.
function addBmwFast(iface,log){
  const tr=iface.transport; if(!tr||typeof iface.setCommParameter!=='function') return false;
  const setPar=iface.setCommParameter.bind(iface), send=iface.transmitData.bind(iface); let par=null, last=0;
  iface.setCommParameter=async p=>{ const c=p&&p.length?p[0]>>>0:0;
    if(c===0x010F&&p.length>=7) par={concept:c,baud:p[1]||115200,stdMs:p[2]||1200,regenMs:p[3]||0,endMs:p[4]||20,nr78Retries:p[5]||2,nr78Ms:p[6]||5000};
    else if(c===0x0110&&p.length>=30) par={concept:c,baud:115200,stdMs:p[7]||1200,regenMs:p[8]||0,endMs:10,nr78Ms:p[9]||5000,nr78Retries:p[10]||2};
    else { par=null; return setPar(p); }
    await tr.configure({baudRate:par.baud,dataBits:8,parity:'none',stopBits:1}); try{ await tr.setDtr(true); await tr.setRts(false); }catch(e){}
    if(log) log({bmwfast:'on',concept:'0x'+c.toString(16),baud:par.baud,stdMs:par.stdMs}); };
  iface.transmitData=async req=>{ if(!par) return send(req); const wait=par.regenMs-(Date.now()-last); if(wait>0) await sleep(Math.min(wait,1000)); try{ return await transact(tr,req,par); } finally{ last=Date.now(); } };
  return true;
}
module.exports={telLength,checksum,transact,addBmwFast};
