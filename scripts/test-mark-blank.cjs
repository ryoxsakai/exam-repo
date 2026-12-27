const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8');
const ctx = { document: {addEventListener() {}}, Difficulty: {BAND_LABEL:{}}, UI: {el:()=>null, escapeHtml:String}, localStorage: {getItem:()=>null} };
ctx.window = ctx;
vm.createContext(ctx);
for (const name of ['store','markup','viewer']) {
  vm.runInContext(read('assets/js/'+name+'.js').replace('document.addEventListener("DOMContentLoaded", init);',
    'window.qa={buildPrintHtml,renderOptimizedAnswers,renumberPrintSections};'),ctx);
}
const M = ctx.Markup;
for (const mode of ['boxed','parenthesis','parentheses','bracket','underline','answer']) {
  const paired = M.render('[blank mode="'+mode+'"]A[/blank]').html;
  assert.equal(M.render('[blank label=“A” mode=“'+mode+'”/]').html,paired);
  assert.equal(M.render('[blank mode="'+mode+'" label="A" /]').html,paired);
}
const newAnswers = '[blank mode="answer" label="A" /] [circled label="1" /]\n[blank label=“ア” mode=“answer”/] however';
const answerHtml = ctx.qa.renderOptimizedAnswers(newAnswers,{});
for (const rendered of [answerHtml, M.render(newAnswers).html, ctx.qa.renderOptimizedAnswers('{{問1}} '+newAnswers,{})]) {
  assert.equal((rendered.match(/blank-answer-separator">―/g)||[]).length,2);
  assert.match(rendered,/Ａ<\/span>.*①.*ア<\/span>.*however/s);
  assert.doesNotMatch(rendered,/[\uE170-\uE174]|\[blank/);
}
assert.equal((answerHtml.match(/class="print-answer-item"/g)||[]).length,2);
assert.equal(M.strip(newAnswers).trim(),'however');
for (const invalid of ['[blank mode="answer" /]', '[blank label="A"]B[/blank]', '[blank label="A" label="B" /]', '[blank label="<a>" /]']) {
  assert.doesNotMatch(M.render(invalid).html,/blank-answer|blank-badge/);
}
const linked = ctx.qa.renumberPrintSections([
  {type:'設問',text:'{{問7}} [blank label="35" /] [blank mode="bracket" label="7" /]'},
  {type:'解答',text:'[blank mode="answer" label="35" /] word\n[blank mode="answer" label="7" /] text'}
]);
assert.match(M.render(linked[1].text).html,/blank-answer-label">１<.*blank-answer-label">７</s);
const exam = {questions:[{question_number:1,problem_text:'{{本文}}\n[blank label="A" /]',answer_text:newAnswers}]};
for (const optimizeAnswers of [true,false]) {
  const output = ctx.qa.buildPrintHtml(exam,{side:'answer', optimizeAnswers});
  assert.equal((output.match(/blank-answer-separator/g)||[]).length,2);
  assert.equal(output.includes('print-answer-group'),optimizeAnswers);
  assert.doesNotMatch(ctx.qa.buildPrintHtml(exam,{side:'question',optimizeAnswers}),/blank-answer|however/);
}
const pair = '[mark label="21" /] [blank mode=“bracket”]1[/blank]';
const more = '[mark label=“9”/] [blank mode="parenthesis"]１０[/blank]';
const src = pair+'\n'+more+'\n[blank]1[/blank] [[12]] [blank mode="boxed"]２[/blank]';
const html = M.render(src).html;
assert.equal((html.match(/mark-blank-pair/g)||[]).length,2);
assert.match(html,/mark-number">９</);
assert.match(html,/blank-value">10</);
assert.match(html,/blank-value">１</);
assert.match(html,/blank-badge">２</);
assert.equal(M.strip(src).trim(),'');
assert.equal(M.render(M.normalizeTags(src)).html,html);
assert.equal(M.render('[blank mode="boxed"]1[/blank]').html,M.render('[[1]]').html);
const boxedWidthInput = [
  '[blank label="7" /]', '[blank mode="boxed" label="A" /]', '[blank]a[/blank]',
  '[[１２]]', '[[12]]', '[[--B--]]', '[[(e)]]', '[[ABC]]', '[[((a))]]',
].join(' ');
const boxedWidthValues = html => Array.from(html.matchAll(/blank-badge(?: blank-badge-wide)?">([^<]+)<\/span>/g), m => m[1]);
const boxedWidthHtml = M.render(boxedWidthInput).html;
const boxedWidthExpected = ['７','Ａ','ａ','12','12','Ｂ','(e)','ABC'];
assert.deepEqual(boxedWidthValues(boxedWidthHtml), boxedWidthExpected);
assert.match(boxedWidthHtml,/choice-inline.*ⓐ/);
const boxedPrintExam = {questions:[{question_number:1,problem_text:'{{本文}}\n'+boxedWidthInput}]};
const boxedPrintHtml = ctx.qa.buildPrintHtml(boxedPrintExam,{side:'question',renumber:false});
assert.deepEqual(boxedWidthValues(boxedPrintHtml), boxedWidthExpected);
assert.equal(boxedPrintExam.questions[0].problem_text,'{{本文}}\n'+boxedWidthInput);
assert.match(M.render('[[=A=]]').html,/blank-badge-line">Ａ</);
assert.match(M.render('[blank mode="underline" label="A" /]').html,/blank-value">Ａ</);
const bracketWidthInput = '[blank mode="bracket" label="7" /] [blank mode="bracket" label="１２" /] [blank mode="bracket" label="12" /] [blank mode="bracket" label="A" /] [blank mode="bracket" label="a" /] [blank mode="bracket" label="((a))" /]';
const bracketWidthHtml = M.render(bracketWidthInput).html;
assert.deepEqual(Array.from(bracketWidthHtml.matchAll(/blank-value">([^<]+)<\/span>/g), match => match[1]), ['７','12','12','Ａ','ａ']);
assert.match(bracketWidthHtml,/choice-inline.*ⓐ/);
assert.match(M.render('[blank mode="parenthesis" label="12" /] [blank mode="parenthesis" label="A" /]').html,/blank-value">12<.*blank-value">Ａ</s);
const prefixed = ['1','10','３','１２','A','b','AB','ア'].map(label => '[blank mode="underline" label-position="before-subscript" label="'+label+'" /]').join(' ');
const prefixHtml = M.render(prefixed).html;
const labelValues = h => Array.from(h.matchAll(/blank-prefix-label">([^<]+)<\/sub>/g), m => m[1]);
assert.deepEqual(labelValues(prefixHtml), ['１','10','３','12','Ａ','ｂ','AB','ア']);
assert.equal((prefixHtml.match(/blank-badge blank-underline/g)||[]).length,8);
assert.match(prefixHtml,/blank-prefix-wrap"><sub class="blank-prefix-label">１<\/sub><span class="blank-badge blank-underline">/);
assert.doesNotMatch(prefixHtml,/\uE17E|\[blank /);
assert.equal(M.strip(prefixed).trim(),'');
assert.equal(M.render('[blank mode=“underline” label-position=“before-subscript”]1[/blank]').html,M.render('[blank mode="underline" label-position="before-subscript" label="1" /]').html);
assert.match(M.render('[blank mode="underline" label-position="before-subscript" label="10" size="wide" /]').html,/blank-badge-wide blank-underline/);
const shaped = [
  '[blank mode="underline" label-position="before-subscript" label-shape="parenthesis" label="1" /]',
  '[blank mode="underline" label-position="before-subscript" label="(12)" /]',
  '[blank mode=“underline” label-position=“before-subscript” label-shape=“parenthesis” label=“a” /]',
  '[blank mode="underline" label-position="before-subscript" label-shape="boxed" label="1" /]',
  '[blank mode="underline" label-position="before-subscript" label-shape="boxed" label="36" /]'
].join(' ');
const shapedHtml = M.render(shaped).html;
assert.deepEqual(labelValues(shapedHtml),['(１)','(12)','(ａ)']);
assert.deepEqual(Array.from(shapedHtml.matchAll(/blank-prefix-label-boxed">([^<]+)<\/sub>/g),m=>m[1]),['１','36']);
assert.equal((shapedHtml.match(/blank-badge blank-underline/g)||[]).length,5);
assert.doesNotMatch(shapedHtml,/\uE17[EF]|\[blank /);
assert.equal(M.strip(shaped).trim(),'');
const shapedExam={questions:[{question_number:1,problem_text:'{{本文}}\nA '+shaped+' B.'}]};
for(const renumber of [false,true]){
 const h=ctx.qa.buildPrintHtml(shapedExam,{side:'question',renumber});
 assert.deepEqual(labelValues(h),['(１)','(12)','(ａ)']);
 assert.deepEqual(Array.from(h.matchAll(/blank-prefix-label-boxed">([^<]+)<\/sub>/g),m=>m[1]),['１','36']);
}
for(const invalid of ['[blank mode="underline" label-shape="boxed" label="1" /]','[blank mode="underline" label-position="before-subscript" label-shape="boxed" label="(1)" /]','[blank mode="underline" label-position="before-subscript" label-shape="circle" label="1" /]']){
 assert.doesNotMatch(M.render(invalid).html,/blank-prefix-wrap/);
 assert.ok(M.render(invalid).warnings.length);
}

for (const invalid of ['[blank mode="bracket" label-position="before-subscript" label="1" /]', '[blank mode="underline" label-position="bad" label="1" /]', '[blank mode="underline" label-position="before-subscript" /]', '[blank mode="underline" size="full" label-position="before-subscript" label="1" /]']) {
  assert.doesNotMatch(M.render(invalid).html,/blank-prefix-wrap/);
  assert.ok(M.render(invalid).warnings.length);
}
const prefixedExam={questions:[{question_number:1,problem_text:'{{本文}}\nA '+prefixed+' B.'}]};
for (const renumber of [false,true]) {
  const h=ctx.qa.buildPrintHtml(prefixedExam,{side:'question',renumber});
  assert.deepEqual(labelValues(h),['１','10','３','12','Ａ','ｂ','AB','ア']);
}
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));

assert.match(M.render('[blank mode="bracket" size="wide" /]').html,/blank-badge-wide blank-bracket/);
assert.match(M.render('[blank size="full" mode="underline"]A[/blank]').html,/blank-badge-line blank-underline/);
assert.match(M.render('[blank mode="parentheses" /]').html,/blank-parenthesis/);
for(const literal of ['[mark label="X" /]','[blank mode="bad"]1[/blank]','`'+pair+'`']) {
  assert.doesNotMatch(M.render(literal).html,/mark-number|blank-badge/);
}
const answers = '[mark label="21" /]((1))　[mark label="22" /]((2))';
const sections = ctx.qa.renumberPrintSections([{type:'設問',text:pair},{type:'解答',text:answers}]);
assert.equal(M.render(sections[0].text).html,M.render(pair).html);
const optimized = ctx.qa.renderOptimizedAnswers(sections[1].text,{});
assert.equal((optimized.match(/class="mark-number"/g)||[]).length,2);
assert.doesNotMatch(optimized,/[\uE170-\uE173]/);

assert.equal(read('assets/css/main.css'),read('assets/css/main-20261118squareimages.css'));
console.log('PASS mark and blank modes');
if(process.argv.includes('--browser')) (async()=>{
  const {chromium}=require('../panel/node_modules/playwright');
  const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||undefined});
  try {
    const page=await browser.newPage();
    await page.setContent('<div id="print-area" style="display:block!important"><div class="print-doc"><div class="exam-doc">'+M.render('{{問1}} Test').html+html+answerHtml+bracketWidthHtml+'<div id="prefixed-fixture">'+prefixHtml+shapedHtml+'</div><div id="boxed-width-fixture"></div></div></div></div>');
    await page.addStyleTag({content:read('assets/css/main.css')});
    for (const media of ['screen','print']) {
      await page.emulateMedia({media});
      const prefixLayout = await page.locator('#prefixed-fixture .blank-prefix-wrap').first().evaluate(el => {
        const sub=el.querySelector('sub'), line=el.querySelector('.blank-underline'), a=sub.getBoundingClientRect(), b=line.getBoundingClientRect();
        return { labelRight:a.right,lineLeft:b.left,labelBottom:a.bottom,lineBottom:b.bottom,lineWidth:b.width,wrapWhiteSpace:getComputedStyle(el).whiteSpace,labelSize:parseFloat(getComputedStyle(sub).fontSize),lineSize:parseFloat(getComputedStyle(line).fontSize),font:getComputedStyle(sub).fontFamily };
      });
      assert.ok(prefixLayout.labelRight<=prefixLayout.lineLeft+1);
      assert.ok(prefixLayout.labelBottom>prefixLayout.lineBottom);
      assert.ok(prefixLayout.lineWidth>30);
      assert.equal(prefixLayout.wrapWhiteSpace,'nowrap');
      assert.ok(prefixLayout.labelSize<prefixLayout.lineSize && prefixLayout.font.includes('Kosugi'));
      const box = await page.locator('#prefixed-fixture .blank-prefix-label-boxed').first().evaluate(sub=>{
        const b=sub.getBoundingClientRect(),line=sub.nextElementSibling.getBoundingClientRect(),st=getComputedStyle(sub);
        return {width:b.width,height:b.height,style:st.borderTopStyle,radius:st.borderTopLeftRadius,subBottom:b.bottom,lineBottom:line.bottom,labelRight:b.right,lineLeft:line.left};
      });
      assert.ok(box.width>0 && box.height>0 && box.style==='solid' && box.radius==='0px');
      assert.ok(box.subBottom>box.lineBottom && box.labelRight<=box.lineLeft+1);


      for (const selector of ['.mark-number','.mark-blank-pair .blank-badge','.blank-badge:not(.blank-bracket,.blank-parenthesis,.blank-underline)']) {
        const widths=await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));
        assert.ok(widths.length>=2 && widths[0]>0 && widths.every(w=>w===widths[0]), selector+': '+widths);
      }
      assert.deepEqual(await page.locator('.blank-edge').allTextContents(),['[',']','(',')',...Array.from({length:6},()=>['[',']']).flat()]);
      assert.deepEqual(await page.locator('.blank-bracket .blank-value').allTextContents(), ['１','７','12','12','Ａ','ａ','ⓐ']);
      const bracketWidths = await page.locator('.blank-bracket').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));
      assert.ok(bracketWidths[0]>0 && bracketWidths.every(w=>w===bracketWidths[0]));
      const metrics = await page.evaluate(() => {
        const style = sel => getComputedStyle(document.querySelector(sel));
        const mark = style('.mark-number');
        const stroke = el => parseFloat(style(el).webkitTextStrokeWidth);
        return {
          family: style('.question-badge').fontFamily,
          frame: parseFloat(getComputedStyle(document.querySelector('.mark-number'),'::before').borderLeftWidth) *
            new DOMMatrix(getComputedStyle(document.querySelector('.mark-number'),'::before').transform).a,
          stroke: stroke(".mark-number") / parseFloat(mark.fontSize),
          otherStrokes: [".question-badge",".blank-edge",".blank-value"].map(stroke),
          faces: ['.mark-number','.blank-edge','.blank-value'].map(sel=>[style(sel).fontFamily,style(sel).fontWeight]),
          ratio: parseFloat(mark.fontSize)/parseFloat(style('.mark-blank-pair').fontSize),
          innerWidth: (parseFloat(mark.width)-2*1.2)/parseFloat(mark.fontSize),
          padding: [mark.paddingLeft,mark.paddingRight].map(v=>parseFloat(v)/parseFloat(mark.fontSize))
        };
      });
      const labels = await page.locator('.blank-answer-label').evaluateAll(nodes=>nodes.map(node=>{
        const style = getComputedStyle(node);
        return [style.fontFamily, style.fontWeight, parseFloat(style.fontSize)/parseFloat(getComputedStyle(node.parentNode).fontSize)];
      }));
      const primaryFaceStack = family => family.replace(/^"Exam Parentheses", /, '');
      assert.equal(labels.length,2);
      for (const [family,weight,ratio] of labels) {
        assert.equal(primaryFaceStack(family),primaryFaceStack(metrics.family));
        assert.equal(weight,'700');
        assert.ok(Math.abs(ratio-.9)<.001);
      }
      assert.match(metrics.family,/Kosugi/);
      assert.equal(metrics.stroke,0);
      assert.ok(Math.abs(metrics.frame-1.2)<.01);
      assert.deepEqual(metrics.otherStrokes,[0,0,0]);
      for (const [family,weight] of metrics.faces) assert.deepEqual([primaryFaceStack(family),weight],[primaryFaceStack(metrics.family),'700']);
      assert.ok(Math.abs(metrics.ratio-.9)<.001);
      assert.ok(metrics.padding.every(v=>Math.abs(v-.9)<.001));
      assert.ok(Math.abs(metrics.innerWidth-2.8)<.05);
    }
    await page.locator('#boxed-width-fixture').evaluate((node, content)=>{node.innerHTML=content;}, boxedWidthHtml);
    for (const media of ['screen','print']) {
      await page.emulateMedia({media});
      assert.deepEqual(await page.locator('#boxed-width-fixture .blank-badge').allTextContents(), [...boxedWidthExpected,'ⓐ']);
      assert.ok((await page.locator('#boxed-width-fixture .blank-badge').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).fontFamily))).every(f=>f.includes('Kosugi')));
    }
    console.log('PASS screen and print widths');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
