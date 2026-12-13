const assert = require('node:assert/strict');
const m = require('../assets/js/markup.js');
for (const [tag, previous] of [
  ['[choice label="a" /] alpha', '[choice]a[/choice] alpha'],
  ['[choice label=“b”/] beta', '((b)) beta'],
  ['[choice label="あ"/] alpha', '[choice]あ[/choice] alpha'],
  ['次の[circled label=“a”/]〜[circled label="d" /]を選べ。', '次の[circled]a[/circled]〜[circled]d[/circled]を選べ。'],
  ['[blank][circled label="e" /][/blank]', '[[((e))]]'],
  ['[choice label="a" /] first　[choice label="b" /] second', '((a)) first　((b)) second'],
]) {
  assert.equal(m.normalizeTags(tag), m.normalizeTags(previous));
  for (const opts of [{}, {lead:true}, {answerLines:'print'}]) {
    const actual = m.render(tag, opts);
    assert.deepEqual(actual.warnings, []);
    assert.equal(actual.html, m.render(previous, opts).html);
  }
  assert.equal(m.strip(tag), m.strip(previous));
}
for (const bad of ['[choice /]', '[choice label="" /]', '[choice label="a"]x[/choice]', '[circled label="a" label="b" /]', '[circled label="[1]" /]'])
  assert(m.render(bad).warnings.some(w => w.code === 'invalid_tag'), bad);
assert.equal(m.normalizeTags('`[choice label="a" /]`'), '`[choice label="a" /]`');
console.log("PASS self-closing choice and circled label compatibility");
