const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ctx = {
  document:{addEventListener() {}}, Difficulty:{BAND_LABEL:{}},
  UI:{el:()=>null,escapeHtml:String}, localStorage:{getItem:()=>null}
};
ctx.window = ctx;
vm.createContext(ctx);
for (const name of ['store.js','markup-20261115asterisk.js','viewer.js']) {
  let source = fs.readFileSync(path.join(root,'assets/js',name),'utf8');
  if (name === 'viewer.js') source = source.replace('document.addEventListener("DOMContentLoaded", init);',
    'window.qa={renderOptimizedAnswers,buildPrintHtml};');
  vm.runInContext(source,ctx,{filename:name});
}
const writing = '[question badge="plain"][1][/question] ' + '読みやすい日本語の訳文をここに記載する。'.repeat(4) +
  '\n{{[2]}}{{解答例}}' + 'This model answer is deliberately long enough to need an independent row. '.repeat(2);
const compact = [1,2,3].map((n,i) => '[question badge="plain"]'+n+'[/question] [circled label="'+ 'dbc'[i]+'" /]').join('\n');
const mixed = compact+'\n'+writing;
const groups = html => [...html.matchAll(/<div class="print-answer-group">([\s\S]*?)(?=<div class="print-answer-group">|$)/g)]
  .map(m=>[...m[1].matchAll(/class="print-answer-item([^"]*)"/g)].map(x=>x[1]));
const result = ctx.qa.renderOptimizedAnswers(mixed,{});
assert.deepEqual(groups(result),[['','',''],[' print-answer-long'],[' print-answer-long']]);
assert.match(result,/１<\/span><div class="print-answer-text">[\s\S]*ⓓ[\s\S]*２[\s\S]*ⓑ[\s\S]*３[\s\S]*ⓒ[\s\S]*\[１\][\s\S]*\[２\]/);
const exam={questions:[{question_number:1,problem_text:'{{本文}}\nText.',answer_text:mixed}]};
assert.deepEqual(groups(ctx.qa.buildPrintHtml(exam,{side:'answer',optimizeAnswers:true})),[['','',''],[' print-answer-long'],[' print-answer-long']]);
assert.deepEqual(groups(ctx.qa.renderOptimizedAnswers('{{1}} a\n{{2}} b inside [3] same line',{})),[['','']]);
console.log('compact answers and bracketed writing rows: OK');


// All semantic question labels, including kana/roman/parenthesized and all
// supported badge styles, use the same length- and hierarchy-aware layout.
const kanaAnswers=['ア','イ','ウ','エ','オ','カ','キ','ク','ケ','コ']
  .map((label,i) => '[question badge="plain"]('+label+')[/question] [circled label="'+[3,2,2,1,3,3,2,4,2,4][i]+'" /]').join('\n');
const plain=html=>html.replace(/<[^>]*>|&#8288;|[\s\u2060]/g,'');
const M=ctx.Markup;
const ka=ctx.qa.renderOptimizedAnswers(kanaAnswers,{});
assert.deepEqual(groups(ka),[Array(10).fill('')]);
assert.equal(plain(ka),plain(M.render(kanaAnswers).html));
const printFixture={questions:[{question_number:1,problem_text:'{{本文}}\nText.',answer_text:kanaAnswers}]};
assert.deepEqual(groups(ctx.qa.buildPrintHtml(printFixture,{side:'answer',optimizeAnswers:true})),[Array(10).fill('')]);
assert.deepEqual(groups(ctx.qa.buildPrintHtml(printFixture,{side:'answer',optimizeAnswers:false})),[]);
const allLabels=['(a)','（1）','[II]','Ⅲ','ア','A2','(10)','2.','㋑','（ⅳ）','(キ)'];
const all=allLabels.map((label,i) => '[question'+(i===4?' badge="outline"':'')+']'+label+'[/question] [circled label="1" /]').join('\n');
const allHtml=ctx.qa.renderOptimizedAnswers(all,{});
assert.deepEqual(groups(allHtml),[Array(allLabels.length).fill('')]);
assert.equal(plain(allHtml),plain(M.render(all).html));
assert.match(allHtml,/question-badge-outline/);
const nested=[
  '[question]問1[/question]',
  '[question level="2" badge="outline"]A[/question]',
  '[question level="3"](i)[/question] yes',
  '[question level="3"](ii)[/question] no',
  '[question level="2" style="inverse"]1[/question] [circled label="a" /]',
  '[question level="2" badge="mark"]2[/question] [circled label="b" /]',
  '[question]問2[/question] '+('長い和訳の説明文である。'.repeat(4)),
  '[question](c)[/question] [circled label="2" /]'
].join('\n');
const nestedHtml=ctx.qa.renderOptimizedAnswers(nested,{});
assert.match(nestedHtml,/question-subgroup-level-3/);
assert.match(nestedHtml,/question-badge-inverse/);
assert.match(nestedHtml,/question-badge-mark/);
assert.deepEqual(groups(nestedHtml),[['',''],['',''],[' print-answer-long'],['']]);
assert.equal(plain(nestedHtml),plain(M.render(nested).html));
const prose='(ア) one\n(イ) two';
assert.equal(ctx.qa.renderOptimizedAnswers(prose,{}),M.render(prose).html);
const ambiguous='[question]問1[/question]\n[question level="2"](a)[/question] yes\n[question level="2"](b)[/question] no\nUnlabelled explanation';
assert.equal(ctx.qa.renderOptimizedAnswers(ambiguous,{}),M.render(ambiguous).html);
console.log('all tagged labels and badge styles: OK');
