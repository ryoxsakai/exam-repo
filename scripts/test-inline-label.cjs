const assert = require('node:assert/strict');
const fs = require('node:fs');
const M = require('../assets/js/markup.js');

for (const [source, shown] of [['A','Ａ'], ['AB','ＡＢ'], ['a','ａ'], ['7','７'], ['12','12'], ['０８','08'], ['１０１','101']]) {
  const notation = '[label value="' + source + '" /]';
  for (const opts of [{}, {answerLines:'print'}, {commentary:true, answerLines:'print'}]) {
    const rendered = M.render(notation, opts);
    assert(rendered.html.includes('class="gothic-text exam-inline-label">' + shown + '</span>'));
    assert.deepEqual(rendered.warnings, []);
  }
  assert.equal(M.strip(notation), source.normalize('NFKC'));
  const canonical = M.normalizeTags(notation);
  assert.equal(M.normalizeTags(canonical), canonical);
  assert.equal(M.render(canonical).html, M.render(notation).html);
}
const table = '[table borders="none"]\n| | [label value="A" /] | [label value="B" /] |\n| :--- | :---: | :---: |\n| ((1)) | time | patient |\n[/table]';
for (const opts of [{}, {answerLines:'print'}]) {
  const {html,warnings} = M.render(table, opts);
  assert.deepEqual(warnings, []);
  assert(html.includes('exam-table-borders-none'));
  for (const l of ['Ａ','Ｂ']) assert(html.includes('<th style="text-align:center"><span class="gothic-text exam-inline-label">' + l + '</span></th>'));
  assert(html.includes('<td style="text-align:left"><span class="choice-inline choice-label-unicode"><span class="choice-label-text">①</span>'));
}
assert(M.render('[label value=“A” /](note)').html.includes('>Ａ</span>(note)'));
assert(!M.render('\x60[label value="A" /]\x60').html.includes('exam-inline-label'));
for (const malformed of ['[label value="A"]', '[label value="A"]text[/label]', '[label value="A" x="x" /]', '[label value="A1" /]', '[label value="ABCDE" /]', '[label value="<script>" /]']) {
  const r = M.render(malformed);
  assert(r.warnings.some(w => w.code === 'invalid_tag' && w.tag === 'label'));
  assert(!r.html.includes('class="gothic-text exam-inline-label"'));
  assert(!r.html.includes('<script>'));
}
assert(M.render('[gothic]A[/gothic]').html.includes('class="gothic-text">A</span>'));
assert(M.render('[blank mode="bracket" label="A" /]').html.includes('class="blank-value">Ａ</span>'));
assert(M.render('[mark label="12" /]').html.includes('class="mark-number">12</span>'));
assert(M.render('[circled label="1" /]').html.includes('>①</span>'));
assert.equal(fs.readFileSync('assets/js/markup.js','utf8'),fs.readFileSync('assets/js/markup-20261115asterisk.js','utf8'));
console.log('PASS inline label widths, table alignment, rendering paths and existing notation');
