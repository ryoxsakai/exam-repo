// Synthetic fixtures only: no production writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { buildSync } = require('../panel/node_modules/esbuild');
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-sections-'));
  try {
    const out = path.join(tmp, 'mcp.mjs');
    buildSync({ stdin: { contents: fs.readFileSync('worker/mcp.ts', 'utf8') +
      '\nexport {extractMarkedSection, replaceMarkedSection, assertAuditTargetConsistent, callTool};',
      resolveDir: path.resolve('worker'), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out });
    const { extractMarkedSection, replaceMarkedSection, assertAuditTargetConsistent, callTool } = await import(pathToFileURL(out));
    const sandbox = {window:{}};
    vm.runInNewContext(fs.readFileSync('assets/js/markup.js','utf8'), sandbox);
    for (const newline of ['\n', '\r\n']) {
      for (const badge of ['{{問1}}', '{{問12}}', '{{1}}', '{{A}}', '{{{(1)}}}']) {
        const translation = [badge, '訳一', '{{問2}}', '訳二',
          ':::注釈', '{{解説}}', '注の中', ':::'].join(newline);
        const original = ['{{本文}}', 'Original.', '{{全訳}}', translation, '{{解説}}', 'Keep commentary.'].join(newline);
        assert.equal(extractMarkedSection(original, '全訳'), translation);
        const rendered = sandbox.window.Markup.parseSections(original).find(s => s.type === '全訳');
        assert.equal(rendered.text, translation);
        const replaced = replaceMarkedSection(original, '全訳', '新訳');
        assert.equal(extractMarkedSection(replaced, '全訳'), '新訳');
        assert.ok(replaced.startsWith('{{本文}}' + newline + 'Original.'));
        assert.ok(replaced.endsWith('{{解説}}' + newline + 'Keep commentary.'));
        assert.ok(!replaced.includes('訳二'));
        assert.equal(original.includes('訳二'), true);
        assertAuditTargetConsistent({target_field:'translation_text', original_storage_text:original, original_target_text:translation});
        assert.throws(() => assertAuditTargetConsistent({target_field:'translation_text', original_storage_text:original, original_target_text:''}), /run audit_question_for_correction again/);
      }
    }
    assert.equal(extractMarkedSection('{{全訳}}\n{{問1}}\n末尾', '全訳'), '{{問1}}\n末尾');
    assert.equal(extractMarkedSection('本文のみ', '全訳'), '');
    assertAuditTargetConsistent({target_field:'problem_text', original_storage_text:'本文', original_target_text:'本文'});
    const source = fs.readFileSync('worker/mcp.ts','utf8');
    for (const action of ['prepare_question_correction', 'apply_audited_correction', 'add_question_image']) {
      const start = source.indexOf('if (name === "' + action + '")');
      const end = source.indexOf('\n  if (name === ', start + 1);
      assert.match(source.slice(start, end < 0 ? undefined : end), /assertAuditTargetConsistent\(audit\)/, action);
    }
    // Use the actual timestamp trigger. D1 can report all changed rows, including
    // the trigger's update, while SQLite changes() counts only the direct write.
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    try {
      const schema = fs.readFileSync('schema.sql', 'utf8');
      db.exec('CREATE TABLE universities(id INTEGER PRIMARY KEY, name, reading, abbreviation, hidden); CREATE TABLE exams(id INTEGER PRIMARY KEY, university_id INTEGER, year, schedule);');
      db.exec(schema.match(/CREATE TABLE IF NOT EXISTS questions \([\s\S]*?\);/)[0]);
      db.exec(schema.match(/CREATE TRIGGER IF NOT EXISTS questions_updated_at[\s\S]*?END;/)[0]);
      db.exec("INSERT INTO universities VALUES(1,'synthetic','','',0); INSERT INTO exams VALUES(1,1,2026,'test'); INSERT INTO questions(exam_id,question_number,problem_text) VALUES(1,1,'old')");
      const totals = [];
      let race = false;
      const total = () => db.prepare('SELECT total_changes() AS n').get().n;
      let indexed = 0;
      const env = { IMAGES: { async put() { indexed++; } }, DB: {
        prepare(sql) {
          let args = [];
          const run = () => {
            const prev = total();
            const results = db.prepare(sql).all(...args);
            const changes = total() - prev;
            if (/^UPDATE questions SET/.test(sql)) totals.push(changes);
            return {results, meta:{changes}};
          };
          return {bind(...a) { args = a; return this; }, run, sql,
            first: () => db.prepare(sql).get(...args), all: run};
        },
        async batch(statements) {
          if (race && /^UPDATE questions SET/.test(statements[0].sql)) {
            db.exec("UPDATE questions SET problem_text='other' WHERE id=1");
          }
          db.exec('BEGIN');
          try {
            const result = statements.map(s => s.run());
            db.exec('COMMIT');
            return result;
          } catch (e) { db.exec('ROLLBACK'); throw e; }
        }
      }};
      const digest = s => require('node:crypto').createHash('sha256').update(s).digest('base64url');
      const apply = args => callTool('apply_audited_correction',args,env,{client_id:'test'});
      const input = {audit_id:'first',proposal_hash:digest('new'),confirm:true};
      // Initialize tables via the same code path; a missing audit is refused.
      await assert.rejects(apply(input), /Audit not found/);
      const seed = (id,prev,next) => db.prepare(`INSERT INTO mcp_question_audits
        (id,client_id,question_id,exam_id,question_number,target_field,storage_field,
        reason,issue_codes,original_target_text,original_storage_text,original_storage_hash,
        proposed_target_text,proposed_storage_text,proposal_hash,status,expires_at)
        VALUES(?,'test',1,1,1,'problem_text','problem_text','fixture','[]',?,?,?,?,?,?,'prepared',?)`)
        .run(id,prev,prev,digest(prev),next,next,digest(next),Date.now()+60000);
      seed('first','old','new');
      await assert.rejects(apply({...input,confirm:false}), /confirm/);
      await assert.rejects(apply({...input,proposal_hash:digest('other')}), /proposal_hash/);
      const saved = await apply(input);
      assert.equal(saved.success,true);
      assert.equal(saved.index_updated,true);
      assert.equal(indexed,1);
      assert.deepEqual(totals,[2]);
      assert.equal(db.prepare('SELECT problem_text FROM questions').get().problem_text,'new');
      assert.equal(db.prepare('SELECT id FROM mcp_question_changes').get().id,saved.change_id);
      await assert.rejects(apply(input), /already been used/);
      seed('next','new','second');
      race = true;
      await assert.rejects(apply({...input,audit_id:'next',proposal_hash:digest('second')}), /no longer matched/);
      assert.equal(db.prepare('SELECT problem_text FROM questions').get().problem_text,'other');
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mcp_question_changes').get().n,1);
      assert.equal(indexed,1);
      assert.equal(db.prepare("SELECT status FROM mcp_question_audits WHERE id='next'").get().status,'prepared');
    } finally { db.close(); }
    console.log('MCP section extraction, replacement, display parity and stale-audit guards passed');
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
})().catch(error => {console.error(error); process.exitCode=1;});
