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
