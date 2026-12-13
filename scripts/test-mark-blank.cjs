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
    'window.qa={renderOptimizedAnswers,renumberPrintSections};'),ctx);
}
const M = ctx.Markup;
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
    await page.setContent('<div id="print-area" style="display:block!important"><div class="print-doc"><div class="exam-doc">'+M.render('{{問1}} Test').html+html+'</div></div></div>');
    await page.addStyleTag({content:read('assets/css/main.css')});
    for (const media of ['screen','print']) {
      await page.emulateMedia({media});
      for (const selector of ['.mark-number','.mark-blank-pair .blank-badge','.blank-badge:not(.blank-bracket,.blank-parenthesis)']) {
        const widths=await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));
        assert.ok(widths.length>=2 && widths[0]>0 && widths.every(w=>w===widths[0]), selector+': '+widths);
      }
      assert.deepEqual(await page.locator('.blank-edge').allTextContents(),['[',']','(',')']);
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
      assert.match(metrics.family,/Kosugi/);
      assert.equal(metrics.stroke,0);
      assert.ok(Math.abs(metrics.frame-1.2)<.01);
      assert.deepEqual(metrics.otherStrokes,[0,0,0]);
      for (const face of metrics.faces) assert.deepEqual(face,[metrics.family,'700']);
      assert.ok(Math.abs(metrics.ratio-.9)<.001);
      assert.ok(metrics.padding.every(v=>Math.abs(v-.9)<.001));
      assert.ok(Math.abs(metrics.innerWidth-2.8)<.05);
    }
    console.log('PASS screen and print widths');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
