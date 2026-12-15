// Synthetic fixtures only. No live exam writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const M = require('../assets/js/markup.js');
const read = p => fs.readFileSync(require('node:path').join(__dirname, '..', p), 'utf8');
const examples = [
  ['[bold][underlined]abc[/underlined][/bold]', '**__abc__**'],
  ['[underlined label="(1)" style="double"]word[/underlined]', '(1)==word=='],
  ['[underlined style="wavy"]word[/underlined]', '~~word~~'],
  ['c[underlined]o[/underlined]st', 'c__o__st'],
  ['[highlight color="blue"]語[/highlight]', '::語:::blue'],
  ['[italic]one[/italic] x[superscript]2[/superscript]', '||||one|||| x^^2^^'],
  ['[paragraph]1[/paragraph] [blank]A[/blank] [[2]] [blank /]', '[1] [[A]] [[2]] [[　]]'],
  ['[blank size="wide" /]', '[[-- --]]'],
  ['[blank size="full"]A[/blank]', '[[=A=]]'],
  ['[blank][circled]e[/circled][/blank]', '[[((e))]]'],
  ['[question]問1[/question] A\n[question level="2"](1)[/question] B\n[question level="3"](a)[/question] C\n[choice]1[/choice] one', '{{問1}} A\n{{{(1)}}} B\n{{{{(a)}}}} C\n((1)) one'],
  ['[note id="a" headword="capillary" meaning="毛細血管"]capillaries[/note]\n[notes ref="a" /]', '##a@capillaries|capillary::毛細血管##\n##->a##'],
  ['[annotation]\n[bold]literal[/bold]\n[/annotation]', ':::注釈\n[bold]literal[/bold]\n:::'],
  ['[source]Journal[/source]\n[divider /]\n[no-indent /]One[break /]Two', '!!!!Journal!!!!\n----\n@@One<br>Two'],
  ['[boxed]\n[bold]word[/bold]\n[/boxed]', '[boxed]\n**word**\n[/boxed]'],
  ['[image src="/api/image/a.png" alt="図" size="medium" /]', '![図](/api/image/a.png){size=medium}'],
  ['[answer-lines rows="7" /]\n[answer-box min="80" max="100" /]', '[answer-lines::7]\n[answer-box::80-100]']
];
for (const [tags, old] of examples) {
  const result = M.render(tags, {answerLines:'print'});
  assert.deepEqual(result.warnings, [], tags);
  assert.equal(result.html, M.render(old, {answerLines:'print'}).html, tags);
  assert.equal(M.strip(tags), M.strip(old), tags);
}
assert.match(M.render('H[subscript]2[/subscript]O').html, /H<sub>2<\/sub>O/);
assert.match(M.render('[circled]a[/circled] word').html, /choice-inline/);
assert.match(M.render('[image src="/a.png" width="85%" /]').html, /width:85%/);
assert.match(M.render('[underlined label="①"]abc[/underlined]').html, /underline-marker">①/);
for (const [label, glyph] of [
  ['ア', '㋐'], ['イ', '㋑'], ['ウ', '㋒'], ['A', 'Ⓐ'], ['B', 'Ⓑ'], ['C', 'Ⓒ'],
  ['a', 'ⓐ'], ['Ａ', 'Ⓐ'], ['0', '⓪'], ['1', '①'], ['１０', '⑩'], ['50', '㊿']
]) {
  const tag = `[underlined label="${label}" label-shape="circle"]word[/underlined]`;
  const legacy = `[underlined label="${glyph}"]word[/underlined]`;
  const result = M.render(tag);
  assert.deepEqual(result.warnings, [], tag);
  assert.equal(result.html, M.render(legacy).html, tag);
  assert.ok(result.html.includes(`<sub class="underline-marker">${glyph}</sub>&#8288;<u>word</u>`), tag);
  assert.equal(M.strip(tag), 'word', tag);
}
const doubled = '[underlined label=“ア” label-shape=“circle” style="double"]word[/underlined]';
assert.equal(M.render(doubled).html, M.render('[underlined label="㋐" style="double"]word[/underlined]').html);
assert.ok(M.render('[underlined label="A"]word[/underlined]').html.includes('underline-marker">A</sub>'));
for (const bad of ['label-shape="square" label="A"', 'label-shape="circle"',
  'label="ABC" label-shape="circle"', 'label="アイ" label-shape="circle"', 'label="51" label-shape="circle"',
  'label="A" label-shape="circle" label-shape="circle"']) {
  assert.ok(M.render(`[underlined ${bad}]word[/underlined]`).warnings.some(w => w.code === 'invalid_tag'), bad);
}
assert.equal(M.normalizeTags('`[bold]text[/bold]`'), '`[bold]text[/bold]`');
assert.equal(M.normalizeTags('[[blank]]'), '[[blank]]');
for (const bad of ['[bold]x', '[bold][italic]x[/bold][/italic]', '[answer-box max="401" /]', '[image src="javascript:alert" /]', '[underlined style="wrong"]x[/underlined]']) {
  assert.ok(M.render(bad).warnings.some(w => w.code === 'invalid_tag'), bad);
}
const text = '{{本文}}\n[blank]66[/blank]\n{{設問}}\n[question]問7[/question] [[66]]\n[answer-lines rows="2" /]';
const sections = M.parseSections(text);
assert.deepEqual(sections.map(x=>x.type), ['本文','設問']);
assert.equal(sections[0].text, '[blank]66[/blank]');
const ctx = {Markup:M,Difficulty:{BAND_LABEL:{}},document:{addEventListener(){}},UI:{el:()=>null,escapeHtml:String},localStorage:{getItem(){return null},setItem(){}}};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/store.js'),ctx);
vm.runInContext(read('assets/js/viewer.js').replace('document.addEventListener("DOMContentLoaded", init);','window.printTest={buildPrintHtml};'),ctx);
const print = problem_text => ctx.printTest.buildPrintHtml({questions:[{question_number:1,problem_text}]},{renumber:true});
assert.equal(print(text), print('{{本文}}\n[[66]]\n{{設問}}\n{{問7}} [[66]]\n[answer-lines::2]'));
console.log('PASS: mixed tags, rendering, print renumbering, validation and corpus');
