const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const ctx={document:{addEventListener(){}},Difficulty:{BAND_LABEL:{}},UI:{el:()=>null,escapeHtml:String},localStorage:{getItem:()=>null}};
ctx.window=ctx;vm.createContext(ctx);
for(const f of ['store.js','markup-20261115asterisk.js','viewer.js']){
 let s=fs.readFileSync(path.join(root,'assets/js',f),'utf8');
 if(f==='viewer.js') s=s.replace('document.addEventListener("DOMContentLoaded", init);','window.qa={buildPrintHtml,renderOptimizedAnswers,renderDisplayContent,renumberPrintSections};');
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
const pair=(n,a)=>c(n)+' '+a;
const rowA=[pair(1,'((1))'),pair(2,'((2))'),pair(3,'((4))'),pair(4,'((1))'),pair(5,'((2))'),pair(6,'((3))')].join('　');
const rowB=[pair(7,'[circled label="2" /]'),pair(8,'[circled label="4" /]')].join('　');
const sameLine='{{問1}} '+rowA;
const answer='{{問1}}\n'+rowA+'　\n{{問2}}\n'+rowB;
const containers=h=>[...h.matchAll(/class="exam-inline-child-answer">/g)].length;
for (const optimizeAnswers of [true,false]) {
 const view=ctx.qa.renderDisplayContent('解答',answer,{optimizeAnswers});
 assert.equal(containers(view),8,'each mark-style child and response form one cell');
 assert.equal(containers(ctx.qa.renderDisplayContent('解答',sameLine,{optimizeAnswers})),6);
 assert.match(view,/question-badge-mark">７<.*>②<.*question-badge-mark">８<.*>④</s);
 assert.equal(containers(ctx.qa.renderDisplayContent('解答','{{問1}}\n'+pair(1,'((1))')+'　'+pair(3,'((3))'),{optimizeAnswers})),0);
 assert.equal(containers(ctx.qa.renderDisplayContent('解答','{{問1}}\n'+pair(1,'A longer answer.')+'　'+pair(2,'((3))'),{optimizeAnswers})),0);
 assert.equal(containers(ctx.qa.renderDisplayContent('解答','{{問1}} [question-inverse]1[/question-inverse] pass　[question-inverse]2[/question-inverse] suggesting',{optimizeAnswers})),2);
 for (const renumber of [true,false]) {
  const print=ctx.qa.buildPrintHtml({questions:[{question_number:1,problem_text:'{{設問}}\nExample',answer_text:answer}]},{side:'answer',optimizeAnswers,renumber});
  assert.equal(containers(print),8,'the print path uses the same eight cells');
 }
}
const three=(i,n,key)=>'[question level="2" badge="plain"]('+i+')[/question] [mark label="'+n+'" /] '+key;
const triad=Array.from({length:10},(_,i)=>three(i+1,40+i,i%2?'[circled label="1" /]':'((4))')).join('　');
for(const optimizeAnswers of [true,false]) {
 const h=ctx.qa.renderDisplayContent('解答',triad,{optimizeAnswers});
 assert.equal(containers(h),10);
 assert.match(h,/\(１\)<\/span><span class="mark-number">40<.*>④<.*\(10\)<\/span><span class="mark-number">49<.*>①</s);
 assert.equal(containers(ctx.qa.renderDisplayContent('解説',triad,{optimizeAnswers})),0);
 assert.equal(containers(ctx.qa.renderDisplayContent('解答',three(1,40,'((4))')+'　'+three(2,41,'ordinary prose'),{optimizeAnswers})),0);
 assert.equal(containers(ctx.qa.renderDisplayContent('解答',three(1,40,'((4))')+'　'+three(3,42,'((1))'),{optimizeAnswers})),0);
 for(const renumber of [true,false]){
  const p=ctx.qa.buildPrintHtml({questions:[{question_number:4,problem_text:'{{設問}}\nExample',answer_text:triad}]},{side:'answer',optimizeAnswers,renumber});
  assert.equal(containers(p),10);
 }
}
const paragraph=(label,mode,indent)=>'[paragraph label="'+label+'"'+(mode?' mode="'+mode+'"':'')+
 (indent?' indent="'+indent+'"':'')+' /] A paragraph with words.';
const para=paragraph('1','bracket','')+'\n'+paragraph('23','bracket','true')+'\n'+paragraph('Ⅳ','bracket','false')+'\n'+paragraph('2','','');
const paraHtml=M.render(para).html;
assert.match(paraHtml,/paragraph-no-hang.{0,160}class="para-label-bracket">\[１\]</s);
assert.match(paraHtml,/class="blk labelled-paragraph".{0,120}class="para-label-bracket">\[23\]</s);
assert.match(paraHtml,/class="para-label-bracket">\[Ⅳ\]</s);
assert.match(paraHtml,/class="para-badge">２</);
assert.equal(M.render(paragraph('1','boxed','')).html,M.render(paragraph('1','','')).html);
assert.doesNotMatch(M.render('[1] Legacy.').html,/para-label-bracket/);
assert.equal(M.strip(paragraph('1','bracket','')).trim(),'A paragraph with words.');
for(const markup of ['[paragraph mode="bracket" /]', '[paragraph type="sec" label="1" mode="bracket" /]', '[paragraph label="1" mode="wrong" /]']){
 assert.ok(M.render(markup+' Test.').warnings.length,markup);
}
for(const renumber of [false,true]){
 const h=ctx.qa.buildPrintHtml({questions:[{question_number:1,problem_text:'{{本文}}\n'+para}]},{renumber});
 assert.equal((h.match(/class="para-label-bracket"/g)||[]).length,3);
}
const numberedHeading='[paragraph type="sec" label="2" /] [heading]MEDICINE MEETS THE ALGORITHM[/heading]\nThis is the following paragraph.';
const headingCheck=h=>{
 assert.match(h,/<span class="blk sec-paragraph paragraph-no-hang body-title" role="heading" aria-level="4"><strong class="sec-paragraph-label">sec ２<\/strong><b>MEDICINE MEETS THE ALGORITHM<\/b><\/span><span class="blk(?: indent)?">This is the following paragraph\.<\/span>/);
 assert.doesNotMatch(h,/\[\/?heading\]/);
};
headingCheck(M.render(numberedHeading,{paraNum:true}).html);
assert.doesNotMatch(M.strip(numberedHeading),/\[\/?heading\]/);
assert.doesNotMatch(M.render('[paragraph type="sec" label="2" /] An ordinary paragraph.').html,/role="heading"|body-title/);
assert.doesNotMatch(M.render('[paragraph type="sec" label="2" /] This contains [heading]a fragment[/heading].').html,/role="heading"|body-title/);
assert.match(M.render(numberedHeading.replace('label="2" /]', 'label="2" indent="true" /]')).html,/class="blk sec-paragraph body-title"/);
for(const renumber of [false,true]) headingCheck(ctx.qa.buildPrintHtml({questions:[{question_number:1,problem_text:'{{本文}}\n'+numberedHeading}]},{renumber}));
console.log('child mark look preserves hierarchy, number, and compact answers');
if(process.argv.includes('--browser'))(async()=>{
 const {chromium}=require('../panel/node_modules/playwright');const css=fs.readFileSync(path.join(root,'assets/css/main-20261118squareimages.css'),'utf8');
 const printCss=fs.readFileSync(path.join(root,'assets/css/print-choices.css'),'utf8');
 const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});try{const page=await b.newPage();for(const medium of ['screen','print']){
  await page.emulateMedia({media:medium});
  await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+M.render('[mark label="1" /] '+c(1)).html+'</div></div>');
  const sample=await page.locator('.exam-doc').evaluate(root=>[root.querySelector('.mark-number'),root.querySelector('.question-badge-mark')].map(e=>{
    const s=getComputedStyle(e),f=getComputedStyle(e,'::before'),r=e.getBoundingClientRect();
    return [s.fontSize,r.width,r.height,f.borderTopStyle,f.borderTopWidth,f.transform];
  }));
  assert.deepEqual(sample[0],sample[1],medium+' badge geometry');
  await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+paraHtml+'</div></div>');
  const paragraphLayout=await page.locator('.para-label-bracket, .para-badge').evaluateAll(items=>items.map(el=>({
    content:el.textContent, font:getComputedStyle(el).fontFamily, width:el.getBoundingClientRect().width, border:getComputedStyle(el).borderTopStyle,
    padding:parseFloat(getComputedStyle(el.closest('.labelled-paragraph')).paddingLeft)
  })));
  assert.deepEqual(paragraphLayout.map(x=>x.content),['[１]','[23]','[Ⅳ]','２']);
  assert.ok(paragraphLayout.slice(0,3).every(x=>x.font.replace(/["']/g,'').startsWith('Kosugi,')));
  assert.ok(paragraphLayout.every(x=>x.width>0));
  assert.deepEqual(paragraphLayout.map(x=>x.border),['none','none','none','solid']);
  assert.equal(paragraphLayout[0].padding,0);
  assert.ok(paragraphLayout[1].padding>0);
  assert.equal(paragraphLayout[2].padding,0);
  const spacingCases=[paragraph('1','bracket',''),paragraph('12','',''),'[paragraph type="sec" label="1" /] Test.',
   paragraph('1','bracket','true'),paragraph('12','','true'),'[paragraph type="sec" label="1" indent="true" /] Test.',
   '[1] Legacy.','Inline [1] reference.','[paragraph /] No label.'].join('\n\n');
  await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+M.render(spacingCases,{paraNum:true}).html+'</div></div>');
  const layout=await page.locator('.exam-doc .blk').evaluateAll(blocks=>blocks.map(block=>{
    const label=block.firstElementChild, b=getComputedStyle(block), s=label&&getComputedStyle(label);
    return {padding:parseFloat(b.paddingLeft)/parseFloat(b.fontSize), indent:parseFloat(b.textIndent)/parseFloat(b.fontSize),
      margin:s?parseFloat(s.marginInlineEnd)/parseFloat(s.fontSize):0,labelStyle:s?.fontStyle,bodyStyle:b.fontStyle};
  }));
  const close=(value,expected)=>assert.ok(Math.abs(value-expected)<.02,medium+': '+value+' != '+expected);
  for(const [i,gap] of [1.3,.65,1.3].entries()){close(layout[i].margin,gap);close(layout[i].padding,0);}
  for(const [i,width] of [3.3,2.19,5.05].entries()){close(layout[i+3].padding,width);close(layout[i+3].indent,-width);}
  assert.deepEqual([layout[2].labelStyle,layout[5].labelStyle],['italic','italic']);
  assert.ok(layout.every(row=>row.bodyStyle==='normal'));
  assert.equal(layout[0].labelStyle,'normal');
  close(layout[6].margin,2);close(layout[7].margin,0);close(layout[8].padding,0);close(layout[8].indent,0);
  await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+M.render(numberedHeading,{paraNum:true}).html+'</div></div>');
  const hStyle=await page.locator('[role=heading]').evaluate(h=>{
    const sec=getComputedStyle(h.querySelector('strong')), title=getComputedStyle(h.querySelector('b')), next=getComputedStyle(h.nextElementSibling);
    return [sec.fontStyle,Number(title.fontWeight),Number(next.fontWeight),next.fontStyle];
  });
  assert.equal(hStyle[0],'italic'); assert.ok(hStyle[1]>hStyle[2]); assert.equal(hStyle[3],'normal');
  const doc=ctx.qa.renderDisplayContent('解答',answer,{optimizeAnswers:true});
  for(const width of [320,640]) {
   await page.setViewportSize({width,height:800});
   await page.setContent('<style>'+css+printCss+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc no-indent">'+doc+'</div></div>');
   const gaps=await page.locator('.exam-inline-child-answer').evaluateAll(cells=>cells.map(cell=>{
    const badge=cell.firstElementChild.getBoundingClientRect();
    const response=cell.querySelector('.choice-inline').getBoundingClientRect();
    return response.left-badge.right;
   }));
   assert.equal(gaps.length,8);
   assert.ok(Math.min(...gaps)>0 && Math.max(...gaps)-Math.min(...gaps)<.1,medium+' '+width+'px fixed mark/response gap including after wrapping: '+gaps.join(', '));
   const grouped=ctx.qa.renderDisplayContent('解答',triad,{optimizeAnswers:true});
   await page.setContent('<style>'+css+printCss+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc no-indent">'+grouped+'</div></div>');
   const rows=await page.locator('.exam-inline-child-answer').evaluateAll(cells=>cells.map(cell=>{
    const r=cell.getBoundingClientRect(), choice=cell.querySelector('.choice-inline').getBoundingClientRect();
    const label=cell.querySelector('.question-badge').getBoundingClientRect(), mark=cell.querySelector('.mark-number').getBoundingClientRect();
    return {top:r.top, fit:r.width>0 && label.left>=r.left && label.right<mark.left && mark.right<choice.left && choice.right<=r.right+.1 && label.top>=r.top && mark.top>=r.top && choice.top>=r.top && choice.bottom<=r.bottom+.1};
   }));
   assert.equal(rows.length,10);
   assert.ok(rows.every(row=>row.fit) && new Set(rows.map(row=>row.top)).size>1,medium+' '+width+'px wraps only between complete child/mark/choice cells');
  }
 }}finally{await b.close();}console.log('child badge matches mark frame on screen and print');
})().catch(err=>{console.error(err);process.exitCode=1;});
