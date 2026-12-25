const c=require('./core.js'),{simLog}=require('./sim.js'),A=require('assert');
const go=(txt,m)=>{const p=c.parseCSV(txt);const l=c.build(p,m||c.autoMap(p.names));return l;};
const kinds=l=>{const o={};c.detect(l).forEach(e=>o[e.rule]=(o[e.rule]||0)+1);return o;};
const p=c.parseCSV(simLog()); const m=c.autoMap(p.names); console.log(Object.fromEntries(Object.entries(m).map(([k,i])=>[k,p.names[i]])));
A.equal(Object.keys(m).length,14);
const bad=go(simLog()); console.log('faulty',kinds(bad)); for(const k of ['lean','hunt','knock','misfire','mafdrop'])A(kinds(bad)[k],k); for(const k of ['rich','bank','hot','gap','rpmdrop','cold'])A(!kinds(bad)[k],k);
const ok=go(simLog({leak:2,hunt:20,knock:0,misfire:false,mafdrop:false,seed:5})); console.log('healthy',kinds(ok)); A.deepEqual(kinds(ok),{});
const wa=c.windows(bad),wb=c.windows(ok); for(const k in wa){const r=c.compare(wa[k],wb[k]);console.log(k,wa[k].length,r.call,r.a.toFixed(2),r.b.toFixed(2));A.equal(r.call,'better');A.equal(c.compare(wb[k],wa[k]).call,'worse');}
const ok2=c.windows(go(simLog({leak:2,hunt:20,knock:0,misfire:false,mafdrop:false,seed:9}))); for(const k in wb)A.equal(c.compare(wb[k],ok2[k]).call,'flat',k);
// format variants: preamble, semicolon + decimal comma, ms time, units row, F, factor trims, negative knock, mm:ss
const v=['Logger v1','Car;E46','Timestamp;Engine speed;Coolant;STFT 1;Knock retard','ms;rpm;F;;deg']; for(let i=0;i<200;i++)v.push(`${i*100};800,5;194,0;1,15;-4,0`);
const l=go(v.join('\n')); console.log(l.notes,l.dur,l.s.rpm[0],l.s.ect[0],l.s.tr1[0],l.s.knk[0]); A(Math.abs(l.dur-19.9)<1e-6&&l.s.rpm[0]===800.5&&Math.abs(l.s.ect[0]-90)<.01&&Math.abs(l.s.tr1[0]-15)<.01&&l.s.knk[0]===4);
A.equal(c.windows(go('Time,RPM\n'+Array.from({length:300},(_,i)=>`0:${String(Math.floor(i/60)).padStart(2,'0')}:${String(i%60).padStart(2,'0')},800`).join('\n'))).idle.length>5,true);
for(const b of ['','a,b\n1,2','1,2\n3,4\n5,6','hello\nthere\nfriend'])A.throws(()=>go(b));
A.throws(()=>go('Foo,RPM\n1,2\n2,3\n3,4'),/time/);
// one bank rich, a gap, hot, crank dropout
let q=['Time (s),RPM,ECT (C),STFT 1,STFT 2'];for(let i=0;i<600;i++){if(i>300&&i<340)continue;q.push(`${i/10},${i>=100&&i<105?0:2500},${i>500?110:90},${-14},${1}`);} const kq=kinds(go(q.join('\n')));console.log(kq);for(const k of ['rich','bank','gap','hot','rpmdrop'])A(kq[k],k);
const f=c.fuelMap(bad);console.log(f.y,f.ye,f.cells.map(r=>r.map(x=>x.n?x.v.toFixed(0):'.').join(' ')).join('\n'));
// ByteLogger's column layout (header copied from its sample logs; the rows here are made up)
{ const hd='TIME [s],Engine Speed [RPM],Engine Temp [deg C],Oil Temp [deg C],Intake Air Temp [deg C],Coolant Outlet Temp [deg C],Battery Voltage [V],Vehicle Speed [kph],Throttle Angle [deg],Pedal Angle [deg],Ignition Advance [deg BTDC],Lambda Integrator (Bank 1),Lambda Integrator (Bank 2),Injection Time [ms],Mass Air Flow [kg/hr]';
  const rows=[hd]; for(let i=0;i<1500;i++){ const t=(i*0.12).toFixed(2), idle=i<700, wot=i>1300; rows.push([t,idle?720+(i%5):wot?5000:2500,90,95,20,60,i>900&&i<1000?12.1:13.4,idle?0:60,idle?0:wot?78:12,idle?0:wot?80:14,idle?6:25,idle?1.13:wot?1.2:1.01,idle?1.12:wot?1.2:1.0,2.4,idle?14:wot?400:60].join(',')); }
  const P=c.parseCSV(rows.join('\n')), M=c.autoMap(P.names), nm=k=>P.names[M[k]]; console.log(Object.fromEntries(Object.keys(M).map(k=>[k,nm(k)])));
  A.equal(nm('ect'),'Engine Temp [deg C]'); A.equal(nm('tps'),'Throttle Angle [deg]'); A.equal(nm('bat'),'Battery Voltage [V]'); A.equal(nm('st2'),'Lambda Integrator (Bank 2)'); A.equal(nm('iat'),'Intake Air Temp [deg C]'); A.equal(nm('maf'),'Mass Air Flow [kg/hr]'); A.equal(nm('spd'),'Vehicle Speed [kph]');
  const Lg=c.build(P,M); console.log(Lg.notes); A(Lg.tpsDeg); A(Math.abs(Lg.s.load[0]-14e6/(720*180))<0.01); A(Math.abs(Lg.s.tr1[0]-13)<0.01);
  const k=kinds(Lg); console.log(k); A(k.lean>=1&&k.volt===1); A.equal(Object.keys(k).length,2,'wide-open 20% trim must not be flagged');
  const w=c.windows(Lg); A(w.trimIdle.length>5&&w.trimDrive.length>3&&Math.max(...w.trimDrive)<2); A.equal(c.fuelMap(Lg).y,'load'); }
