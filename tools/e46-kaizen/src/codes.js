// Fault code meanings. P0xxx are the standard OBD-II definitions. P1xxx are BMW's, from a published BMW code list
// (ricksfreeautorepairadvice.com/bmw-obd2-codes, read 2026-12-24). "Check first" lines are starting points, not a diagnosis.
const FAM = {
  maf:['Air flow meter','Check its plug and wiring, then its fuse. Look for a split intake boot after the meter. Clean or swap the meter last.'],
  o2heat:['Oxygen sensor heater','Check the fuse and relay that power the heaters, then the wiring to that sensor. Measure the heater resistance before buying a sensor.'],
  o2:['Oxygen sensor signal','Look for an exhaust leak ahead of the sensor and for lean or rich running first. Then the sensor wiring, then the sensor.'],
  lean:['Running lean','Smoke test for vacuum leaks: intake boots, crankcase vent hoses, oil filler cap. Then the air flow meter and fuel pressure.'],
  rich:['Running rich','Check for a leaking injector, high fuel pressure, a stuck-open thermostat, or an air flow meter reading high.'],
  mis:['Misfire','Swap the coil and plug to another cylinder and see if the misfire follows. Then injector, vacuum leak and compression.'],
  cam:['Camshaft sensor','Check the plug for oil and the wiring for damage. Check the fuse that feeds it. If the sensor is new, suspect wiring.'],
  crank:['Crankshaft sensor','Check the plug and wiring near the starter. A failing sensor often cuts out hot and comes back cold.'],
  knock:['Knock sensor','Check the sensor plug and wiring under the intake. Loose or over-torqued sensors read wrong.'],
  vanos:['Cam timing (VANOS)','Check oil level and condition first. Then the VANOS solenoid and its plug, then the VANOS unit seals.'],
  cool:['Coolant temperature','Check coolant level. A thermostat stuck open keeps the engine cold; a bad sensor or plug gives a wrong reading.'],
  iat:['Intake air temperature sensor','Check the sensor plug and wiring. On many BMWs it is part of the air flow meter or sits in the intake.'],
  tps:['Throttle position','Check the throttle body plug and wiring. Clean the throttle body. Then run the throttle adaptation.'],
  evap:['Fuel vapor system (EVAP)','Check the gas cap seal first. Then the purge valve and the hoses to the charcoal canister.'],
  cat:['Catalytic converter','Fix any misfire, lean or rich fault first, since those make this code appear. Then check for exhaust leaks.'],
  sai:['Secondary air system','Check the air pump runs on a cold start, then its valve, vacuum line and hoses.'],
  idle:['Idle control','Clean the idle control valve and check its plug. Look for vacuum leaks.'],
  volt:['System voltage','Check battery terminals, the alternator output and the belt.'],
  comms:['Control module or communication','Check power and ground to the module and any module that was removed or swapped. Clear it and see if it returns.'],
  inj:['Fuel injector circuit','Check that injector plug and wiring, then the injector resistance.'],
  speed:['Vehicle speed signal','Check the wheel speed sensor that feeds the speedometer, its wiring and the ABS module.'],
  trans:['Transmission control','Read the transmission module for its own codes.'],
  fuel:['Fuel control','Check for vacuum leaks, fuel pressure and the oxygen sensors on that bank.'],
};
const T = {}; const put=(c,t,f)=>{T[c]=[t,f];};
const SN={S1:'before the catalytic converter',S2:'after the catalytic converter'};
// Standard OBD-II (P0xxx)
[['P0010','Intake cam timing actuator circuit, bank 1'],['P0011','Intake cam timing too far advanced, bank 1'],['P0012','Intake cam timing too far retarded, bank 1'],['P0013','Exhaust cam timing actuator circuit, bank 1'],['P0014','Exhaust cam timing too far advanced, bank 1'],['P0015','Exhaust cam timing too far retarded, bank 1']].forEach(([c,t])=>put(c,t,'vanos'));
[['P0100','Air flow meter circuit'],['P0101','Air flow meter reading out of range'],['P0102','Air flow meter signal too low'],['P0103','Air flow meter signal too high']].forEach(([c,t])=>put(c,t,'maf'));
[['P0110','Intake air temperature sensor circuit'],['P0111','Intake air temperature reading out of range'],['P0112','Intake air temperature signal too low'],['P0113','Intake air temperature signal too high']].forEach(([c,t])=>put(c,t,'iat'));
[['P0115','Coolant temperature sensor circuit'],['P0116','Coolant temperature reading out of range'],['P0117','Coolant temperature signal too low'],['P0118','Coolant temperature signal too high'],['P0125','Engine too cold for closed-loop fuel control'],['P0128','Engine stays below thermostat temperature']].forEach(([c,t])=>put(c,t,'cool'));
[['P0120','Throttle position sensor circuit'],['P0121','Throttle position reading out of range'],['P0122','Throttle position signal too low'],['P0123','Throttle position signal too high']].forEach(([c,t])=>put(c,t,'tps'));
for(const [base,b,s] of [[130,1,'S1'],[136,1,'S2'],[150,2,'S1'],[156,2,'S2']]){ const w=`bank ${b}, ${SN[s]}`;
  ['Oxygen sensor circuit','Oxygen sensor voltage too low','Oxygen sensor voltage too high','Oxygen sensor slow to respond','Oxygen sensor shows no activity'].forEach((t,i)=>put('P0'+(base+i),`${t}, ${w}`,'o2'));
  put('P0'+(base+5),`Oxygen sensor heater circuit, ${w}`,'o2heat'); }
