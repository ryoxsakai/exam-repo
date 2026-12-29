const assert = require("node:assert/strict");
const variants = [
  require("../assets/js/markup.js"),
  require("../assets/js/markup-20261115asterisk.js")
];
const body = [
  '[choice label="A" /] alpha',
  '[choice label="B" /] bravo',
  '[choice label="C" /] charlie',
  '[choice label="D" /] delta',
  '[choice label="E" /] echo'
].join("\n");
const section = { section: "設問" };
for (const markup of variants) {
  const old = '[boxed]\n' + body + '\n[/boxed]';
  const ordinary = markup.render(old, section).html;
  assert.match(ordinary, /exam-boxed-passage exam-boxed-choices/);
  assert.doesNotMatch(ordinary, /data-choice-columns/);
  for (const columns of [1, 5, 8]) {
    const boxed = '[boxed columns="' + columns + '"]\n' + body + '\n[/boxed]';
    const warnings = [];
    const normalized = markup.normalizeTags(boxed, warnings);
    assert.deepEqual(warnings, []);
    assert.equal(markup.normalizeTags(normalized), normalized);
    const html = markup.render(boxed, section).html;
    assert.match(html, new RegExp('data-choice-columns="' + columns + '"'));
    assert.equal(html.replace(' data-choice-columns="' + columns + '"', ''), ordinary);
    assert.doesNotMatch(markup.strip(boxed), /\[\/?boxed/);
  }
  for (const boxed of [
    '[boxed columns="0"]\n' + body + '\n[/boxed]',
    '[boxed columns="9"]\n' + body + '\n[/boxed]',
    '[boxed columns="5" layout="document"]\n' + body + '\n[/boxed]',
    '[boxed columns="5"]\n' + body.replace('label="B"', 'label="A"') + '\n[/boxed]',
    '[boxed columns="5"]\n' + body.replace('[choice label="B" /] bravo', 'prose') + '\n[/boxed]',
    '[boxed columns="5"]\n[choice label="A" /] alpha\n[/boxed]'
  ]) {
    const warnings = [];
    markup.normalizeTags(boxed, warnings);
    assert.ok(warnings.length, 'an invalid choice bank must warn');
    assert.doesNotMatch(markup.render(boxed, section).html, /data-choice-columns/);
  }
  assert.match(markup.render('[boxed layout="document"]\nHello\n[/boxed]', {section:"本文"}).html, /exam-boxed-document/);
}
console.log("boxed choice columns: both grammars, legacy and invalid input passed");
