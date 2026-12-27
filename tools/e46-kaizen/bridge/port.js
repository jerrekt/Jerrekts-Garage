// The serial port as we use it on Windows. Two things learned on the first real runs (E90, black K+DCAN cable,
// 2026-12-27), where every module answered and the program still reported failures:
//
// 1. Received bytes only reached us when some timer happened to fire. The port library's Windows code calls back
//    into JavaScript in a way that does not run waiting promises (serialport_win.cpp uses callback.Call, not
//    MakeCallback), so its "data is here" sat there until the next timer. A small ticker while the port is open
//    keeps things moving.
// 2. drain() and flush() are not needed and stalled for the same reason. The cable's echo shows what went out, and
//    incoming bytes are read all the time, so there is nothing left in the driver to throw away.
const TICK_MS=2;
function steadyPort(SerialPort){
  return class extends SerialPort{
    open(cb){ this.startTicker(); return super.open(e=>{ if(e) this.stopTicker(); if(cb) cb(e); }); }
    startTicker(){ this.stopTicker(); this.once('close',()=>this.stopTicker()); this.ticker=setInterval(()=>{ if(!this.isOpen&&!this.opening) this.stopTicker(); },TICK_MS); }
    stopTicker(){ clearInterval(this.ticker); this.ticker=null; }
    write(data,...rest){ this.lastLength=data&&data.length||0; return super.write(data,...rest); }
    drain(cb){ const baud=this.baudRate||115200; setTimeout(()=>cb&&cb(null),Math.ceil((this.lastLength||0)*11000/baud)+2); }
    flush(cb){ if(cb) setImmediate(()=>cb(null)); }
  };
}
module.exports={steadyPort,TICK_MS};