for(const [base,b,s] of [[30,1,'S1'],[36,1,'S2'],[50,2,'S1'],[56,2,'S2']]){ const w=`bank ${b}, ${SN[s]}`;
  ['Oxygen sensor heater control circuit','Oxygen sensor heater control circuit low','Oxygen sensor heater control circuit high'].forEach((t,i)=>put('P00'+(base+i),`${t}, ${w}`,'o2heat')); }
put('P0170','Fuel trim fault, bank 1','fuel'); put('P0171','Running too lean, bank 1','lean'); put('P0172','Running too rich, bank 1','rich');
put('P0173','Fuel trim fault, bank 2','fuel'); put('P0174','Running too lean, bank 2','lean'); put('P0175','Running too rich, bank 2','rich');
for(let n=1;n<=6;n++){ put('P020'+n,`Injector circuit, cylinder ${n}`,'inj'); put('P030'+n,`Misfire, cylinder ${n}`,'mis'); }
put('P0300','Misfires on several cylinders','mis');
[['P0325','Knock sensor 1 circuit'],['P0327','Knock sensor 1 signal too low'],['P0328','Knock sensor 1 signal too high'],['P0330','Knock sensor 2 circuit'],['P0332','Knock sensor 2 signal too low'],['P0333','Knock sensor 2 signal too high']].forEach(([c,t])=>put(c,t,'knock'));
[['P0335','Crankshaft sensor circuit'],['P0336','Crankshaft sensor reading out of range'],['P0339','Crankshaft sensor signal cuts in and out']].forEach(([c,t])=>put(c,t,'crank'));
[['P0340','Camshaft sensor A circuit, bank 1 (intake cam on most BMW sixes)'],['P0341','Camshaft sensor A reading out of range, bank 1'],['P0344','Camshaft sensor A signal cuts in and out, bank 1'],['P0365','Camshaft sensor B circuit, bank 1 (exhaust cam on most BMW sixes)'],['P0366','Camshaft sensor B reading out of range, bank 1'],['P0369','Camshaft sensor B signal cuts in and out, bank 1']].forEach(([c,t])=>put(c,t,'cam'));
put('P0420','Catalytic converter efficiency low, bank 1','cat'); put('P0430','Catalytic converter efficiency low, bank 2','cat');
[['P0440','Fuel vapor system fault'],['P0441','Fuel vapor purge flow wrong'],['P0442','Fuel vapor system small leak'],['P0443','Fuel vapor purge valve circuit'],['P0455','Fuel vapor system large leak'],['P0456','Fuel vapor system very small leak']].forEach(([c,t])=>put(c,t,'evap'));
put('P0491','Secondary air flow too low, bank 1','sai'); put('P0492','Secondary air flow too low, bank 2','sai');
put('P0500','Vehicle speed sensor','speed');
[['P0505','Idle control system'],['P0506','Idle speed lower than expected'],['P0507','Idle speed higher than expected']].forEach(([c,t])=>put(c,t,'idle'));
[['P0560','System voltage'],['P0562','System voltage low'],['P0563','System voltage high']].forEach(([c,t])=>put(c,t,'volt'));
[['P0600','Communication link between control modules'],['P0601','Control module memory checksum error'],['P0604','Control module memory (RAM) error'],['P0606','Control module processor fault']].forEach(([c,t])=>put(c,t,'comms'));
put('P0700','Transmission control system asked for the engine light','trans');
// BMW-specific (P1xxx)
[['P1132','Oxygen sensor heater control circuit, bank 1, before the catalytic converter'],['P1133','Oxygen sensor heater control circuit, bank 2, before the catalytic converter'],
 ['P1135','Oxygen sensor heater circuit low voltage, bank 1, before the catalytic converter'],['P1136','Oxygen sensor heater circuit high voltage, bank 1, before the catalytic converter'],
 ['P1137','Oxygen sensor heater signal cuts in and out, bank 1, after the catalytic converter'],['P1138','Oxygen sensor heater circuit low voltage, bank 1, after the catalytic converter'],['P1139','Oxygen sensor heater circuit high voltage, bank 1, after the catalytic converter'],
 ['P1151','Oxygen sensor heater signal cuts in and out, bank 2, before the catalytic converter'],['P1152','Oxygen sensor heater circuit low voltage, bank 2, before the catalytic converter'],['P1153','Oxygen sensor heater circuit high voltage, bank 2, before the catalytic converter'],
 ['P1155','Oxygen sensor heater signal cuts in and out, bank 2, after the catalytic converter'],['P1156','Oxygen sensor heater circuit low voltage, bank 2, after the catalytic converter'],['P1157','Oxygen sensor heater circuit high voltage, bank 2, after the catalytic converter'],
 ['P1186','Oxygen sensor heater control circuit, bank 1, after the catalytic converter'],['P1187','Oxygen sensor heater control circuit, bank 2, after the catalytic converter']].forEach(([c,t])=>put(c,t,'o2heat'));
