// Talking to the car: the rules and the result readers. No browser or Node parts here,
// so the bridge (Node) and the page share one copy.
//
// Job names follow BMW's naming habits in its module files. Nothing in this file has
// been tried on a car yet (2026-12-24).

// The program's name, shown in the page title, the header and the bridge window. Change it here, run
// `node src/build.js`, and rename the .cmd file to match.
const APP_NAME="Jerrekt's Tuning";

// ---- which jobs the bridge will run
// Reading only. A job runs only if its name is on the read list AND has none of the
// words that mean "change something". Everything else is refused by the bridge itself,
// so a mistake in the page can't write to a car.
const WRITE_WORDS=['SCHREIB','LOESCH','STEUER','PROGRAMM','FLASH','AUFTRAG','RESET','SETZEN','STELL','ABGLEICH','CODIER','ADAPT','START','STOP','SELBSTTEST','SLEEP','ENERGIESPAR','LERNEN','SPERREN','FREIGEBEN','AENDERN','WRITE','CLEAR','ENDE','INITIALISIER','NORMIER','KALIBR','TRANSPORT','VERRIEGEL','AUTHENT','ZUFALL','SPEICHER','EEPROM','MESSWERTBLOCK','ROUTINE','WECK','DIAGNOSE','GENERIC','SCHLUESSEL','EWS','EVENT','GEHEIM','PASSWOR','PIN_'];
// Short words are matched as whole parts of the name, so STATUS_STROM (current) is not caught by ROM.
const WRITE_PARTS=['RAM','ROM','KEY','SEED','ISN','SK','TEL','MODE','TEST','ROH','BLOCK','LESEN'];
// The only named reads besides STATUS_ jobs. Memory dumps, secret reads and "read" jobs that take
// an address (RAM_LESEN, ISN_LESEN, SPEICHER_LESEN ...) are deliberately not here.
const READ_EXACT=['IDENT','INFO','FS_LESEN','IS_LESEN','AIF_LESEN','C_FA_LESEN','FA_LESEN','C_FG_LESEN','C_ZCS_LESEN','ZCS_LESEN','FGNR_LESEN','SERIENNUMMER_LESEN','PRUEFSTEMPEL_LESEN','HARDWARE_REFERENZ_LESEN','DATEN_REFERENZ_LESEN','STATUS_FAHRGESTELLNUMMER','CBS_DATEN_LESEN'];
function jobClass(name){
  if(typeof name!=='string') return 'blocked';
  const n=name.trim().toUpperCase();
  if(!/^[A-Z][A-Z0-9_]{1,63}$/.test(n)) return 'blocked'; // also refuses BMW's internal jobs, which start with "_"
  if(READ_EXACT.includes(n)) return 'read';
  if(!/^STATUS_/.test(n)) return 'blocked';
  if(WRITE_WORDS.some(w=>n.includes(w))) return 'blocked';
  if(n.split('_').some(p=>WRITE_PARTS.includes(p))) return 'blocked';
  return 'read';
}
// Module file names: letters, digits, underscore. Never a path.
const okEcu=name=>typeof name==='string'&&/^[A-Za-z0-9_]{1,32}$/.test(name);

// ---- the modules each car is asked for
// `try` lists BMW group-file names, first match in the laptop's folder wins.
// These are the usual names; which ones exist depends on the package BJ has.
const MODULES={
  e46:[{id:'dme',name:'Engine computer',try:['D_MOTOR']},{id:'egs',name:'Automatic gearbox',try:['D_EGS']},{id:'abs',name:'ABS and stability',try:['D_ABS','D_DSC','D_ASC']},{id:'kombi',name:'Instrument cluster',try:['D_KOMBI']},{id:'ews',name:'Immobiliser',try:['D_EWS']},{id:'zke',name:'Body module',try:['D_ZKE_GM']},{id:'airbag',name:'Airbag',try:['D_AIRBAG','D_SIM']},{id:'klima',name:'Climate control',try:['D_KLIMA']},{id:'cvm',name:'Soft top module',try:['D_009C']}],
  // E90 names seen in EdiabasLib's E90 sample pages and vehicle detection (d_cas, d_motor, d_dsc, d_sim, d_klima, d_kbm, d_kombi, d_lm, FRM_87). D_RDC and D_EGS are guesses.
  e90:[{id:'dme',name:'Engine computer',try:['D_MOTOR']},{id:'egs',name:'Automatic gearbox',try:['D_EGS']},{id:'cas',name:'Car access (keys, vehicle order)',try:['D_CAS']},{id:'kombi',name:'Instrument cluster',try:['D_KOMBI']},{id:'frm',name:'Footwell module (lights)',try:['D_LM','FRM_87']},{id:'dsc',name:'Stability control',try:['D_DSC']},{id:'rdc',name:'Tire pressure module',try:['D_RDC']},{id:'jbe',name:'Body module (junction box)',try:['D_KBM']},{id:'airbag',name:'Airbag',try:['D_SIM']},{id:'klima',name:'Climate control',try:['D_KLIMA']},{id:'ekp',name:'Fuel pump control',try:['D_EKP']}],
  f30:[], // needs the ENET cable and newer module files; not set up
  e36:[{id:'dme',name:'Engine computer',try:['D_MOTOR']},{id:'abs',name:'ABS',try:['D_ABS','D_ASC']},{id:'kombi',name:'Instrument cluster',try:['D_KOMBI']},{id:'ews',name:'Immobiliser',try:['D_EWS']},{id:'airbag',name:'Airbag',try:['D_AIRBAG']}]
};
// Pick the file to use for each module from what is in the folder.
function planModules(carId,files){
  const have=new Map((files||[]).map(f=>[f.replace(/\.(grp|prg)$/i,'').toUpperCase(),f]));
  return (MODULES[carId]||[]).map(m=>{ const hit=m.try.find(t=>have.has(t)); return {id:m.id,name:m.name,ecu:hit||null,tried:m.try}; });
}

