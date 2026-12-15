// Synthetic examples: no production records or writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const M = require('../assets/js/markup.js');
const matches = (source, pattern) => (source.match(pattern) || []).length;
const render = (source, options) => M.render(source, options).html;
const iwate = '[order-slots mode="underline"]It’s considerate [][#29][][#30][][#31][] you don’t even know.[/order-slots]';
const tokyo = '[order-slots] The [][9][][10][] to pursue their [].[/order-slots]';
const fukuoka = '[order-slots mode="boxed"]If needed, [a][b][c] raise [d][e][f] certain.[/order-slots]';
const parentheses = '[order-slots mode="boxed"]Case （[Aa]） ([#29]) [][＊].[/order-slots]';
const wide = '[order-slots mode="bracket" size="wide"]Wide [][AB][].[/order-slots]';
const extraWide = 'Still, [order-slots size="extra-wide"][1][2][3][4][5][/order-slots] [[--medical--]] [[--experts--]] [order-slots size="extra-wide"][8][/order-slots].';
for (const [source, slots, marks] of [[iwate,7,3],[tokyo,6,0],[fukuoka,6,0],[parentheses,4,1],[wide,3,0]]) {
  const result = M.render(source);
  assert.deepEqual(result.warnings, [], source);
  assert.equal(matches(result.html, /class="order-slot(?: |")/g), slots, source);
  assert.equal(matches(result.html, /order-slot-mark/g), marks, source);
  assert.equal(result.html, render(M.normalizeTags(M.normalizeTags(source))), 'normalization must be idempotent');
  assert.equal(M.strip(source), M.strip(M.normalizeTags(source)), 'plain-text extraction agrees');
}
assert.match(render(iwate), /blank-underline/);
assert.equal(matches(render(iwate), /blank-underline/g), 4);
assert.doesNotMatch(render(iwate), /mark-blank-pair/);
assert.match(render(parentheses), /blank-with-tail">（.*?>Aa<.*?blank-close">）/);
assert.match(render(parentheses), /blank-with-tail">\(.*?mark-number">29<.*?blank-close">\)/);
assert.match(render(parentheses), />＊<\/span>/);
const mixed = '[order-slots mode="underline"]A [:parenthesis][9:boxed][21a][13d].[/order-slots]';
assert.equal(matches(render(mixed), /class="order-slot"/g),4);
assert.equal(matches(render(mixed), /blank-underline/g),2);
assert.match(render(mixed), /blank-parenthesis/);
assert.match(render(mixed), />21a<\/span>/);
assert.equal(M.strip(mixed),M.strip(M.normalizeTags(mixed)));
assert.match(render('[order-slots]( [#29] )[/order-slots]'), /blank-with-tail">\( .*?mark-number">29<.*?blank-close">\)/);
assert.ok(M.strip(iwate).replace(/\s+/g,' ').includes('It’s considerate you don’t even know.'));
assert.match(render('[order-slots mode="parenthesis"]Really [z][/order-slots].'), /blank-with-tail.*?blank-parenthesis.*?blank-edge">\)/);
assert.match(render(wide), /order-slot-wide.*?blank-bracket/);
assert.deepEqual(M.render(extraWide).warnings,[]);
assert.equal(matches(render(extraWide), /order-slot-extra-wide/g),6);
assert.equal(matches(render(extraWide), /blank-badge-wide/g),2);
assert.equal(M.strip(extraWide).replace(/\s+/g,' '),'Still, .');
assert.equal(render(extraWide),render(M.normalizeTags(extraWide)));
assert.equal(matches(render('[order-slots mode="underline"]Literal \\[9\\] and [][B].[/order-slots]'), /class="order-slot"/g), 2);
assert.match(render('[order-slots]Literal \\[9\\] and [].[/order-slots]'), /Literal \[9\]/);
assert.equal(render('Legacy [] and [[9]].'), render(M.normalizeTags('Legacy [] and [[9]].')));
assert.doesNotMatch(render('Legacy [] and [[9]].'), /order-slot/);
for (const bad of ['[order-slots]no slot[/order-slots]', '[order-slots mode="grid"][][/order-slots]', '[order-slots size="full"][][/order-slots]', '[order-slots /]','[order-slots]a\n[][/order-slots]']) {
  assert.ok(M.render(bad).warnings.some(w => w.code === 'invalid_tag'), bad);
}
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
assert.equal(read('assets/css/main.css'),read('assets/css/main-20261118squareimages.css'));
const ctx = {Difficulty:{BAND_LABEL:{}}, document:{addEventListener(){}}, UI:{el:()=>null,escapeHtml:String}, localStorage:{getItem:()=>null,setItem(){}}};
ctx.window = ctx;
vm.createContext(ctx);
for (const file of ['assets/js/store.js','assets/js/markup.js']) vm.runInContext(read(file),ctx);
vm.runInContext(read('assets/js/viewer.js').replace('document.addEventListener("DOMContentLoaded", init);','window.testPrint={renumberPrintSections,renderDisplayContent};'),ctx);
const sections=[{type:'リード文',text:'空欄[[9]]〜[[10]]を解答せよ。'}, {type:'設問',text:tokyo+'\n'+iwate}, {type:'解答',text:'[blank mode="answer" label="9"/] ((2))\n[blank mode="answer" label="10"/] ((3))\n[mark label="29"/] ((6))'}];
const snapshot=JSON.stringify(sections);
const numbered=ctx.testPrint.renumberPrintSections(sections);
assert.equal(JSON.stringify(sections),snapshot);
assert.match(numbered[0].text,/\[\[1\]\]〜\[\[2\]\]/);
assert.match(numbered[1].text,/\[\[　\]\]\[\[1\]\]\[\[　\]\]\[\[2\]\]/);
assert.match(numbered[1].text,/\[\[\uE17029\]\]/);
assert.match(numbered[2].text,/\[\[\uE1741\]\]/);
assert.match(numbered[2].text,/\[\[\uE1742\]\]/);
assert.match(numbered[2].text,/\[\[\uE17029\]\]/);
assert.equal(matches(ctx.testPrint.renderDisplayContent('設問',numbered[1].text,{answerLines:'print'}),/class="order-slot(?: |")/g),13);
console.log('PASS: order slot modes, fixed text, independent marks, escapes, legacy syntax and real print renumbering');
if (!process.argv.includes('--browser')) process.exit(0);

(async () => {
  const {chromium}=require('../panel/node_modules/playwright');
  const browser=await chromium.launch({headless:true,...(process.env.PANEL_CHROMIUM?{executablePath:process.env.PANEL_CHROMIUM}:{})});
  try{
    for (const width of [320,390,1280]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      await page.route('**/*',route=>{
        const u=route.request().url();
        if(u==='https://order-slots.test/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'});
        if(u.endsWith('/main.css')) return route.fulfill({contentType:'text/css',body:read('assets/css/main.css')});
        if(u.endsWith('/paged.min.js')) return route.fulfill({contentType:'text/javascript',body:read('assets/vendor/pagedjs/paged.min.js')});
        return route.abort();
      });
      await page.goto('https://order-slots.test/');
      const first=ctx.testPrint.renderDisplayContent('設問',iwate,{answerLines:'print'});
      await page.setContent('<link rel="stylesheet" href="/main.css"><main id="print-area" class="print-out" style="display:block;margin:0"><div class="exam-doc" style="width:'+Math.min(width-26,630)+'px"><section id="iwate">'+first+'</section><section id="tokyo">'+render(tokyo)+'</section><section id="wrapped">'+render(parentheses)+'</section><section id="extra-wide">'+render(extraWide)+'</section></div></main>');
      await page.addScriptTag({content:read('assets/js/markup.js')});
      await page.addScriptTag({content:read('assets/js/print-booklet.js')});
      async function check(media) {
        await page.emulateMedia({media});
        await page.evaluate(()=>document.fonts.ready);
        const geometry=await page.locator('#iwate .order-slot').evaluateAll(nodes=>nodes.map(node=>{
          const child=node.firstElementChild, a=node.getBoundingClientRect(), b=child.getBoundingClientRect();
          return {w:a.width,y:a.bottom,visual:b.bottom,left:a.left,right:a.right,center:(b.left+b.right-a.left-a.right)/2,
            bottomLine:getComputedStyle(child).borderBottomWidth,text:child.textContent.trim()};
        }));
        assert.equal(geometry.length,7);
        assert.deepEqual(geometry.map(s=>s.text),['','29','','30','','31','']);
        assert.ok(geometry.every(c=>Math.abs(c.w-geometry[0].w)<.2&&Math.abs(c.y-c.visual)<.3&&Math.abs(c.center)<.25),JSON.stringify(geometry));
        assert.ok(geometry.filter(s=>!s.text).every(s=>parseFloat(s.bottomLine)>0));
        if (width<=390) assert.ok(new Set(geometry.map(s=>Math.round(s.y))).size>1,'narrow view wraps between cells');
        const wideCells=await page.locator('#extra-wide .blank-badge').evaluateAll(nodes=>nodes.map(n=>{
          const box=n.getBoundingClientRect();
          return {width:box.width,height:box.height,top:box.top,text:n.textContent.trim(),old:n.classList.contains('blank-badge-wide')};
        }));
        assert.equal(wideCells.length,8);
        const legacy=wideCells.find(c=>c.old);
        assert.deepEqual(wideCells.filter(c=>c.old).map(c=>c.text),['medical','experts']);
        assert.ok(wideCells.every(c=>Math.abs(c.width-legacy.width)<.2&&Math.abs(c.height-legacy.height)<.2),JSON.stringify(wideCells));
        assert.ok(Math.abs(wideCells[6].top-wideCells[7].top)<.2||Math.abs(wideCells[6].top-wideCells[7].top)>legacy.height*.5,JSON.stringify(wideCells));
        assert.match(await page.locator('#tokyo .blank-with-tail').last().textContent(),/\.$/);
      }
      await check('screen');
      await check('print');
      if(width===1280) {
        const pdf=await page.pdf({format:'A4',printBackground:true});
        assert.equal(pdf.toString('utf8',0,4),'%PDF');
        await page.emulateMedia({media:'screen'});
        const print=await page.evaluate(async()=>{
          const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:true});
          const doc=frame.contentDocument;
          return {pages:doc.querySelectorAll('.pagedjs_page').length,cells:doc.querySelectorAll('.pagedjs_page .order-slot').length,widths:[...doc.querySelectorAll('.pagedjs_page #extra-wide .blank-badge')].map(n=>n.getBoundingClientRect().width),labels:[...doc.querySelectorAll('.pagedjs_page #iwate .mark-number')].map(n=>n.textContent)};
        });
        assert.ok(print.pages>=1,JSON.stringify(print));
        assert.equal(print.cells,23,JSON.stringify(print));
        assert.equal(print.widths.length,8,JSON.stringify(print));
        assert.ok(print.widths.every(w=>Math.abs(w-print.widths[5])<.2),JSON.stringify(print));
        assert.deepEqual(print.labels,['29','30','31']);
      }
      await page.close();
    }
  }finally{await browser.close();}
  console.log('PASS: actual reader markup, equal-width centered cells, common bottom, responsive wrapping, A4 PDF and booklet');
})().catch(error=>{console.error(error);process.exitCode=1;});
