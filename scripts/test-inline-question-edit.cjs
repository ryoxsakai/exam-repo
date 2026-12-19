const assert=require('node:assert/strict');
const { inlineQuestionEdit }=require('../worker/inline-question-edit.ts');
const Markup=require('../assets/js/markup.js');
const {DatabaseSync}=require('node:sqlite');
const endpoint='https://exam.lrnr.jp/api/exams/5/questions/1/inline-edit';
const sql=new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE questions (id INTEGER PRIMARY KEY,exam_id INTEGER,question_number INTEGER,
  problem_text TEXT,answer_text TEXT,commentary_text TEXT,updated_at TEXT);`);
const original='{{リード文}}\r\n\r\nLead\r\n\r\n{{本文}}\r\nText\r\n[annotation]\r\n{{偽の見出し}}\r\n[/annotation]\r\n{{設問}}\r\nQ\r\n{{解答}}\r\nA\r\n{{全訳}}\r\n訳\r\n';
sql.prepare('INSERT INTO questions VALUES(7,5,1,?,?,?,NULL)').run(original,'A','Explanation');
let beforeWrite,refreshes=0;
const db={prepare(text){return {bind(...args){return {
  async first(){return sql.prepare(text).get(...args)||null;},
  async run(){if(beforeWrite){const f=beforeWrite;beforeWrite=null;f();}return {meta:{changes:Number(sql.prepare(text).run(...args).changes)}};}
};}};}};
const row=()=>sql.prepare('SELECT * FROM questions').get();
const req=(data,origin='https://exam.lrnr.jp')=>new Request(endpoint,data ? {method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)} : {});
const role=role=>({role});
const call=(request,user=role('admin'))=>inlineQuestionEdit(request,db,user,5,1,async()=>{refreshes++});
const fetchPart=async label=>(await (await call(req())).json()).parts.find(p=>p.label===label);
const save=(p,text,origin)=>call(req({id:p.id,revision:p.revision,text},origin));
(async()=>{
  assert.equal((await call(req(),null)).status,401);
  for (const user of [role('editor'),role('viewer'),role('ADMIN')]){
    assert.equal((await call(req(),user)).status,403);
    assert.equal((await call(req({id:'section-1',revision:'',text:'no'}),user)).status,403);
  }
  const raw=Markup.sectionRanges(original), visual=Markup.parseSections(original);
  assert.deepEqual(raw.map(range=>range.type),visual.map(p=>p.type));
  const source=await fetchPart('本文');
  assert.match(source.text,/偽の見出し/);
  assert.equal((await save(source,'New','https://another.example')).status,403);
  assert.equal((await save(source,'{{解説}}\nSurprise')).status,400);
  assert.equal((await save(source,'[underlined]unclosed')).status,400);
  assert.equal((await save(source,'\n'+source.text+'\n')).status,200);
  assert.equal(row().problem_text,original);
  assert.equal(refreshes,0);
  beforeWrite=()=>sql.prepare("UPDATE questions SET problem_text = replace(problem_text,'Lead','Other lead') WHERE id=7").run();
  assert.equal((await save(source,source.text.replace('Text','New [underlined]Text[/underlined]'))).status,200);
  assert.equal(row().problem_text,original.replace('Lead','Other lead').replace('Text','New [underlined]Text[/underlined]'));
  assert.equal(refreshes,1);
  assert.equal((await save(source,'Stale')).status,409);
  const answer=await fetchPart('解答');
  beforeWrite=()=>sql.prepare("UPDATE questions SET answer_text='Dot newer dedicated' WHERE id=7").run();
  assert.equal((await save(answer,'B')).status,409);
  assert.equal(row().answer_text,'Dot newer dedicated');
  assert.equal((await save(await fetchPart('解答'),'B')).status,409,'Divergent mirror is blocked');
  sql.prepare("UPDATE questions SET answer_text='A' WHERE id=7").run();
  assert.equal((await save(await fetchPart('解答'),'B')).status,200);
  assert.equal(row().answer_text,'B');
  assert.match(row().problem_text,/\{\{解答\}\}\r\nB\r\n/);
  const before=row().problem_text;
  assert.equal((await save(await fetchPart('解説'),'New explanation')).status,200);
  assert.equal(row().commentary_text,'New explanation');
  assert.equal(row().problem_text,before);
  assert.equal((await save(await fetchPart('全訳'),'新訳')).status,200);
  assert.equal(row().problem_text,before.replace('}\r\n訳','}\r\n新訳'));
  console.log('Inline editor: roles, origins, safe rendering grammar, atomic retries, stale conflicts and mirror sync passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