put('P1083','Fuel control: mixture lean, bank 1','lean'); put('P1084','Fuel control: mixture rich, bank 1','rich'); put('P1085','Fuel control: mixture lean, bank 2','lean'); put('P1086','Fuel control: mixture rich, bank 2','rich');
put('P1188','Fuel control fault, bank 1','fuel'); put('P1189','Fuel control fault, bank 2','fuel');
put('P1087','Oxygen sensor slow to respond in the lean range, bank 1, before the catalytic converter','o2'); put('P1088','Oxygen sensor slow to respond in the rich range, bank 1, before the catalytic converter','o2'); put('P1089','Oxygen sensor slow to respond in the lean range, bank 1, after the catalytic converter','o2');
for(let n=1;n<=6;n++){ put('P'+(1340+2*n),`Misfire during start, cylinder ${n}`,'mis'); put('P'+(1341+2*n),`Misfire with fuel cut-off, cylinder ${n}`,'mis'); }
put('P1396','Crankshaft sensor segment timing not plausible','crank'); put('P1397','Camshaft sensor B circuit, bank 1','cam');
put('P1421','Secondary air system, bank 1','sai'); put('P1432','Secondary air system: wrong flow','sai');
[['P1519','Intake cam timing actuator, bank 1'],['P1520','Exhaust cam timing actuator, bank 1'],['P1523','Intake cam timing actuator signal low, bank 1'],['P1525','Intake cam timing actuator open circuit, bank 1']].forEach(([c,t])=>put(c,t,'vanos'));
[['P1500','Idle control valve stuck open'],['P1501','Idle control valve stuck closed'],['P1502','Idle control valve closing coil: signal high or low'],['P1503','Idle control valve closing coil: signal low'],['P1504','Idle control valve closing coil: open circuit'],['P1505','Idle control valve closing coil: electrical fault'],['P1506','Idle control valve opening coil: signal high'],['P1507','Idle control valve opening coil: signal low'],['P1508','Idle control valve opening coil: open circuit'],['P1509','Idle control valve opening coil: electrical fault'],['P1510','Idle control valve stuck']].forEach(([c,t])=>put(c,t,'idle'));

