const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const ctx={document:{addEventListener(){}},Difficulty:{BAND_LABEL:{}},UI:{el:()=>null,escapeHtml:String},localStorage:{getItem:()=>null}};
ctx.window=ctx;vm.createContext(ctx);
for(const f of ['store.js','markup-20261115asterisk.js','viewer.js']){
 let s=fs.readFileSync(path.join(root,'assets/js',f),'utf8');
 if(f==='viewer.js') s=s.replace('document.addEventListener("DOMContentLoaded", init);','window.qa={buildPrintHtml,renderOptimizedAnswers,renumberPrintSections};');
 vm.runInContext(s,ctx,{filename:f});
}
const M=ctx.Markup;
const c=n=>'[question level="2" badge="mark"]'+n+'[/question]';
const src='[question]問9[/question]\n'+c(1)+' first\n'+c(12)+' second';
const out=M.render(src).html;
assert.match(out,/question-subgroup-level-2/);
assert.match(out,/question-badge question-level-2 question-badge-mark">１<.*question-badge question-level-2 question-badge-mark">12</s);
assert.doesNotMatch(out,/class="mark-number"/);
assert.equal(M.normalizeTags(c(1)),'[question-mark]{{{1}}}[/question-mark]');
assert.doesNotMatch(M.strip(src),/mark|question|12/);
for(const bad of ['[question badge="mark"]1[/question]','[question level="3" badge="mark"]1[/question]',c('A'),c(1234)]) assert.doesNotMatch(M.render(bad).html,/class="[^"]*question-badge-mark/);
const compact=ctx.qa.renderOptimizedAnswers(src,{});
assert.match(compact,/print-answer-group.*question-badge-mark.*first.*question-badge-mark.*second/s);
const outline=ctx.qa.buildPrintHtml({questions:[{question_number:1,problem_text:'{{設問}}\n'+src,answer_text:src}]},{side:'answer',optimizeAnswers:true,renumber:true});
assert.match(outline,/question-badge-mark">１<.*question-badge-mark">12</s);
const secs=ctx.qa.renumberPrintSections([{type:'設問',text:src+'\n[mark label="42" /] actual'},{type:'解答',text:src}]);
assert.match(secs[0].text,/\[question-mark\]\{\{\{12\}\}\}\[\/question-mark\]/);
console.log('child mark look preserves hierarchy, number, and compact answers');
if(process.argv.includes('--browser'))(async()=>{
 const {chromium}=require('../panel/node_modules/playwright');const css=fs.readFileSync(path.join(root,'assets/css/main-20261118squareimages.css'),'utf8');
 const b=await chromium.launch();try{const page=await b.newPage();for(const medium of ['screen','print']){
  await page.emulateMedia({media:medium});
  await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+M.render('[mark label="1" /] '+c(1)).html+'</div></div>');
  const sample=await page.locator('.exam-doc').evaluate(root=>[root.querySelector('.mark-number'),root.querySelector('.question-badge-mark')].map(e=>{
    const s=getComputedStyle(e),f=getComputedStyle(e,'::before'),r=e.getBoundingClientRect();
    return [s.fontSize,r.width,r.height,f.borderTopStyle,f.borderTopWidth,f.transform];
  }));
  assert.deepEqual(sample[0],sample[1],medium+' badge geometry');
 }}finally{await b.close();}console.log('child badge matches mark frame on screen and print');
})().catch(err=>{console.error(err);process.exitCode=1;});
