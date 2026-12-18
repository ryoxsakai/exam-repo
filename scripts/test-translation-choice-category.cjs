// Exercise the actual D1 query against an in-memory SQLite database.
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
async function test() {
  const source = readFileSync("worker/translation-choice-category.ts", "utf8")
    .replace(/^import .*\n/, "const safeRefreshUniversityIndex = (env, id) => env.refreshed.push(id);\n");
  const { migrateTranslationChoices } = await import("data:text/javascript;base64," +
    Buffer.from(stripTypeScriptTypes(source)).toString("base64"));
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE universities(id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE exams(id INTEGER PRIMARY KEY, university_id INTEGER, schedule TEXT);
    CREATE TABLE questions(id INTEGER PRIMARY KEY, exam_id INTEGER, question_number INTEGER, category TEXT, problem_text TEXT, answer_text TEXT, updated_at TEXT);
    INSERT INTO universities VALUES(1, '東邦'), (2, '他大学');
    INSERT INTO exams VALUES(55,1,'前期'),(56,1,'前期'),(53,1,'前期'),(9,1,'前期'),(1018,1,'前期'),(579,1,'前期'),(1019,2,'前期');
  `);
  const head = "{{リード文}}\n\n下線部を英訳する場合、最も適切な英文を一つ選べ。\n\n{{本文}}\n\n日本文";
  const put = db.prepare("INSERT INTO questions VALUES(?,?,?,?,?,?,?)");
  for (const [i, exam] of [55,56,53,9,1018].entries()) put.run(i+1, exam,6, exam===9?"長文":"英作文",head,"a","before");
  put.run(6,579,6,"文法",head,"a","before");
  put.run(7,1018,5,"英作文","和文を英語で書きなさい。","A sentence.","before");
  put.run(8,1019,6,"英作文",head,"a","before");
  put.run(9,53,4,"英作文",head,"a","before");
  // A different task under a known ID is not edited if its instruction no longer matches.
  const snap = db.prepare("SELECT * FROM questions ORDER BY id").all();
  let writes = 0;
  const D1 = { prepare(sql) {
    return { bind(...args) {
      return { all: async () => ({results:db.prepare(sql).all(...args)}),
        run: async () => { writes++; return {meta:db.prepare(sql).run(...args)}; } };
    } };
  }, batch: xs => Promise.all(xs.map(x => x.run())) };
  const env = {DB:D1, refreshed:[]};
  await Promise.all([migrateTranslationChoices(env),migrateTranslationChoices(env)]);
  const post = db.prepare("SELECT * FROM questions ORDER BY id").all();
  assert.equal(writes,5);
  assert.deepEqual(env.refreshed,[1]);
  post.forEach((row,i) => {
    if (i<5) { assert.equal(row.category,"英訳選択"); assert.notEqual(row.updated_at,"before"); }
    else { assert.equal(row.category,snap[i].category); assert.equal(row.updated_at,"before"); }
    assert.equal(row.problem_text,snap[i].problem_text);
    assert.equal(row.answer_text,snap[i].answer_text);
  });
  await migrateTranslationChoices({DB:{...D1},refreshed:[]});
  assert.equal(writes,5);
  db.close();
  console.log("PASS: bounded Toho translation choice migration; all other questions and their text untouched");
}
test().catch(e=>{ console.error(e); process.exitCode=1; });
