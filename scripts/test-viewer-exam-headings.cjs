// Exercise the real modal rendering path for a whole exam and a single question.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const nodes = { 'exam-modal-title': {}, 'exam-modal-body': { addEventListener(){}, querySelectorAll(){return [];} } };
const env = { document:{addEventListener(){}, createElement(){return {style:{},remove(){}};}, body:{appendChild(){}}}, Difficulty:{BAND_LABEL:{}},
  UI:{el:id=>nodes[id], $all:()=>[], escapeHtml:String}, localStorage:{getItem(){return null;},setItem(){}} };
env.window = env;
vm.createContext(env);
const read = f => fs.readFileSync(path.join(root,'assets/js',f+'.js'),'utf8');
for (const f of ['store','markup']) vm.runInContext(read(f),env);
vm.runInContext(read('viewer').replace('document.addEventListener("DOMContentLoaded", init);', 'window.showExam = renderExamData; window.matchesQuestionLabel = matchesQuestionLabel;'),env);
function headings(name,year,schedule,numbers,labels=[],single=null) {
  const exam={id:1,year,university_name:name,schedule,questions:numbers.map((n,i)=>({question_number:n,label:labels[i]||'',problem_text:'{{問題}}\nQuestion '+n}))};
  env.showExam({exam},single);
  const html=nodes['exam-modal-body'].innerHTML;
  const heads=Array.from(html.matchAll(/<div class="modal-qhead">([^<]+)<\/div>/g),m=>m[1]);
  assert.equal((html.match(/<div class="exam-section">/g)||[]).length,single==null?numbers.length:1);
  return heads;
}
assert.deepEqual(headings('例',2024,'前期',[1,2]),['大問1','大問2']);
assert.deepEqual(headings('獨協医科',2025,'前期',[1,2,3,4,5,6]),['大問1A','大問1B','大問2A','大問2B','大問3','大問4']);
assert.deepEqual(headings('獨協医科',2026,'後期',[2,3,4]),['大問2A','大問3','大問4']);
assert.deepEqual(headings('獨協医科',2025,'前期',[1,2],['原本記号']),['大問原本記号','大問1B']);
assert.deepEqual(headings('例',2024,'前期',[1,2]),['大問1','大問2']);
assert.deepEqual(headings('獨協医科',2024,'1日目',[1,2],[],2),[]);
assert.match(nodes['exam-modal-title'].textContent,/大問1B$/);
env.showExam({exam:{id:1,year:2025,university_name:'例',schedule:'前期',questions:[
  {question_number:1,problem_text:'{{問題}}\nRead.\n{{全訳}}\nTranslation\n{{解答}}\nAnswer',commentary_text:'Explanation'}
]}},null);
assert.match(nodes['exam-modal-body'].innerHTML,/Read\.[\s\S]*Answer[\s\S]*Explanation[\s\S]*Translation/);
assert.deepEqual(headings('杏林',2026,'前期',[3,4,5],['','4A','4B']),['大問3','大問4A','大問4B']);
assert.deepEqual(headings('杏林',2012,'前期',[1,2,3],['1A','1B','']),['大問1A','大問1B','大問3']);
assert.deepEqual(headings('杏林',2026,'前期',[4,5],['4A','4B'],5),[]);
assert.match(nodes['exam-modal-title'].textContent,/大問4B$/);
const row=(n,label)=>({university_name:'杏林',question_number:n,label});
const matches=env.matchesQuestionLabel;
assert.equal(matches(row(4,'4A'),'4'),true);
assert.equal(matches(row(5,'4B'),'4'),true);
assert.equal(matches(row(5,'4B'),'4B'),true);
assert.equal(matches(row(5,'4B'),'4A'),false);
assert.equal(matches(row(5,'4B'),'5'),false);
assert.equal(matches(row(2,'1B'),'1'),true);
assert.equal(matches(row(3,''),'3'),true);
assert.equal(matches({university_name:'獨協医科',year:2025,schedule:'前期',question_number:2},'1'),true);
console.log('PASS: headings, fallback labels, explicit labels, single question and Kyorin search');
