import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { EXAM_SOURCE_TOOLS, getExamSource, registerExamSource, validateSourceLocator } from '../worker/exam-sources.ts';

function setup() {
  const conn = new DatabaseSync(':memory:');
  conn.exec(`
    CREATE TABLE universities (id INTEGER PRIMARY KEY, name TEXT NOT NULL, hidden INTEGER DEFAULT 0);
    CREATE TABLE exams (id INTEGER PRIMARY KEY, university_id INTEGER NOT NULL, year INTEGER NOT NULL, schedule TEXT NOT NULL);
    CREATE TABLE questions (id INTEGER PRIMARY KEY, exam_id INTEGER NOT NULL, question_number INTEGER NOT NULL, problem_text TEXT DEFAULT 'existing', answer_text TEXT DEFAULT 'answer');
    INSERT INTO universities(id,name,hidden) VALUES (1,'北里',0),(2,'北里別',0),(3,'非表示',1);
    INSERT INTO exams VALUES (251,1,2024,'前期'), (252,1,2024,'後期'), (253,2,2024,'前期'), (254,3,2024,'前期');
    INSERT INTO questions(exam_id,question_number) VALUES (251,1),(251,2),(251,3),(251,4),(251,5),(251,6),(251,7),(252,1),(253,1),(254,1);
  `);
  const db = { prepare(sql) {
    const st = conn.prepare(sql);
    let vals = [];
    return { bind(...args) { vals = args; return this; },
      async first() { return st.get(...vals) ?? null; },
      async all() { return { results: st.all(...vals) }; },
      async run() { return { meta: { changes: Number(st.run(...vals).changes) } }; } };
  }};
  return { db, conn };
}
const identity = { exam_id: 251, university_name: '北里', year: 2024, schedule: '前期' };
const fakeRegister = () => ({
  ...identity, source_id: 'private_scan_251', provider: 'onedrive', locator: 'drive-A:item123',
  document_role: 'combined', title: 'Private synthetic test original', page_count: 14,
  page_ranges: [{ question_number: 1, role: 'question', start_page: 2, end_page: 4 },
                { question_number: 1, role: 'answer', start_page: 10, end_page: 11 }],
  verification_note: 'Synthetic fixture: identity and two page ranges',
  expected_revision: 0, confirm: true
});
test('verified public PDF mappings use exact ID and physical page 2-7 and answer p1', async () => {
  const { db, conn } = setup();
  const result = await getExamSource(db, { exam_id: 251, question_number: 1 });
  assert.equal(result.status, 'registered_sources');
  assert.deepEqual({ ...result.exam }, { ...identity });
  assert.equal(result.sources.length, 2);
  const questions = result.sources.find(s => s.document_role === 'questions');
  assert.equal(questions.open.status, 'public_link');
  assert.equal(questions.open.page_urls[0].url.endsWith('#page=2'), true);
  assert.deepEqual(questions.page_ranges, [{ question_number: 1, role: 'question', start_page: 2, end_page: 7 }]);
  assert.equal(questions.link_access_checked_at_read, false);
  const answers = result.sources.find(s => s.document_role === 'answers');
  assert.deepEqual(answers.page_ranges, [{ question_number: 1, role: 'answer', start_page: 1, end_page: 1 }]);
  const unknown = await getExamSource(db, { exam_id: 251, question_number: 2 });
  assert.equal(unknown.sources.find(s => s.document_role === 'questions').page_mapping_status, 'not_mapped');
  assert.equal(unknown.sources.find(s => s.document_role === 'questions').open.page_urls.length, 0);
  assert.equal(conn.prepare('SELECT count(*) AS count FROM exam_original_sources').get().count, 0, 'read does not create source rows');
});
test('exact tuple lookup and ambiguity / identity guard', async () => {
  const { db } = setup();
  assert.equal((await getExamSource(db, {university_name:'北里',year:2024,schedule:'前期'})).exam.exam_id,251);
  assert.equal((await getExamSource(db, {exam_id:252})).status,'no_registered_source');
  assert.equal((await getExamSource(db, {exam_id:253})).status,'no_registered_source');
  await assert.rejects(() => getExamSource(db, { exam_id: 251, year:2024 }), /university_name/);
  await assert.rejects(() => getExamSource(db, { ...identity, schedule:'後期' }), /do not match/);
  await assert.rejects(() => getExamSource(db, { exam_id: 251, question_number: 77 }), /Question not found/);
  await assert.rejects(() => getExamSource(db, { exam_id: 254 }), /not found/);
  await assert.rejects(() => getExamSource(db, {university_name:'北',year:2024,schedule:'前期'}), /not found/);
});
test('private records register with revision & confirmation and are not public links', async () => {
  const { db, conn } = setup();
  const base = fakeRegister();
  await assert.rejects(() => registerExamSource(db, {...base, confirm:false}), /confirm/);
  await assert.rejects(() => registerExamSource(db, {...base, schedule:'後期'}), /do not match/);
  const created = await registerExamSource(db, base);
  assert.equal(created.success, true);
  assert.equal(created.revision,1);
  assert.equal(created.source.open.status,'requires_authorized_connector');
  assert.equal(created.source.open.url, undefined);
  assert.equal(created.source.open.locator,base.locator);
  assert.equal(created.source.verification_kind,'caller_confirmed');
  const res = await getExamSource(db, { exam_id:251, question_number:1 });
  assert.equal(res.sources.length,3);
  const rec = res.sources.find(s=>s.source_id===base.source_id);
  assert.deepEqual(rec.page_ranges,base.page_ranges);
  await assert.rejects(() => registerExamSource(db, base), /changed/);
  assert.equal((await registerExamSource(db, {...base, expected_revision:1, title:'Updated'})).revision,2);
  await assert.rejects(() => registerExamSource(db, {...base, expected_revision:1}), /changed/);
  assert.equal(conn.prepare('SELECT problem_text,answer_text FROM questions WHERE exam_id=251 AND question_number=1').get().problem_text,'existing');
  assert.equal(conn.prepare('SELECT problem_text,answer_text FROM questions WHERE exam_id=251 AND question_number=1').get().answer_text,'answer');
});
test('metadata locators distinguish private Google Drive, private R2, and public links', async () => {
  const { db } = setup(), base = fakeRegister();
  const one = await registerExamSource(db,{...base,source_id:'drive',provider:'google_drive',locator:'file-1234567890'});
  const two = await registerExamSource(db,{...base,source_id:'r2',provider:'private_r2',locator:'originals/251/scan.pdf'});
  assert.equal(one.source.open.status,'requires_authorized_connector');
  assert.equal(two.source.open.status,'provider_not_configured');
  assert.equal(two.source.open.url,undefined);
  assert.equal(validateSourceLocator('public_url','https://www.hyo-med.ac.jp/past.pdf?ver=3'),'https://www.hyo-med.ac.jp/past.pdf?ver=3');
  for (const url of ['http://example.org/a.pdf','https://user:pass@akamon.net/x.pdf','https://127.0.0.1/a.pdf','https://0x7f000001/a.pdf','https://localhost/a.pdf','https://test.local/a.pdf','https://foo.internal/a.pdf','https://drive.google.com/file/d/a','https://1drv.ms/b/a','https://onedrive.live.com/a','https://x.r2.dev/a.pdf','https://host.example.net/p.pdf?X-Amz-Signature=secret','https://host.example.net/p.pdf#page=3']) {
    assert.throws(() => validateSourceLocator('public_url',url), /Public source/);
  }
  for (const [provider,value] of [['private_r2','originals/../private.pdf'],['private_r2','https://x.r2.dev/a.pdf'],['onedrive','https://onedrive.live.com/a'],['onedrive','/Users/me/file.pdf'],['google_drive','https://drive.google.com/abc']]) {
    assert.throws(() => validateSourceLocator(provider,value), /Private source/);
  }
});
test('range validation rejects unknown questions, bounds, duplicates, roles, missing count and integer coercion', async () => {
  const { db } = setup(), base = fakeRegister();
  const r = base.page_ranges[0];
  const reject = (extra, pattern) => assert.rejects(() => registerExamSource(db,{...base,...extra}),pattern);
  await reject({page_count: undefined}, /page_count/);
  await reject({page_ranges:[{...r,question_number:99}]}, /not registered/);
  await reject({page_ranges:[{...r,end_page:15}]}, /end_page/);
  await reject({page_ranges:[{...r,start_page:5}]}, /not be before/);
  await reject({page_ranges:[{...r,start_page:'2'}]}, /start_page/);
  await reject({page_ranges:[r,r]}, /Duplicate/);
  await reject({document_role:'answers'}, /conflicts/);
  await reject({page_ranges:[{...r,role:'invalid'}]}, /Invalid page range role/);
  await reject({page_ranges:[{...r,extra:'bad'}]}, /Unknown page range/);
});
test('source map fails closed after exam identity is changed and does not show deleted majors', async () => {
  const { db,conn } = setup(), base = fakeRegister();
  await registerExamSource(db,base);
  conn.exec('DELETE FROM questions WHERE exam_id=251 AND question_number=1');
  const remaining = await getExamSource(db,{exam_id:251});
  assert.equal(remaining.sources.find(s=>s.source_id===base.source_id).page_ranges.length,0);
  conn.exec("UPDATE exams SET schedule='別日程' WHERE id=251");
  const stale = await getExamSource(db,{exam_id:251});
  assert.equal(stale.sources.length,0);
  assert.equal(stale.stale_or_invalid_records,1);
  await assert.rejects(() => registerExamSource(db,{...base,schedule:'別日程',expected_revision:1,page_ranges:[]}), /changed/);
});
test('module advertises both tools and actual MCP path gates private source reads on write scope', () => {
  const code = readFileSync(new URL('../worker/mcp.ts',import.meta.url),'utf8');
  assert.deepEqual(EXAM_SOURCE_TOOLS.map(s=>s.name), ['get_exam_source','register_exam_source']);
  assert.match(code,/name === "get_exam_source" \|\| name === "register_exam_source"[\s\S]{0,330}hasScope\(auth, MCP_WRITE_SCOPE\)/);
  assert.match(code,/\.\.\.EXAM_SOURCE_TOOLS/);
  assert.match(code,/MCP_WRITE_TOOL_NAMES = new Set\(\[[^\]]*"register_exam_source"\]/);
  assert.match(code,/name: `exam\.\$\{tool.name\}`/);
});
