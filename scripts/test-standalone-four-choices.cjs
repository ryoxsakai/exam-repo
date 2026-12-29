#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const Markup = require(path.join(root,'assets/js/markup-20261115asterisk.js'));
const markup = (text, options={section:'設問'}) => Markup.render(text,options).html;
const count=(html)=> (html.match(/class="exam-standalone-choice-block/g)||[]).length;
const choices=(html)=> (html.match(/class="answer-choice"/g)||[]).length;
const primary = '{{問1}} If I had known, I [[　]] lunch.\n\n((ア)) would pick\n((イ)) will pick\n\n((ウ)) will have picked\n((エ)) would have picked';
let html=markup(primary);
assert.equal(count(html),1);
assert.equal(choices(html),4);
assert.match(html,/question-block-header/);
assert.match(html,/exam-standalone-choice-block exam-choice-wide/);
assert.deepEqual([...html.matchAll(/<span class="answer-choice-text">([^<]+)<\/span>/g)].map(m=>m[1]),['would pick','will pick','will have picked','would have picked']);
assert.equal(count(markup('{{問2}}\n\nChoose the correct word.\n\n((A)) one ((B)) two\n((C)) three ((D)) four')),1);
assert.equal(count(markup('{{問3}} Choose one.\n① one ② two ③ three ④ four')),1);
assert.equal(count(markup('{{問4}} Choose one.\n((1)) one\n((2)) two\n((3)) three\n((4)) four\n\n((5)) five')),0);
assert.equal(count(markup('{{問4}} Choose one.\n((1)) one\n((2)) two\n((4)) four\n((3)) three')),0);
assert.equal(count(markup('Plain body.\n((1)) one\n((2)) two\n((3)) three\n((4)) four')),0);
assert.equal(count(markup(primary,{section:'解説',commentary:true})),0);
assert.equal(count(markup(primary,{section:'全訳',zenyaku:true})),0);
assert.equal(count(markup('{{問4}} Find the error.\n((1)) __one__ ((2)) __two__ ((3)) __three__ ((4)) __four__')),0);
assert.equal(count(markup('{{問4}} Choose one.\n((1)) one\n((2)) two\n((3)) three\n((4)) four\ncontinued sentence')),0);
assert.equal(count(markup('{{問4}} Choose one.\n((1)) one\n((2)) two\n((3)) three\n((4)) four\n\n{{問5}} Choose.\n((1)) first\n((2)) second\n((3)) third\n((4)) fourth')),2);
console.log('parser assertions passed');
(async()=>{
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-dev-shm-usage','--no-sandbox']});
 try {
   const page=await browser.newPage();
   // Test shared stylesheet's actual container queries, not a mocked grid.
   const css=fs.readFileSync(path.join(root,'assets/css/main-20261118squareimages.css'),'utf8').replace(/@import[^;]+;/g,'');
   await page.setContent('<style>'+css+'</style><div class="exam-doc" id="fixture" style="font-size:16px;width:880px;line-height:1.9">'+html+'</div>');
   for(const [width, expected] of [[880,4],[600,2],[220,1]]) {
    await page.locator('#fixture').evaluate((e,w)=>{e.style.width=w+'px'},width);
    const geometry=await page.locator('.exam-standalone-choice-block').evaluate(e=>{
      const g=e.firstElementChild, boxes=[...g.children].map(x=>x.getBoundingClientRect());
      return {columns:getComputedStyle(g).gridTemplateColumns.split(' ').length,
        firstRow:boxes.filter(b=>Math.abs(b.top-boxes[0].top)<1).length,
        count:boxes.length, overflow:g.scrollWidth-g.clientWidth,
        labelSameRow:[...g.children].every(c=>{const label=c.firstElementChild.getBoundingClientRect(),body=c.lastElementChild.getBoundingClientRect();return label.top<body.bottom&&label.right<=body.left})};
    });
    assert.equal(geometry.columns,expected);
    assert.equal(geometry.firstRow,expected);
    assert.equal(geometry.count,4);
    assert.ok(geometry.overflow<=1,JSON.stringify(geometry));
    assert.ok(geometry.labelSameRow,JSON.stringify(geometry));
   }
   console.log('responsive 4/2/1 geometry passed');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
