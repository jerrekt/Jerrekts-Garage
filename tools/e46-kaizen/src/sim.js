// SIMULATED logs, for the demo and the tests only. Faults are planted on purpose. Not from a real car.
function simLog(opt={}){
  const o=Object.assign({seed:1,min:8,leak:14,hunt:220,knock:5,misfire:true,mafdrop:true},opt); let r=o.seed*7919; const rnd=()=>{r=(r*16807)%2147483647;return r/2147483647;}, nz=()=>rnd()+rnd()+rnd()-1.5;
  const out=['Time (s),RPM,Throttle (%),Load (mg/stk),MAF (kg/h),Coolant temp (C),STFT 1 (%),STFT 2 (%),LTFT 1 (%),LTFT 2 (%),Ignition advance (deg),Knock retard (deg),Misfire count,Vehicle speed (km/h)'];
  let mis=0,rpm=800; const N=o.min*600;
  for(let i=0;i<N;i++){ const t=i/10, ph=t%120, idle=ph<45, pull=ph>=95&&ph<103;
    const tps=idle?0.5:pull?62:14+6*Math.sin(t/3), tgt=idle?750+o.hunt/2*Math.sin(t*1.6):pull?2500+(ph-95)*430:2300+500*Math.sin(t/7); rpm+=(tgt-rpm)*0.35; const R=rpm+nz()*10;
    const load=idle?95:pull?520:210+40*Math.sin(t/3); let maf=load*R*3*60/1e6; if(o.mafdrop&&t>200&&t<201.2)maf=0.4;
    const lean=o.leak*(idle?1:pull?0.25:0.4); const kn=o.knock&&pull&&ph>98&&ph<101?o.knock+nz()*0.4:0;
    if(o.misfire&&idle&&i%90===0&&t>60)mis+=2;
    out.push([t.toFixed(1),R.toFixed(0),tps.toFixed(1),load.toFixed(0),maf.toFixed(1),Math.min(92,70+t/6).toFixed(0),(lean*0.4+nz()*1.6).toFixed(1),(lean*0.4+nz()*1.6).toFixed(1),(lean*0.6).toFixed(1),(lean*0.6).toFixed(1),(idle?12:pull?22-kn:30).toFixed(1),kn.toFixed(1),mis,(idle?0:55+10*Math.sin(t/9)).toFixed(0)].join(',')); }
  return out.join('\n');
}
if(typeof module!=='undefined') module.exports={simLog};
