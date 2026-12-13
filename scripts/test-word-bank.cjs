// Synthetic data only. Run after building the panel.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const M = require('../assets/js/markup.js');
const entries = ['account for','agree with','call','do','engage','focus on','give','hold','improve','improve'];
const bank = (options='', items=entries) => '[word-bank'+options+']\n'+items.join('\n')+'\n[/word-bank]';
const sample = bank();
const compact = (text, opts='') => '[word-bank'+opts+']'+text+'[/word-bank]';
const words = ['apply','approve','impair'];
for (const sep of [' ', '   ', '　', ', ', '，', ' / ', '／', ',, ']) {
  const short = compact(' '+words.join(sep)+' ');
  assert.deepEqual(M.render(short), M.render(bank('', words)));
  assert.equal(M.strip(short), M.strip(bank('', words)));
}
for (const sep of [', ', ' / ', '　']) {
  const opts = ' boxed="true" columns="3" separator="slash"';
  assert.deepEqual(M.render(compact(entries.join(sep),opts)), M.render(bank(opts)));
}
assert.deepEqual(M.render(compact('and/or, take over, give up')), M.render(bank('', ['and/or','take over','give up'])));
assert.deepEqual(M.render(compact('a　b / c d')), M.render(bank('', ['a　b','c d'])));
assert.deepEqual(M.render('  '+compact('a b')+'  \r\n'+compact('c,d')), M.render(bank('', ['a','b'])+'\n'+bank('', ['c','d'])));
assert.equal(M.strip(bank('', ['bring about','a, b','and/or'])).trim(),'bring about\na, b\nand/or');
assert.equal(M.strip(bank('', ['bring about'])).trim(),'bring about');
for (const bad of ['before '+compact('one two'),compact('one two')+' after', compact(', ,'),compact('x y',' columns="0"')]) {
  assert.ok(M.render(bad).warnings.length);
  assert.doesNotMatch(M.render(bad).html,/<exam-word-bank/);
}
assert.doesNotMatch(M.render('[annotation]\n'+compact('one two')+'\n[/annotation]').html,/<exam-word-bank/);
assert.doesNotMatch(M.render('`'+compact('one two')+'`').html,/<exam-word-bank/);
const result = M.render('{{問1}} [blank]A[/blank]\n'+sample+'\n[question]問2[/question]');
assert.deepEqual(result.warnings, []);
assert.equal(result.html.match(/role="listitem"/g).length, entries.length);
assert.equal(result.html.match(/question-badge/g).length,2);
assert.ok(result.html.includes('account for</span>'));
assert.doesNotMatch(result.html,/answer-choice|word-bank-boxed|\[word-bank/);
assert.deepEqual(M.strip(sample).trim().split('\n'), entries);
assert.match(M.render(bank(' boxed="true" columns="5" separator="slash"')).html,/word-bank-boxed.*data-columns="5".*account for \/<\/span>/);
assert.match(M.render(bank(' separator="comma"')).html,/account for,<\/span>/);
assert.match(M.render(bank('', ['<script>','[bold]one[/bold]'])).html,/&lt;script&gt;.*<strong>one<\/strong>/);
assert.doesNotMatch(M.render('[annotation]\n'+sample+'\n[/annotation]').html,/<exam-word-bank/);
for (const source of [bank(' columns="0"'),bank(' boxed="yes"'),bank('',[]),'[word-bank]\none',bank('', ['{{本文}}','word'])]) {
  assert.ok(M.render(source).warnings.length);
  assert.doesNotMatch(M.render(source).html,/<exam-word-bank/);
}
console.log('PASS word-bank markup, order, punctuation, literal handling and validation');
if (process.argv.includes('--browser')) (async()=>{
  const browser = await require('../panel/node_modules/playwright').chromium.launch({executablePath:process.env.PANEL_CHROMIUM});
  try {
    const page=await browser.newPage();
    await page.setContent('<style>'+fs.readFileSync(path.join(__dirname,'../assets/css/main.css'),'utf8')+'</style><main class="exam-doc" style="width:1100px;font:16px Arial">'+
      M.render(sample+'\n'+compact(entries.join(', '),' columns="5" boxed="true"')).html+'</main>');
    await page.addScriptTag({path:path.join(__dirname,'../assets/js/markup.js')});
    const metrics=async(width,size)=>page.evaluate(async({width,size})=>{
      const root=document.querySelector('main');
      root.style.width=width+'px';root.style.fontSize=size+'px';
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return [...document.querySelectorAll('exam-word-bank')].map(node=>{
        const n=Number(node.style.getPropertyValue('--bank-cols')),items=Array.from(node.children);
        return {n,fit:node.scrollWidth<=node.clientWidth+1,aligned:items.every((el,i)=>el.offsetLeft===items[i%n].offsetLeft),
          unbroken:items.every(el=>el.offsetHeight===items[0].offsetHeight),avoid:getComputedStyle(node).breakInside};
      });
    },{width,size});
    const wide=await metrics(1100,16);
    assert.equal(wide[0].n,10);assert.equal(wide[1].n,5);
    const narrow=await metrics(310,16), large=await metrics(310,26);
    assert.ok(narrow[0].n<10 && large[0].n<narrow[0].n);
    await page.emulateMedia({media:'print'});
    for(const m of [...wide,...narrow,...large,...await metrics(630,16)]) {
      assert.ok(m.n && m.fit && m.aligned && m.unbroken && m.avoid==='avoid',JSON.stringify(m));
    }
    console.log('PASS word-bank column recalculation, text sizing, screen and print');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
