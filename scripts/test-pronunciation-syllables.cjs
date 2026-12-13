const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const context = {document:{addEventListener(){}}, Difficulty:{BAND_LABEL:{}}, UI:{el:()=>null,escapeHtml:String}, localStorage:{getItem(){return null},setItem(){}}};
context.window = context;
vm.createContext(context);
for (const file of ['store','markup-20261115asterisk']) vm.runInContext(read('assets/js/'+file+'.js'), context);
vm.runInContext(read('assets/js/viewer.js').replace('document.addEventListener("DOMContentLoaded", init);', 'window.pronunciationTest={renderDisplayContent,printField};'), context);
const {Markup:m, pronunciationTest:api} = context;
const tag = '[pronunciation]\n[syllable label="1"]fa[/syllable]\n[syllable label=“2”]cil[/syllable]\n[syllable label="3"]i[/syllable]\n[syllable label="4"]ties[/syllable]\n[/pronunciation]';
const stem = '[mark label="15" /] <1>__facilities__ ';
const html = m.render(stem + tag).html;
assert.equal(m.normalizeTags(m.normalizeTags(stem+tag)),m.normalizeTags(stem+tag));
assert.equal(m.strip(stem+tag).trim(), 'facilities');
for (const rendered of [html, api.renderDisplayContent('設問', stem+tag, {optimizeChoices:true}), api.printField('設問', stem+tag, {optimizeChoices:true})]) {
  assert.match(rendered, /mark-number[^>]*>15<.*<u[^>]*>facilities<\/u>.*exam-pronunciation/s);
  assert.equal((rendered.match(/class="exam-pronunciation-dash">-/g)||[]).length,3);
  for (const [part,label] of [['fa','①'],['cil','②'],['i','③'],['ties','④']]) {
    assert.match(rendered, new RegExp('exam-pronunciation-unit"><span>'+part+'</span><span class="choice-inline [^"]+"><span class="choice-label-text">'+label));
  }
  assert.doesNotMatch(rendered,/\[\/?(?:pronunciation|syllable)\b|class="answer-choice"/);
}
for (const invalid of ['[pronunciation][/pronunciation]', '[pronunciation]\n[syllable]cil[/syllable]\n[/pronunciation]', '[pronunciation]\n[syllable label="2"]<b>ci</b>[/syllable]\n[/pronunciation]', '[pronunciation]\n[syllable label="2"]cil[/syllable]\nUnrelated sentence.', '[syllable label="2"]cil[/syllable]', '[pronunciation] stray [syllable label="2"]cil[/syllable][/pronunciation]']) {
  const {html,warnings} = m.render(invalid);
  assert.doesNotMatch(html,/class="exam-pronunciation/);
  assert.ok(warnings.length, invalid);
}
assert.doesNotMatch(m.render('`[pronunciation][syllable label="2"]cil[/syllable][/pronunciation]`').html,/class="exam-pronunciation/);
assert.match(m.render('((2)) regular choice').html,/class="answer-choice"/);
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
assert.equal(read('assets/css/main.css'),read('assets/css/main-20261118squareimages.css'));
console.log('pronunciation and syllable labels: screen, print field, legacy and malformed-input tests passed');
