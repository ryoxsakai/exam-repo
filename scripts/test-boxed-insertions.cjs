// Synthetic regression test; this file does not contain live exam text.
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const context = { document:{addEventListener(){}}, Difficulty:{BAND_LABEL:{}}, UI:{el:()=>null,escapeHtml:String}, localStorage:{getItem(){return null},setItem(){}} };
context.window = context;
vm.createContext(context);
for (const file of ['store','markup']) vm.runInContext(read('assets/js/'+file+'.js'),context);
vm.runInContext(read('assets/js/viewer.js').replace('document.addEventListener("DOMContentLoaded", init);','window.boxedTest={renderDisplayContent,buildPrintHtml};'),context);
const M = context.Markup, api=context.boxedTest;
const input = '{{問14}}\n[boxed]\n__Text with <literal> and &.__\n[/boxed]\nParagraph ((d))\n[boxed]\n((A)) Second candidate.\nA second line.\n[/boxed]';
for (const body of [M.render(input).html, api.renderDisplayContent('設問', input,{optimizeChoices:true,answerLines:'print'})]) {
  assert.equal((body.match(/class="exam-boxed-passage"/g)||[]).length,2);
  assert.match(body, /question-block-header[\s\S]*exam-boxed-passage/);
  assert.match(body, /&lt;literal&gt; and &amp;/);
  assert.match(body, /choice-inline[\s\S]*Second candidate\.<br>A second line\./);
  assert.doesNotMatch(body, /\[\/?boxed\]/);
  assert.match(body, /<u[^>]*>Text with/);
}
assert.match(M.render('[boxed]\n[L]\nA candidate.\n[/boxed]').html, /para-badge">L<\/span><br>A candidate/);
for(const malformed of ['[boxed]\nStill visible','[boxed]\n\n[/boxed]','Outside [boxed] phrase [/boxed]',':::注釈\n[boxed]\nA note\n[/boxed]\n:::']) {
  const result = M.render(malformed).html;
  assert.doesNotMatch(result, /exam-boxed-passage/);
  assert.match(result, /\[boxed\]/);
}
assert.equal(M.strip(input).match(/boxed/g),null);
assert.match(M.strip(input),/Second candidate/);
for(const p of ['assets/css/main.css','assets/css/main-20261118squareimages.css']) {
  const css=read(p);
  assert.match(css,/\.exam-boxed-passage\s*\{[^}]*border:\s*1px solid[^}]*break-inside:\s*avoid/);
  assert.match(css,/@media print\s*\{\s*\.exam-boxed-passage\s*\{\s*border-color:\s*#000/);
}
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
console.log('boxed insertion: display, print renderer, wrapping, markup and literal safety verified');