// Engine speed and trims only: hunting is flagged, with the caveat about the pedal
{ const r=['TIME [s],Engine Speed [RPM],Lambda Controller Integrator (Bank 1),Lambda Controller Integrator (Bank 2)']; for(let i=0;i<600;i++)r.push(`${(i*0.1).toFixed(1)},${720+(i>200&&i<400?200*Math.sin(i/4):0)},1.0,1.0`); const e=c.detect(go(r.join('\n'))); A(e.length&&e.every(x=>x.rule==='hunt')&&/pedal/.test(e[0].look)); }
// Fault codes
{ const k=require('./codes.js'); const x=k.extractCodes('Confirmed: P0365, P0600 p1135 P 1152\nPending P0102; P1138, P1156\nABC123 P01022 XP0300 U0100 8P0171');
  A.deepEqual(x.map(e=>e.code),['P0365','P0600','P1135','P1152','P0102','P1138','P1156','U0100']); A.equal(x[4].status,'pending'); A.equal(x[0].status,'confirmed');
  A.equal(k.explain('P1152').title,'Oxygen sensor heater circuit low voltage, bank 2, before the catalytic converter'); A.equal(k.explain('P0154').title,'Oxygen sensor shows no activity, bank 2, before the catalytic converter');
  A.equal(k.explain('P0141').family,'o2heat'); A.equal(k.explain('P1353').title,'Misfire with fuel cut-off, cylinder 6'); A(!k.explain('U0100').known); A(!k.explain('P1999').known&&/BMW-specific/.test(k.explain('P1999').title));
  A.equal(k.codePatterns(x).length,2); A.equal(k.codePatterns(k.extractCodes('P0301')).length,0); A.deepEqual(k.compareScans({codes:x},{codes:k.extractCodes('P0102 P0171')}).added,['P0171']); A.equal(k.extractCodes('nothing here 12345').length,0); }
