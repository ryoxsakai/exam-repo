// All API traffic uses synthetic read-only fixtures. No production data or account writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'../panel/node_modules/playwright');
const root=path.resolve(__dirname,'..'),origin='https://exam-answer-layout.test';
const exam={id:11,university_id:1,university_name:'合成大学',year:2026,schedule:'前期'};
const answer='{{7}} [[35]]((4))　[[36]]((5))\n\n{{8}} [[37]]((5))　[[38]]((3))\n\n{{9}} [[39]]((3))　[[40]]((1))\n\n{{10}} [[41]]((1))　[[42]]((2))';
const blankAnswer='[[1]]((5))　[[2]]((7))　[[3]]((8))　[[4]]((2))　[[5]]((1))　[[6]]((3))　[[7]]((1))　[[8]]((3))　[[9]]((2))　[[10]]((1))・((5))　[[11]]((4))　[[12]]((3))';
const questions=[
 {exam_id:11,question_number:1,category:'文法',problem_text:'{{本文}}\nSynthetic passage for the original question.\n{{設問}}\n{{問7}} Choose [[35]] [[36]].\n\n((1)) after\n\n((2)) her\n\n((3)) him\n\n((4)) I\n\n((5)) not\n\n((6)) to\n\n((7)) told\n\n{{問8}} Choose [[37]] [[38]].\n\n{{問9}} Choose [[39]] [[40]].\n\n{{問10}} Choose [[41]] [[42]].',answer_text:answer,commentary_text:'{{7}} The first explanation.\n\n\nThe second paragraph.\n{{8}} Another explanation.\n\n| Word | Meaning |\n| --- | --- |\n| after | 後 |'},
 {exam_id:11,question_number:2,category:'和訳',problem_text:'{{問題}}\n{{問1}} Translate.\n{{問2}} Translate.',answer_text:'{{1}} This is a long model answer with details that should be kept as one complete response and wrap neatly under its own question number.\n\n{{2}} The second long model answer also includes enough words to demonstrate the vertical layout and preserve the full meaning.'},
 {exam_id:11,question_number:3,category:'英作文',problem_text:'{{問題}}\nWrite an essay.',answer_text:'A plain model essay.\n\nIts paragraphs remain unchanged.'},
 {exam_id:11,question_number:4,category:'文法',problem_text:'{{問題}}\nChoose '+Array.from({length:12},(_,i)=>'[['+(i+1)+']]').join(' '),answer_text:blankAnswer}
];
const source=JSON.stringify(questions);
const hook='window.__answersTest={state,loadPrintPreview,renderPrintPreview,runPrint,printField,alignPrintQuestionBadges,layoutPrintAnswerGroups};';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PANEL_CHROMIUM?{executablePath:process.env.PANEL_CHROMIUM}:{})});
 try{await require('./test-booklet-ruled-lines.cjs')(browser);
 for(const width of [1280,390]){
  const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'});
  const errors=[];context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin)return route.fulfill({status:200,contentType:req.resourceType()==='stylesheet'?'text/css':'application/javascript',body:''});
   if(u.pathname.startsWith('/api/')){
    assert.equal(req.method(),'GET','Source data/settings must remain read-only');
    const data=u.pathname==='/api/exams'?{exams:[exam]}:u.pathname==='/api/exams/11'?{exam:{...exam,questions}}:u.pathname==='/api/exams/11/print-duration'?{exam_id:11,university_id:1,university_minutes:null,exam_minutes:null,effective_minutes:null,source:'unset'}:({'/api/config':{},'/api/universities':{universities:[]},'/api/search':{results:[]},'/api/wordlists':{stop:[],level:[],vocab:[]}})[u.pathname];
    assert.ok(data,'Unhandled fixture '+u.pathname);
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
   }
   const rel=u.pathname==='/'?'index.html':u.pathname.slice(1),file=path.resolve(root,rel);assert.ok(file.startsWith(root+path.sep));let body=fs.readFileSync(file);
   if(rel==='assets/js/viewer.js')body=body.toString().replace('document.addEventListener("DOMContentLoaded", init);',hook+'\ndocument.addEventListener("DOMContentLoaded", init);');
   return route.fulfill({status:200,contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream',body});
  });
  await context.addInitScript(origin=>{if(location.origin!==origin)return;localStorage.setItem('cf_worker_url',origin);localStorage.setItem('exam_lasttab_main','print');window.print=()=>window.__prints=(window.__prints||0)+1;},origin);
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const load=async()=>{await page.goto(origin,{waitUntil:'networkidle'});await page.waitForFunction(()=>window.__answersTest?.state.config!==null);await page.evaluate(exam=>{const t=__answersTest;t.state.printSel={kind:'exam',uni:exam.university_name,year:String(exam.year),sched:exam.schedule};t.loadPrintPreview();},exam);await page.waitForFunction(()=>__answersTest.state.printExam?.id===11);await page.locator('#pr-settings-open').click();};
  await load();
  const checkAnswerLabels=async()=>{
    const items=await page.evaluate(()=>{
      const text='[blank label=“A” mode=“answer”/] [circled label="1" /]\n[blank mode="answer"]ア[/blank] however';
      const doc=document.createElement('div');doc.className='print-doc';
      doc.innerHTML=__answersTest.printField('解答',text,{optimizeAnswers:true});
      document.body.appendChild(doc);
      try{return [...doc.querySelectorAll('.print-answer-item')].map(item=>{
        const label=item.querySelector('.blank-answer-label'),style=getComputedStyle(label);
        return [item.textContent.trim(),style.fontFamily.includes('Kosugi'),style.fontWeight,
          Math.round(100*parseFloat(style.fontSize)/parseFloat(getComputedStyle(label.parentNode).fontSize))];
      });}finally{doc.remove();}
    });
    assert.deepEqual(items,[['Ａ①',true,'700',90],['アhowever',true,'700',90]]);
  };
  await checkAnswerLabels();
  const aligned=await page.evaluate(width=>{
    const t=__answersTest, root=document.createElement('div');
    root.className='print-doc'; root.style.width=Math.min(width-40,760)+'px';
    const answer=[
      '[question]1[/question]',
      '[blank mode="answer" label="Ⅰ" /] [circled label="C" /]',
      '[blank mode="answer" label="Ⅱ" /] [circled label="A" /]',
      '[question]2[/question] yes',
      '[question]3[/question]',
      '[question level="2"]i[/question] on / upon',
      '[question level="2"]ii[/question] of',
      '[question]4[/question] 10―20, -3, word—word'
    ].join('\n');
    root.innerHTML=t.printField('解答',answer,{optimizeAnswers:true});
    document.body.appendChild(root);
    t.layoutPrintAnswerGroups(root);
    const groups=[...root.querySelectorAll('.print-answer-group')];
    const result=groups.map(g=>{const i=g.firstElementChild,r=i.getBoundingClientRect(),a=i.lastElementChild.getBoundingClientRect();return {columns:g.dataset.columns,x:r.x,answerX:a.x,overflow:i.scrollWidth>i.clientWidth+1};});
    const visible=root.textContent, hasNoSeparator=!root.querySelector('.blank-answer-separator');
    root.remove();
    const unoptimized=t.printField('解答',answer,{});
    return {result,visible,hasNoSeparator,unoptimizedNoSeparator:!unoptimized.includes('blank-answer-separator')};
  },width);
  assert.equal(aligned.result.length,4);
  assert.ok(aligned.result.every(r=>r.columns===aligned.result[0].columns&&!r.overflow));
  assert.ok(aligned.result.every(r=>Math.abs(r.x-aligned.result[0].x)<1&&Math.abs(r.answerX-aligned.result[0].answerX)<1));
  assert.ok(aligned.hasNoSeparator&&aligned.unoptimizedNoSeparator); assert.match(aligned.visible,/10[―—–−]+20, -3, word\s*[―—–−]+\s*word/);
  // A parent on the first child line and a multiline second child must hang
  // under the child/right answer track rather than drift left.
  for (const optimize of [true,false]) {
    const narrative=await page.evaluate(({width,optimize})=>{
      const t=__answersTest, root=document.createElement('div');
      root.className='print-doc';root.style.width=Math.min(760,width-40)+'px';
      const answer='{{1}} [question level="2"]a[/question] First child answer.\n\n[question level="2"]b[/question] First line of the second answer.\nSecond paragraph with sufficient length to wrap in a narrow column.\n\n{{2}} '+ 'Long answer which wraps in narrow areas. '.repeat(4)+'\n\n{{3}} '+ 'Another long answer which wraps in narrow areas. '.repeat(4)+'\n\n{{4}} [circled label="b" /]　{{5}} [circled label="b" /]・[circled label="d" /]';
      root.innerHTML=t.printField('解答',answer,{optimizeAnswers:optimize});
      document.body.appendChild(root);t.layoutPrintAnswerGroups(root);
      const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right};};
      const parent=rect(root.querySelector('.exam-answer-narrative-parent > .question-badge'));
      const labels=[...root.querySelectorAll('.exam-answer-narrative-child > .question-badge')].map(rect);
      const texts=[...root.querySelectorAll('.exam-answer-narrative-text')].map(rect);
      const paras=[...root.querySelectorAll('.exam-answer-narrative-text')].at(-1).querySelectorAll('.blk');
      const parasX=[...paras].map(rect);
      const q=[...root.querySelectorAll('.print-answer-item')].map(e=>({label:rect(e.firstElementChild),text:rect(e.lastElementChild)}));
      const content=root.textContent; root.remove();return {parent,labels,texts,parasX,q,content};
    },{width,optimize});
    const near=(a,b)=>Math.abs(a-b)<1;
    assert.ok(near(narrative.labels[0].x,narrative.labels[1].x));
    assert.ok(near(narrative.texts[0].x,narrative.texts[1].x)&&narrative.parasX.every(p=>near(p.x,narrative.texts[1].x)));
    assert.equal(narrative.q.length,4);
    assert.ok(narrative.q.slice(0,2).every(q=>near(q.label.x,narrative.parent.x)&&near(q.text.x,narrative.q[0].text.x)&&q.text.x>q.label.right));
    assert.ok(near(narrative.q[2].text.x-narrative.q[2].label.right,narrative.q[3].text.x-narrative.q[3].label.right));
    assert.ok(narrative.q[3].label.x>narrative.q[2].text.x);
    assert.ok(narrative.content.includes('Second paragraph with sufficient length'));
  }
  const spacing=await page.evaluate(()=>{
    const d=document.createElement('div');d.className='print-doc';
    d.innerHTML=__answersTest.printField('解答','{{1}}[E]-[B]-[D]-[C]',{optimizeAnswers:true});document.body.appendChild(d);
    const badges=[...d.querySelectorAll('.para-badge')];
    const result=badges.map(b=>getComputedStyle(b).marginRight);d.remove();return result;
  });
  assert.deepEqual(spacing,['0px','0px','0px','0px']);
  const mixed=await page.evaluate(()=>{
    const text='{{1}}((a))　{{2}} ア-((c)) イ-((b))　{{3}} I-((c)) II-((a))　{{4}} '+ '長い日本語の記述解答です。'.repeat(12)+'　{{5}} 全訳下線部参照。　{{6}} (1)-((a)) (2)-((b))';
    const d=document.createElement('div');d.innerHTML=__answersTest.printField('解答',text,{optimizeAnswers:true});
    return {labels:[...d.querySelectorAll('.print-answer-item > .question-badge')].map(e=>e.textContent),groups:[...d.querySelectorAll('.print-answer-group')].map(e=>e.children.length),long:d.querySelectorAll('.print-answer-long').length};
  });
  assert.deepEqual(mixed,{labels:['１','２','３','４','５','６'],groups:[3,1,2],long:1});
  const edgeCases=await page.evaluate(()=>{
   const t=__answersTest;
   const fallback=['{{1}}\n\n{{2}} B','{{見出し}}\nA paragraph.','{{1}} A\n{{補足}} More text'];
   const safe=fallback.every(text=>t.printField('解答',text,{optimizeAnswers:true})===t.printField('解答',text,{}));
   const multi=t.printField('解答','{{1}} First paragraph.\n\nSecond paragraph.\n\n{{2}} Another answer.',{optimizeAnswers:true});
   const short=t.printField('解答','{{1}} A\n\n{{2}} B\n\n{{3}} C\n\n{{4}} D',{optimizeAnswers:true});
   const div=document.createElement('div');div.innerHTML=short;
   const inline=document.createElement('div');inline.innerHTML=t.printField('解答','{{問1}}((d))　{{問2}}((a))　{{問3}}((b))',{optimizeAnswers:true});
   const reference=document.createElement('div');reference.innerHTML=t.printField('解答','{{問1}} The response refers to {{問2}} for justification.',{optimizeAnswers:true});
   return {safe,multi:multi.includes('print-answer-long')&&multi.includes('Second paragraph.'),short:div.querySelectorAll('.print-answer-item').length,inline:inline.querySelectorAll('.print-answer-item').length,reference:reference.querySelectorAll('.print-answer-item').length};
  });
  assert.deepEqual(edgeCases,{safe:true,multi:true,short:4,inline:3,reference:1});
  const blankCases=await page.evaluate(()=>{
    const t=__answersTest, parse=text=>{const d=document.createElement('div');d.innerHTML=t.printField('解答',text,{optimizeAnswers:true});return d;};
    const samples=['[[1]]((5))　[[2]]((7))','[[1]]((5)) [[2]]((7))','[[1]]((5))[[2]]((7))','[[1]]((5))\n\n[[2]]((7))','[[A]]((1))　[[B]]((2))','[[１]]((1))　[[２]]((2))'];
    const counts=samples.map(text=>parse(text).querySelectorAll('.print-answer-item > .blank-badge').length);
    const fallback=['[[1]]\n[[2]]((7))','[[1]]','[[]]((1))','[[--A--]] A'];
    const safe=fallback.every(text=>t.printField('解答',text,{optimizeAnswers:true})===t.printField('解答',text,{}));
    const nested=parse('{{1}} [[35]]((4))　[[36]]((5))');
    const prose=parse('[[1]] The response refers to [[2]] for justification.');
    return {counts,safe,nested:nested.querySelectorAll('.print-answer-item').length,nestedBlanks:nested.querySelectorAll('.print-answer-text .blank-badge').length,prose:prose.querySelectorAll('.print-answer-item').length};
  });
  assert.deepEqual(blankCases,{counts:[2,2,2,2,2,2],safe:true,nested:1,nestedBlanks:2,prose:1});
  const checkBlanks=async(root,forPrint=false)=>{
    const group=page.locator(root+' .print-answer-group').last();
    assert.equal(await group.locator('.print-answer-item > .blank-badge').count(),12);
    assert.deepEqual(await group.locator('.print-answer-item > .blank-badge').allTextContents(),Array.from({length:12},(_,i)=>i<9?String.fromCharCode(0xFF11+i):String(i+1)));
    assert.equal((await group.locator('.print-answer-text').nth(9).textContent()).trim(),'①・⑤');
    const geometry=await group.locator('.print-answer-item').evaluateAll(items=>items.map(item=>{
      const b=item.firstElementChild.getBoundingClientRect(),a=item.lastElementChild.getBoundingClientRect(),r=item.getBoundingClientRect();
      return {badgeWidth:b.width,badgeY:b.top,answerY:a.top,answerBottom:a.bottom,itemBottom:r.bottom,overflow:item.scrollWidth>item.clientWidth+1};
    }));
    assert.ok(geometry.every(g=>g.badgeWidth>0&&!g.overflow&&Math.abs(g.badgeY-g.answerY)<10&&g.answerBottom<=g.itemBottom+1),'Each number and answer stays together without overflow');
    assert.ok(Number(await group.getAttribute('data-columns'))>=(forPrint?2:1));
  };
  assert.equal(await page.locator('#pr-optimize-answers').isChecked(),false);assert.equal(await page.locator('#pr-compact-commentary').isChecked(),false);
  const plainLabels=async root=>{
    const labels=await page.locator(root+' .question-badge').evaluateAll(nodes=>nodes.map(b=>{
      const style=getComputedStyle(b);return {width:b.style.width,border:style.borderTopWidth,bg:style.backgroundImage,
        gap:parseFloat(style.marginRight),font:parseFloat(style.fontSize),weight:style.fontWeight,aligned:!!b.closest('.print-answer-group[data-answer-aligned]'),leading:b.matches('.question-block-header > .question-badge,.print-answer-item > .question-badge')};
    }));
    assert.ok(labels.length>1);
    labels.forEach(label=>{assert.equal(label.width,'');assert.equal(label.border,'0px');assert.equal(label.bg,'none');assert.equal(label.weight,'700');assert.ok(Math.abs(label.gap-(label.leading&&!label.aligned?label.font:0))<.1);});
  };
  const scopeCheck=await page.evaluate(()=>{
    const root=document.createElement('div');root.className='print-doc';
    root.innerHTML=['a','a','b',''].map((scope,i)=>'<div class="print-q"'+(scope?' data-print-badge-scope="'+scope+'"':'')+'>'+__answersTest.printField('設問',i===0?'{{問123}}':'{{問1}}',{})+'</div>').join('');
    document.body.appendChild(root);__answersTest.alignPrintQuestionBadges(root);
    const widths=[...root.querySelectorAll('.question-badge')].map(b=>b.getBoundingClientRect().width);
    root.querySelector('.print-q').remove();__answersTest.alignPrintQuestionBadges(root);
    const reduced=root.querySelector('.question-badge').getBoundingClientRect().width;
    root.remove();return {widths,reduced};
  });
  assert.ok(scopeCheck.widths[0]>scopeCheck.widths[1],"Long labels retain natural width");
  assert.ok(Math.abs(scopeCheck.widths[1]-scopeCheck.widths[2])<.1);
  assert.ok(Math.abs(scopeCheck.widths[1]-scopeCheck.widths[3])<.1);
  assert.ok(Math.abs(scopeCheck.reduced-scopeCheck.widths[1])<.1,"Removing another label cannot change this label width");
  await plainLabels('#print-preview');
  const baseline=await page.locator('#print-preview .print-part-a').innerHTML();
  const questionBaseline=await page.locator('#print-preview .print-part-q').innerHTML();
  await page.locator('#pr-optimize-answers').check();
  assert.equal(await page.locator('#print-preview .print-answer-group').count(),4);
  assert.equal(await page.locator('#print-preview .print-part-q').innerHTML(),questionBaseline);
  assert.equal(await page.locator('#print-preview .print-answer-item').count(),18);
  assert.equal(await page.locator('#print-preview .print-answer-group').nth(1).getAttribute('data-columns'),'1');
  await checkBlanks('#print-preview');
  const commentary=p=>p.locator('#print-preview .print-field').filter({has:p.locator('.print-field-label',{hasText:'解説'})}).locator('.exam-doc');
  const beforeCommentary=await commentary(page).innerHTML();assert.ok(beforeCommentary.includes('height:.6em'));
  await page.locator('#pr-compact-commentary').check();const compact=await commentary(page).innerHTML();
  assert.equal(compact,beforeCommentary.replace(/<div style="height:\.6em"><\/div>/g,''));assert.equal(await commentary(page).locator('table').count(),1);
  await page.locator('#pr-renumber').check();await page.locator('#pr-linenum').check();await page.locator('#pr-optimize-choices').check();
  const labels=await page.locator('#print-preview .print-answer-group').first().locator('.print-answer-item > .question-badge').allTextContents();assert.deepEqual(labels,['１','２','３','４']);
  assert.equal(await page.locator('#print-preview .print-choice-group').getAttribute('data-columns'),width===1280?'3':await page.locator('#print-preview .print-choice-group').getAttribute('data-columns'));
  assert.equal(await page.evaluate(()=>Store.getPrintOptimizeAnswers()&&Store.getPrintCompactCommentary()),true);
  await page.locator('#pr-optimize-answers').uncheck();await page.locator('#pr-compact-commentary').uncheck();await page.locator('#pr-renumber').uncheck();await page.locator('#pr-linenum').uncheck();await page.locator('#pr-optimize-choices').uncheck();
  assert.equal(await page.locator('#print-preview .print-part-a').innerHTML(),baseline,'OFF must restore exact old output');
  await page.locator('#pr-optimize-answers').check();await page.locator('#pr-compact-commentary').check();await load();
  assert.equal(await page.locator('#pr-optimize-answers').isChecked(),true);assert.equal(await page.locator('#pr-compact-commentary').isChecked(),true);
  await page.evaluate(()=>__answersTest.runPrint());await page.waitForFunction(()=>window.__prints===1);
  assert.equal(await page.locator('#print-area .print-answer-group').count(),4);
  const answerColumns=Number(await page.locator('#print-area .print-answer-group').first().getAttribute('data-columns'));
  assert.ok(answerColumns>=2&&answerColumns<=4,'Short answers should use multiple columns at their natural label width');
  await page.emulateMedia({media:'print'});
  await checkAnswerLabels();
  await plainLabels('#print-area');
  await checkBlanks('#print-area',true);
  const rows=await page.locator('#print-area .print-answer-group').first().locator('.print-answer-item').evaluateAll(items=>items.map(x=>({x:x.getBoundingClientRect().left,y:x.getBoundingClientRect().top,right:x.getBoundingClientRect().right,groupRight:x.parentElement.getBoundingClientRect().right,scrollWidth:x.scrollWidth,clientWidth:x.clientWidth})));
  for(let i=0;i<rows.length;i++){
    assert.ok(rows[i].right<=rows[i].groupRight+1,'Answer columns must stay within the group');
    assert.ok(rows[i].scrollWidth<=rows[i].clientWidth+1,'Answer content must not overflow its column');
    if(i%answerColumns){assert.ok(rows[i].x>rows[i-1].x);assert.ok(Math.abs(rows[i].y-rows[i-1].y)<1);}
    if(i>=answerColumns){assert.ok(Math.abs(rows[i].x-rows[i-answerColumns].x)<1);assert.ok(rows[i].y>rows[i-answerColumns].y);}
  }
  if(width===1280)await page.screenshot({path:'/tmp/print-answers-layout.png',fullPage:true});
  await page.pdf({path:'/tmp/print-answers-'+width+'.pdf',format:'A4'});
  assert.equal(JSON.stringify(questions),source);assert.deepEqual(errors,[]);
  console.log('PASS '+width+'px: actual settings listeners/reload, answer+number grouping, compact commentary preserves lines/headings/table, OFF exact output, renumber/choices/line numbers, hidden print-area and A4, no source writes');
  await context.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
