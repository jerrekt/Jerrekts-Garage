// node tools/file_scan_test.js   Filing a scan: right fields, no duplicates, nothing private gets through.
const A=require('assert').strict, {clean,file}=require('./file_scan.js');
const scan=()=>({car:'e90',date:'2026-12-27',time:'11:32',port:'COM4',modules:[{address:'72',name:'footwell module',answered:true,raw:'9D F1',codes:[{code:'A8AB',status:'64',state:'stored and there right now',light:false,meaning:'low beam, right'},{code:'A8B6',status:'24',state:'stored, not there right now',light:false,meaning:null}]},{address:'60',name:'instrument cluster',answered:false,codes:[]}]});
const c=clean(scan()); A(!/COM4|9D F1/.test(JSON.stringify(c)));
const d={updated:'2026-12-24',codes:[{code:'P0128',meaning:'kept'}]}, l={visits:[{date:null,raw:'old',jobs:[]}]};
const md=file(c,d,l,'A note.'), before=JSON.stringify([d,l]); file(c,d,l,null); A.equal(JSON.stringify([d,l]),before,'filing twice changes nothing');
A.equal(d.codes.length,3); A.equal(d.codes[0].meaning,'kept'); A.equal(d.scans.length,1); A.equal(d.scans[0].result,'2 codes from 1 of 2 modules, 1 there right now'); A.equal(l.visits.length,2); A(l.visits[1].raw.endsWith('A note.')); A(/No list from: instrument cluster/.test(md));
// a later read: a code that is gone leaves, a note stays, an older read is refused
{ d.codes.find(o=>o.code==='A8AB').note='LED bulb'; const s=scan(); s.time='12:00'; s.modules[0].codes.pop(); file(clean(s),d,l,null); A.deepEqual(d.codes.map(o=>o.code),['P0128','A8AB']); A(/LED bulb/.test(d.codes[1].check_first)); A.equal(d.scans.length,2); A.throws(()=>file(c,d,l,null),/newer read/); }
for(const f of [s=>{s.car='x5';},s=>{s.date='today';},s=>{s.modules[0].name='C:\\Users\\x';},s=>{s.modules[0].codes[0].meaning='AAAAAAAAAAAAAAAAA';},s=>{s.modules[0].codes[0].meaning='<b>x</b>';},s=>{s.modules[0].codes[0].code='zz';}]){ const s=scan(); f(s); A.throws(()=>clean(s),/Scan file/); }
console.log('FILE SCAN ALL PASS');