function explain(code){ const e=T[code]; if(e) return {code,known:true,title:e[0],family:e[1],area:FAM[e[1]][0],check:FAM[e[1]][1]};
  const kind=/^P1|^P3[0-3]/.test(code)?'BMW-specific code':{P:'Engine or gearbox code',C:'Chassis code',B:'Body code',U:'Network code'}[code[0]];
  return {code,known:false,title:`${kind}, not in this program's list yet`,family:null,area:'',check:'Read it with a BMW tool to get BMW\'s own text, then tell Claude so it can be added.'}; }
// Pull codes out of typed or pasted text. A line that says "pending" marks its codes as pending.
function extractCodes(text){ const out=[],seen=new Set(); for(const line of String(text).split(/\n/)){ const pend=/pending|not confirmed|sporadic/i.test(line); for(const m of line.matchAll(/(?:^|[^A-Za-z0-9])([PCBU])[ -]?([0-3][0-9A-F]{3})(?![0-9A-Za-z])/gi)){ const c=(m[1]+m[2]).toUpperCase(); if(!seen.has(c)){seen.add(c);out.push({code:c,status:pend?'pending':'confirmed'});} } } return out; }
// What a set of codes says together.
function codePatterns(codes){ const ex=codes.map(c=>explain(c.code)), fam=f=>ex.filter(e=>e.family===f), out=[];
  const heat=fam('o2heat'); if(heat.length>=3||(heat.length>=2&&/bank 1/.test(heat.map(e=>e.title).join())&&/bank 2/.test(heat.map(e=>e.title).join()))) out.push(`${heat.length} oxygen sensor heater codes at once is very unlikely to be ${heat.length} bad sensors. They share power, so check their fuse, relay and wiring first.`);
  if(fam('maf').length&&fam('cam').length) out.push('Air flow meter and camshaft sensor codes together point at a shared power feed. They often share one engine-bay fuse (it varies by car and year). Check the fuses before buying sensors.');
  const lean=fam('lean'); if(lean.length>=2) out.push('Both banks lean points at something they share: a vacuum leak, the air flow meter or fuel pressure. Not one oxygen sensor.');
  if(fam('mis').length&&(lean.length||fam('maf').length)) out.push('Fix the lean running or air flow fault first. Misfires often go away with it.');
  if(fam('cat').length&&(fam('mis').length||lean.length||fam('rich').length)) out.push('Leave the catalytic converter code for last. Misfires and mixture faults set it off.');
  return out; }
function compareScans(prev,cur){ const a=new Set(prev.codes.map(c=>c.code)), b=new Set(cur.codes.map(c=>c.code)); return {added:[...b].filter(c=>!a.has(c)),gone:[...a].filter(c=>!b.has(c)),still:[...b].filter(c=>a.has(c))}; }
if(typeof module!=='undefined') module.exports={explain,extractCodes,codePatterns,compareScans,CODE_COUNT:Object.keys(T).length};