// Four-cylinder load uses 2 intake strokes per turn
{ const P=c.parseCSV('Time (s),RPM,MAF (kg/h)\n0,1000,12\n1,1000,12\n2,1000,12'); A(Math.abs(c.build(P,c.autoMap(P.names),4).s.load[0]-100)<1e-9); A(Math.abs(c.build(P,c.autoMap(P.names)).s.load[0]-12e6/180000)<1e-9); }
// ---- Talking to the car (src/car.js): the read-only rule and the result readers
{ const K=require('./car.js'), S=(...sets)=>[[{name:'VARIANTE',value:' MS430DS0 '},{name:'JOBNAME',value:'X'}],...sets], okay=[{name:'JOB_STATUS',value:'OKAY'}];
  // reads that may run
  for(const j of ['IDENT','INFO','FS_LESEN','IS_LESEN','STATUS_X','STATUS_MOTORDREHZAHL','STATUS_UBATT','STATUS_STROM','STATUS_FAHRGESTELLNUMMER','CBS_DATEN_LESEN','STATUS_LAMPEN_KURZSCHLUSS_COUNTER','C_FA_LESEN','FA_LESEN','C_FG_LESEN','AIF_LESEN','fs_lesen',' Ident ','status_ubatt']) A.equal(K.jobClass(j),'read',j);
  // everything that changes something, or is not clearly a read, is refused
  for(const j of ['FS_LOESCHEN','IS_LOESCHEN','FS_QUICK_LOESCHEN','STEUERN_X','STEUERN_DIGITAL','STEUERN_ENDE','C_FA_SCHREIBEN','C_S_AUFTRAG','C_FA_AUFTRAG','C_CI_SCHREIBEN','SG_PROGRAMMIEREN','SG_CODIEREN','FLASH_LOESCHEN','FLASH_SCHREIBEN','FLASH_LESEN','STEUERGERAETE_RESET','SLEEP_MODE','ENERGIESPARMODE','ADAP_SELEKTIV_LOESCHEN','DIAGNOSE_ENDE','NORMIERUNG_START','fs_loeschen','Steuern_x','c_fa_schreiben','INITIALISIERUNG','SELBSTTEST','PRUEFSTEMPEL_SCHREIBEN','SERIENNUMMER','HELLO','IDENT2','FS','XLESEN','LESEN']) A.equal(K.jobClass(j),'blocked',j);
  // a STATUS_ or _LESEN name does not get a write word through
  for(const j of ['STATUS_LOESCHEN','STATUS_STEUERN_X','STATUS_RESET','STATUS_STELLGLIED','STATUS_CODIERUNG_SCHREIBEN','STATUS_ADAPTION','STATUS_STARTER','STATUS_FS_LOESCHEN_LESEN','FS_LOESCHEN_LESEN','STEUERN_LESEN','LESEN_UND_LOESCHEN','C_FA_AUFTRAG_LESEN','STATUS_IO_WRITE','STATUS_CLEAR',
    // reads that are more than a plain read: memory by address, secrets, unlock seeds, block set-up, internal jobs, anything with arguments
    'STATUS_EVENT_LOESCHEN','STATUS_EWS4_SK','STATUS_ISN','STATUS_MECHANISCHER_SCHLUESSELCODE','STATUS_EVENT_COUNTER','RAM_LESEN','ROM_LESEN','ISN_LESEN','SPEICHER_LESEN','EEPROM_LESEN','AUTHENTISIERUNG_ZUFALLSZAHL_LESEN','STATUS_MESSWERTBLOCK_LESEN','FASTA_MESSWERTBLOCK_LESEN','STATUS_LESEN','STATUS_BLOCK_LESEN','STATUS_RAM','STATUS_ISN','STATUS_SEED_KEY','STATUS_DIAGNOSE_MODE','STATUS_ROUTINE_X','_X_LESEN','_STATUS_X','FS_LESEN_DETAIL','IS_LESEN_DETAIL','C_C_LESEN','C_S_LESEN','LESEN_SYSTEMCHECK','FLASH_ZEITEN_LESEN','DIAGNOSEPROTOKOLL_LESEN','HISTORY_BUFFER_LESEN','XYZ_LESEN']) A.equal(K.jobClass(j),'blocked',j);
  // empty, wrong type, odd characters, paths, too short or long
  for(const j of ['',' ',null,undefined,0,{},[],'A','FS-LESEN','FS LESEN','FS_LESEN;FS_LOESCHEN','FS_LESEN,X','FS_LESEN\nFS_LOESCHEN','FS_LESEN\0','FS_LÖSCHEN','STATUS_Ü','STATUS_X*','$STATUS_X','../FS_LESEN','..\\FS_LESEN','C:\\EDIABAS\\FS_LESEN','/etc/FS_LESEN','FS_LESEN/..','D_MOTOR.FS_LESEN','STATUS_'+'X'.repeat(58)]) A.equal(K.jobClass(j),'blocked',JSON.stringify(j));
  A.equal(K.jobClass('STATUS_'+'X'.repeat(57)),'read'); A.equal(K.jobClass(['IDENT']),'blocked'); A.equal(K.jobClass(['IDENT','FS_LOESCHEN']),'blocked');
  // module file names
  for(const e of ['D_MOTOR','d_0072','MS430DS0','A','X'.repeat(32)]) A(K.okEcu(e),e);
  for(const e of ['','../x','a/b','a\\b','D_MOTOR.PRG','D MOTOR','..','C:','a\nb','X'.repeat(33),null,undefined,'D_MÖTOR',5,['D_MOTOR'],{},'D_MOTOR\n']) A(!K.okEcu(e),JSON.stringify(e));
  // which file is used for each module
  { const pl=K.planModules('e90',['D_MOTOR.GRP','frm_87.prg','D_LM.GRP','D_CAS.grp','d_dsc.grp','NOTES.TXT','MS430DS0.PRG']), by=Object.fromEntries(pl.map(m=>[m.id,m]));
    A.equal(pl.length,K.MODULES.e90.length); A.equal(by.dme.ecu,'D_MOTOR'); A.equal(by.frm.ecu,'D_LM','first name on the list wins'); A.equal(by.cas.ecu,'D_CAS'); A.equal(by.dsc.ecu,'D_DSC'); A.equal(by.egs.ecu,null); A.deepEqual(by.egs.tried,['D_EGS']); A.equal(by.dme.name,'Engine computer');
    A.equal(K.planModules('e46',['D_ASC.GRP','D_DSC.GRP']).find(m=>m.id==='abs').ecu,'D_DSC'); A(K.planModules('e46',[]).every(m=>m.ecu===null)); A(K.planModules('e36').every(m=>m.ecu===null));
    A.deepEqual(K.planModules('f30',['D_MOTOR.GRP']),[]); A.deepEqual(K.planModules('nope',['D_MOTOR.GRP']),[]);
    for(const id in K.MODULES) for(const m of K.MODULES[id]){ A(m.id&&m.name&&m.try.length,id); for(const t of m.try) A(K.okEcu(t)&&t===t.toUpperCase(),t); } }
  // job status and variant
  A.equal(K.jobStatus(S(okay)),'OKAY'); A.equal(K.jobStatus(S([{name:'JOB_STATUS',value:'OKAY'}],[{name:'job_status',value:' error_ecu_rejected '}])),'ERROR_ECU_REJECTED'); A.equal(K.jobStatus(S([{name:'X',value:1}])),''); A.equal(K.jobStatus([]),''); A.equal(K.jobStatus(null),'');
  A.equal(K.variant(S(okay)),'MS430DS0'); A.equal(K.variant([]),''); A.equal(K.variant(null),''); A.equal(K.variant([[{name:'X',value:1}]]),'');
  // faults
  { const sets=S(
      [{name:'F_ORT_NR',value:0x29CD},{name:'F_ORT_TEXT',value:' Misfire cyl 1 '},{name:'F_HFK',value:4},{name:'F_VORHANDEN_TEXT',value:'Fault present now'},{name:'F_WARNUNG_TEXT',value:'Lamp on'},{name:'F_ART1_TEXT',value:'Signal too low'},{name:'F_ART2_TEXT',value:'--'},{name:'F_ART3_TEXT',value:' sporadic '},{name:'F_ART4_TEXT',value:''},{name:'F_PCODE',value:0x0301},
       {name:'F_UW1_TEXT',value:'Mileage'},{name:'F_UW1_WERT',value:180432},{name:'F_UW1_EINH',value:'km'},{name:'F_UW2_TEXT',value:'Battery'},{name:'F_UW2_WERT',value:12.3456},{name:'F_UW2_EINH',value:'V'},{name:'F_UW3_TEXT',value:'Mode'},{name:'F_UW3_WERT',value:' warm '},{name:'F_UW4_TEXT',value:'No value'},{name:'F_UW5_TEXT',value:''},{name:'F_UW5_WERT',value:1}],
      [{name:'f_ort_nr',value:'10'},{name:'F_PCODE_STRING',value:'p0171'},{name:'F_PCODE',value:0x0301}],
      [{name:'F_ORT_NR',value:0x5E20},{name:'F_PCODE',value:0x4123},{name:'F_HFK',value:-1}],
      [{name:'F_ORT_NR',value:1},{name:'F_PCODE',value:0x8123},{name:'F_PCODE_STRING',value:'--'}],
      [{name:'F_ORT_NR',value:2},{name:'F_PCODE',value:0xC100},{name:'F_HFK',value:0}],
      [{name:'F_ORT_NR',value:3},{name:'F_PCODE',value:0}],[{name:'F_ORT_NR',value:4},{name:'F_PCODE',value:70000}],[{name:'F_ORT_NR',value:5},{name:'F_PCODE',value:1.5}],[{name:'F_ORT_NR',value:6},{name:'F_PCODE_STRING',value:'P4000'}],[{name:'F_ORT_NR',value:7},{name:'F_PCODE_STRING',value:'XP0300'}],
      [{name:'F_ORT_NR',value:'XYZ'}],
      [{name:'F_ORT_TEXT',value:'no number, so not a fault'},{name:'F_PCODE',value:0x0301}],[{name:'F_ORT_NR',value:''}],[{name:'F_ORT_NR',value:null}],[],okay);
    const f=K.parseFaults(sets); A.equal(f.length,11);
    A.deepEqual(f[0],{nr:0x29CD,code:'29CD',text:'Misfire cyl 1',present:'Fault present now',warn:'Lamp on',kinds:['Signal too low','sporadic'],count:4,pcode:'P0301',extra:[{name:'Mileage',value:180432,unit:'km'},{name:'Battery',value:12.35,unit:'V'},{name:'Mode',value:'warm',unit:''}]});
    A.equal(f[1].code,'000A'); A.equal(f[1].nr,10); A.equal(f[1].pcode,'P0171','the text code wins over the number'); A.equal(f[1].text,'No text in the module file'); A.equal(f[1].count,null); A.deepEqual(f[1].kinds,[]); A.deepEqual(f[1].extra,[]); A.equal(f[1].present,'');
    A.equal(f[2].pcode,'C0123'); A.equal(f[2].count,null); A.equal(f[3].pcode,'B0123'); A.equal(f[4].pcode,'U0100'); A.equal(f[4].count,0);
    for(const i of [5,6,7,8,9]) A.equal(f[i].pcode,null,'fault '+i); A.equal(f[10].code,'XYZ'); A.equal(f[10].nr,null);
    A.deepEqual(K.parseFaults(S(okay)),[]); A.deepEqual(K.parseFaults([]),[]); A.deepEqual(K.parseFaults(null),[]);
    A.deepEqual(K.parseFaults([[{name:'F_ORT_NR',value:1}]]),[],'set 0 is the header, never a fault');
    // what changed between two reads
    A.deepEqual(K.compareFaults(f.slice(0,3),[f[1],f[2],f[4]]),{added:['0002'],gone:['29CD'],still:['000A','5E20']}); A.deepEqual(K.compareFaults(null,f.slice(0,1)),{added:['29CD'],gone:[],still:[]}); A.deepEqual(K.compareFaults(f.slice(0,1),[]),{added:[],gone:['29CD'],still:[]}); A.deepEqual(K.compareFaults(),{added:[],gone:[],still:[]});
    // as text
    const txt=K.faultsText({modules:[{name:'Engine computer',ecu:'D_MOTOR',variant:'MS430DS0',state:'ok',faults:f.slice(0,2)},{name:'Airbag',ecu:'D_SIM',variant:'SIM9',state:'ok',faults:[]},{name:'Automatic gearbox',ecu:'D_EGS',variant:'',state:'silent',note:'No answer',faults:[]},{name:'Junction box',ecu:null,variant:'',state:'nofile',note:'',faults:[]}]});
    A.equal(txt,'Engine computer (MS430DS0): \n  29CD P0301 Misfire cyl 1 [Fault present now] x4\n  000A P0171 No text in the module file\nAirbag (SIM9): no faults\nAutomatic gearbox (D_EGS): No answer\nJunction box (no file): nofile'); A.equal(K.faultsText({}),''); }
  // live values
  A.deepEqual(K.liveValues(S([{name:'STAT_RPM_WERT',value:712,unit:'1/min'},{name:'STAT_T_WERT',value:88.123456,unit:' degC '},{name:'STAT_TEXT',value:' on '},{name:'JOB_STATUS',value:'OKAY'},{name:'_TEL_ANTWORT',value:'AB12'},{name:'job_status',value:'OKAY'}],[{name:'STAT_B',value:null}])),[{name:'STAT_RPM_WERT',value:712,unit:'1/min'},{name:'STAT_T_WERT',value:88.123,unit:'degC'},{name:'STAT_TEXT',value:'on',unit:''},{name:'STAT_B',value:'',unit:''}]);
  A.deepEqual(K.liveValues(S(okay)),[]); A.deepEqual(K.liveValues([]),[]); A.deepEqual(K.liveValues(null),[]);
  // vehicle order
  { const o=K.orderOptions(S([{name:'FAHRZEUGAUFTRAG',value:' E90_#0311*SIMU%0000&SIMU$1CA$205$2VB$4AD$521 '},{name:'OTHER',value:'no options here'},{name:'N',value:5},okay[0]],[{name:'FA2',value:'$2VB$6FL$abc$12'}]));
    A.deepEqual(o.raw,['E90_#0311*SIMU%0000&SIMU$1CA$205$2VB$4AD$521','$2VB$6FL$abc$12']); A.deepEqual(o.options,['1CA','205','2VB','4AD','521','6FL']);
    A(K.hasOption(o,'2VB')); A(K.hasOption(o,'$2vb')); A(K.hasOption(o,'6fl')); A(!K.hasOption(o,'2VC')); A(!K.hasOption(o,'')); A(!K.hasOption(o,'ABC'));
    A.deepEqual(K.orderOptions(S(okay)),{raw:[],options:[]}); A.deepEqual(K.orderOptions(null),{raw:[],options:[]}); A.deepEqual(K.orderOptions([[{name:'X',value:'$2VB'}]]).options,[],'set 0 is the header');
    A.deepEqual(K.orderJobs(['C_FA_LESEN','C_FA_SCHREIBEN','C_FA_AUFTRAG','FA_LESEN','C_FA_AUFTRAG_LESEN','C_FAHRGESTELLNR_LESEN','STATUS_FA','FS_LESEN','FA_STREAM_LESEN','IDENT','C_FA_LOESCHEN','LESEN_FA'].map(name=>({name}))),['C_FA_LESEN','FA_LESEN']); A.deepEqual(K.orderJobs(),[]); A.deepEqual(K.orderJobs([]),[]); }
  console.log('car.js ok'); }
console.log('ALL PASS');