// ---- reading results
// A result set is a list of {name,value,unit}. Set 0 is the engine's own header.
const field=(set,name)=>{ const r=(set||[]).find(x=>x&&String(x.name).toUpperCase()===name); return r?r.value:undefined; };
const text=v=>v==null?'':String(v).trim();
function jobStatus(sets){ for(let i=(sets||[]).length-1;i>=0;i--){ const s=field(sets[i],'JOB_STATUS'); if(s!=null) return text(s).toUpperCase(); } return ''; }
function variant(sets){ return text(field((sets||[])[0],'VARIANTE')); }
const hex=(n,w)=>(Number(n)>>>0).toString(16).toUpperCase().padStart(w,'0');
// Standard code from the module's own P-code field, if it gave one.
function pcode(set){
  const s=text(field(set,'F_PCODE_STRING')); if(/^[PCBU][0-3][0-9A-F]{3}$/i.test(s)) return s.toUpperCase();
  const n=Number(field(set,'F_PCODE')); if(!Number.isInteger(n)||n<=0||n>0xFFFF) return null;
  return 'PCBU'[n>>14]+hex(n&0x3FFF,4);
}
// One fault per result set that carries a fault location number.
function parseFaults(sets){
  const out=[];
  for(const set of (sets||[]).slice(1)){
    const nr=field(set,'F_ORT_NR'); if(nr==null||nr==='') continue;
    const num=Number(nr), kinds=[];
    for(const r of set){ if(/^F_ART\d+_TEXT$/i.test(r.name)&&text(r.value)&&text(r.value)!=='--') kinds.push(text(r.value)); }
    const extra=[];
    for(const r of set){ const m=/^F_UW(\d+)_TEXT$/i.exec(r.name); if(!m||!text(r.value)) continue; const val=field(set,`F_UW${m[1]}_WERT`); if(val==null) continue; extra.push({name:text(r.value),value:typeof val==='number'?+val.toFixed(2):text(val),unit:text(field(set,`F_UW${m[1]}_EINH`))}); }
    const count=Number(field(set,'F_HFK'));
    out.push({nr:Number.isFinite(num)?num:null,code:Number.isFinite(num)?hex(num,4):text(nr),text:text(field(set,'F_ORT_TEXT'))||'No text in the module file',present:text(field(set,'F_VORHANDEN_TEXT')),warn:text(field(set,'F_WARNUNG_TEXT')),kinds,count:Number.isFinite(count)&&count>=0?count:null,pcode:pcode(set),extra});
  }
  return out;
}
// What changed between two reads of the same module, by fault location.
function compareFaults(prev,cur){ const a=new Set((prev||[]).map(f=>f.code)), b=new Set((cur||[]).map(f=>f.code)); return {added:[...b].filter(c=>!a.has(c)),gone:[...a].filter(c=>!b.has(c)),still:[...b].filter(c=>a.has(c))}; }
// Values worth showing from a read job: skip the engine's header and status lines.
function liveValues(sets){
  const out=[];
  (sets||[]).slice(1).forEach(set=>{ for(const r of set){ const n=String(r.name).toUpperCase(); if(n==='JOB_STATUS'||n.startsWith('_')) continue; out.push({name:r.name,value:typeof r.value==='number'?(Number.isInteger(r.value)?r.value:+r.value.toFixed(3)):text(r.value),unit:text(r.unit)}); } });
  return out;
}
// ---- vehicle order (the list of factory options the car is coded to)
// Option codes sit after a "$" in the order string, like $2VB.
function orderOptions(sets){
  const strings=[]; (sets||[]).slice(1).forEach(set=>{ for(const r of set){ if(typeof r.value==='string'&&/\$[0-9A-Z]{3}/.test(r.value)) strings.push(r.value.trim()); } });
  const opts=[...new Set(strings.flatMap(s=>(s.match(/\$[0-9A-Z]{3}/g)||[]).map(o=>o.slice(1))))];
  return {raw:strings,options:opts};
}
const hasOption=(order,code)=>order.options.includes(String(code).replace(/^\$/,'').toUpperCase());
// Jobs in a module that read the vehicle order.
const orderJobs=jobs=>(jobs||[]).map(j=>String(j.name).toUpperCase()).filter(n=>/(^|_)FA_LESEN$/.test(n)&&jobClass(n)==='read');
// Faults as plain text, for pasting into a note or to Claude.
function faultsText(read){ return (read.modules||[]).map(m=>`${m.name} (${m.variant||m.ecu||'no file'}): `+(m.state!=='ok'?m.note||m.state:m.faults.length?'\n'+m.faults.map(f=>`  ${f.code}${f.pcode?' '+f.pcode:''} ${f.text}${f.present?' ['+f.present+']':''}${f.count!=null?' x'+f.count:''}`).join('\n'):'no faults')).join('\n'); }

const CAR={APP_NAME,jobClass,okEcu,MODULES,planModules,field,jobStatus,variant,parseFaults,compareFaults,liveValues,orderOptions,hasOption,orderJobs,faultsText};
if(typeof module!=='undefined') module.exports=CAR;
