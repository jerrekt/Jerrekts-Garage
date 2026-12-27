// The serial port as we use it on Windows.
//
// First real run (E90, black K+DCAN cable, 2026-12-27): the car answered, but the port library's drain()
// call (FlushFileBuffers) did not come back while a read was waiting, and everything after it stalled.
// drain() is not needed: the write callback says the bytes went to the driver, and the cable's echo says they
// went out. So drain() here only waits as long as the bytes take on the wire. flush() is not needed either:
// incoming bytes are read all the time, so there is nothing left in the driver to throw away.
function steadyPort(SerialPort){
  return class extends SerialPort{
    write(data,...rest){ this.lastLength=data&&data.length||0; return super.write(data,...rest); }
    drain(cb){ const baud=this.baudRate||115200; setTimeout(()=>cb&&cb(null),Math.ceil((this.lastLength||0)*11000/baud)+2); }
    flush(cb){ if(cb) setImmediate(()=>cb(null)); }
  };
}
module.exports={steadyPort};
