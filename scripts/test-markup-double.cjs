const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..'),index=fs.readFileSync(root+'/index.html','utf8');
const parser=index.match(/src="(assets\/js\/markup[^"?]*\.js)/)[1],css=index.match(/href="(assets\/css\/main[^"?]*\.css)/)[1];
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(root+'/'+parser,'utf8'),ctx);const M=ctx.window.Markup;
for(const text of ['==double==','(1)==double==','((1))==double==','A==double==','Before A==double==']){
 const html=M.render(text).html;assert.match(html,/class="double-underline"/);assert.doesNotMatch(html,/<mark|answer-choice/);if(text!=='==double==')assert.match(html,/underline-marker/);
}
for(const text of ['::plain::','::blue:::blue','==legacy==:blue','::##Word::訳## __under__ ~~wave~~ ==double==::']){
 const result=M.render(text);assert.match(result.html,/<mark class="hl hl-/);assert.doesNotMatch(result.html,/::|==/);if(text.includes('##')){assert.equal(result.footnotes.length,1);assert.match(result.html,/<u>under<\/u>/);assert.match(result.html,/wavy-underline/);assert.match(result.html,/double-underline/);}
}
assert.doesNotMatch(M.render('A ==double== phrase.').html,/underline-marker/);
assert.match(M.render('((1))==legacy==:blue').html,/answer-choice/);
assert.match(M.render('((1)) choice').html,/answer-choice/);
assert.match(M.render('Text [[1]] {{問1}} ((1))').html,/blank-badge/);
assert.equal(M.strip('::##Word::訳## __under__ ~~wave~~ ==double==:::blue'), 'Word under wave double');
assert.equal(M.strip('==legacy==:blue ::color:::pink'), 'legacy color');
assert.equal(fs.readFileSync(root+'/'+parser,'utf8'),fs.readFileSync(root+'/assets/js/markup.js','utf8'));
console.log('PASS: released parser, double underline, adjacent markers, choice distinction, nested notes/styles, colors, strip');
if(process.argv.includes('--browser'))(async()=>{
 const {chromium}=require('../panel/node_modules/playwright');const browser=await chromium.launch({headless:true,...(process.env.PANEL_CHROMIUM?{executablePath:process.env.PANEL_CHROMIUM}:{})});
 try{for(const width of [1280,390]){
 const page=await browser.newPage({viewport:{width,height:900}});await page.route('**/*',r=>r.abort());
 const text='=='+('This phrase wraps across several lines with ordinary words. '.repeat(12))+'==\n\n::##Word::訳## __under__ ~~wave~~:::blue\n\n==legacy==:pink\n\n{{問1}} Choose [[1]].\n((1)) first\n((2)) second\n\n[underlined label="ア" label-shape="circle"]kana example[/underlined] [underlined label="A" label-shape="circle"]letter example[/underlined]';
 await page.setContent('<style>'+fs.readFileSync(root+'/'+css,'utf8')+'</style><div class="exam-doc" style="width:calc(100% - 40px);max-width:660px;margin:20px">'+M.render(text).html+'</div>');
 const metrics=await page.locator('.double-underline').first().evaluate(el=>{const s=getComputedStyle(el),r=document.createRange();r.selectNodeContents(el);return {style:s.textDecorationStyle,line:s.textDecorationLine,rows:new Set([...r.getClientRects()].map(r=>r.top)).size,overflow:document.documentElement.scrollWidth>innerWidth};});assert.equal(metrics.style,'double');assert.equal(metrics.line,'underline');assert.ok(metrics.rows>2);assert.equal(metrics.overflow,false);
 for(const media of ['screen','print']){
  await page.emulateMedia({media});
  assert.deepEqual((await page.locator('sub.underline-marker').allTextContents()).slice(-2),['㋐','Ⓐ']);
  for(const word of ['kana','letter']){
   const part=page.locator('.underline-start > u').filter({hasText:word});
   assert.equal(await part.count(),1);
   assert.equal(await part.evaluate(el=>el.previousElementSibling.tagName),'SUB');
  }
 }
 // Reproduce a marker that fits at the line end while its underlined word does not.
 const samples = ['(あ)__admitted to__', '(ア) ==admitted to==', '((1))~~admitted to~~',
   '[underlined label="A" label-shape="circle"]admitted to[/underlined]', '(あ)__世界の言語__'];
 const fixtures = samples.map((label, i) =>
   '<section data-wrap-fixture><div class="mark-line">' +
   M.render('Which of the following is closest in meaning to ' + label + ' in this context?').html +
   '</div></section>').join('');
 await page.locator('.exam-doc').evaluate((el, html) => {
   el.insertAdjacentHTML('afterbegin', '<div id="wrap-fixtures">' + html + '</div>');
   el.id = 'print-area'; el.style.display = 'block';
 }, fixtures);
 for(const media of ['screen','print']){
  await page.emulateMedia({media});
  const tested = await page.locator('[data-wrap-fixture]').evaluateAll(async fixtures => {
   await document.fonts.ready; window.Markup?.fitMarkerLabels(document);
   return fixtures.map(el=>{
    const row=el.querySelector('.mark-line'), marker=el.querySelector('sub.underline-marker');
    const under=el.querySelector('.underline-start :is(u,.double-underline,.wavy-underline)');
    const range=document.createRange(); range.setStart(under.firstChild,0);range.setEnd(under.firstChild,1);
    row.style.width='800px';
    const baseline=marker.getBoundingClientRect().top-range.getBoundingClientRect().top;
    let wraps=0, orphans=0;
    for(let w=185;w<=520;w+=2){
     row.style.width=w+'px';
     const a=marker.getBoundingClientRect(), b=range.getBoundingClientRect();
     if (b.top>row.getBoundingClientRect().top+15) wraps++;
     if (Math.abs(a.top-b.top-baseline)>7) orphans++;
    }
    return {wraps,orphans};
   });
  });
  for(const entry of tested){assert.ok(entry.wraps>0);assert.equal(entry.orphans,0,JSON.stringify(entry));}
 }
 await page.locator('#wrap-fixtures').evaluate(n=>n.remove());
 await page.locator('#print-area').evaluate(el=>{el.removeAttribute('id');el.style.display='';});
 // Font loading is independent of Google Fonts requests in a print iframe.
 await page.evaluate(async()=>{
   await document.fonts.load('16px "Exam Parentheses"','()[]（）［］');
   for(const [id,glyph] of Object.entries({round:'()',square:'[]',fullRound:'（）',fullSquare:'［］',control:'X'})){
    const n=document.createElement('span');n.id=id;n.textContent=glyph;document.querySelector('.exam-doc').append(n);
   }
 });
 await page.emulateMedia({media:'screen'});
 const session=await page.context().newCDPSession(page);
 await session.send('DOM.enable'); await session.send('CSS.enable');
 const {root:domRoot}=await session.send('DOM.getDocument');
 for(const id of ['round','square','fullRound','fullSquare','control']){
   const {nodeId}=await session.send('DOM.querySelector',{nodeId:domRoot.nodeId,selector:'#'+id});
   const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId});
   assert.equal(fonts.some(f=>f.isCustomFont && /Kosugi/.test(f.postScriptName || f.familyName)),id!=='control',JSON.stringify({id,fonts}));
 }
 await session.detach();
 await page.screenshot({path:'/tmp/exam-double-'+width+'.png',fullPage:true});await page.locator('.exam-doc').evaluate(el=>{el.id='print-area';el.classList.add('print-out');});await page.emulateMedia({media:'print'});assert.ok(await page.locator('#print-area').isVisible());await page.pdf({path:'/tmp/exam-double-'+width+'.pdf',format:'A4',printBackground:true});const pdfText=require('node:child_process').execFileSync('pdftotext',['/tmp/exam-double-'+width+'.pdf','-'],{encoding:'utf8'});assert.match(pdfText,/This phrase wraps/);assert.match(pdfText,/legacy/);assert.match(pdfText,/kana example/);assert.match(pdfText,/letter example/);assert.doesNotMatch(pdfText,/::|==|##/);await page.close();
 }console.log('PASS: desktop/mobile wrapping, no overflow, screenshots and real A4 PDFs');}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

// An outer prose parenthesis must never become part of an underline marker.
for (const style of ['__', '~~', '==']) {
  for (const marker of ['(1)', '((1))', '~~(1)~~']) {
    const html = M.render('(His research is based mainly on comparisons between Chinese, Japanese and Korean ' + marker + style + 'subjects' + style + ' on the one hand, and American subjects on the other.)').html;
    assert.match(html, /\(His research is based mainly/);
    assert.doesNotMatch(html, /<sub[^>]*>\(His/);
    assert.equal((html.match(/<sub /g) || []).length, 1);
  }
}
console.log('PASS: outer prose parentheses remain normal with nested adjacent markers');

for (const marker of ['あ', 'ア', 'a', 'z', 'ん', 'ン']) {
 for (const style of ['__', '~~', '==']) {
  for (const prefix of ['', '本文 ', '(本文 ']) {
   const html = M.render(prefix + marker + style + '文字' + style).html;
   assert.ok(html.includes('<sub class="underline-marker">' + marker + '</sub>'), prefix + marker + style);
  }
 }
}
for (const input of ['data__word__', 'かな__文字__']) {
 assert.doesNotMatch(M.render(input).html, /<sub /);
}
console.log('PASS: bare kana and lowercase markers; word endings stay normal');

for (const bracket of ['(example words)', '(two words of)', '(he)', '(Japan)', '(power and)', '（語句の補足）']) {
 for (const body of ['__word__', '[underlined]word[/underlined]', '==word==', '~~word~~']) {
  const html = M.render(bracket + ' ' + body).html;
  assert.ok(html.includes(bracket + ' '), html);
  assert.doesNotMatch(html, /underline-marker/);
 }
}
for (const label of ['(1)', '（１２）', '(１）', '(A)', '(a)', '(ア)', '（あ）', '(iv)', '(III)', '(ⅲ)', '(①)']) {
 assert.match(M.render(label + ' __word__').html, /underline-marker/, label);
 assert.match(M.render('[underlined label="' + label + '"]word[/underlined]').html, /underline-marker/, label);
}
assert.match(M.render('[underlined label="(section name)"]word[/underlined]').html, /<sub class="underline-marker">\(section name\)<\/sub><u>word<\/u>/);
assert.match(M.render('~~(section name)~~__word__').html, /<sub class="underline-marker">\(section name\)<\/sub><u>word<\/u>/);
console.log('PASS: prose parentheses remain on the baseline; implicit, Roman and explicit labels retain subscript');

