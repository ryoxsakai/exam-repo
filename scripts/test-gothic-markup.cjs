const assert = require('node:assert/strict');
const fs = require('node:fs');
global.window = {};
require('../assets/js/markup.js');
const M = window.Markup;
const css = fs.readFileSync('assets/css/main.css','utf8');
const body = {paraNum:true,bodyTitles:true};
const plainChoice = '[choice label="1" /] ア';
const choice = '[choice label="1" /] [gothic]ア[/gothic]';
const tagged = '[underlined label="ア" label-font="gothic"]Alpha beta[/underlined] after.';
const ordinary = '[underlined label="ア"]Alpha beta[/underlined] after.';
const paren = '[underlined label="(イ)" label-font=“gothic” style="double"]Alpha beta[/underlined] after.';
const circled = '[underlined label="ウ" label-font="gothic" label-shape="circle" style="wavy"]Alpha beta[/underlined] after.';
const prefix = '[paragraph /] ';
const plainFace = '<span class="gothic-text">ア</span>';
const render = s => M.render(s,body);
assert.equal(render(choice).html,render(plainChoice).html.replace('>ア<','>'+plainFace+'<'));
assert(render(tagged).html.startsWith('<span class="blk indent"><span class="underline-start"><sub class="underline-marker">'+plainFace+'</sub><u>Alpha</u>'));
assert.equal(render(tagged).html,render(ordinary).html); // Kosugi is the default for underline labels.
assert(render(paren).html.includes('class="marker-label">イ</span>'));
assert(render(circled).html.includes('class="gothic-text">㋒</span></sub><span class="wavy-underline">'));
assert(!render(prefix+tagged).html.includes('class="blk indent"'));
assert.equal(M.strip(tagged),M.strip(ordinary));
assert.equal(M.strip('Start [gothic]ア[/gothic] end.'),'Start ア end.');
assert(!render('`[gothic]ア[/gothic]`').html.includes('class="gothic-text"'));
assert(render('Start [gothic]([bold]ア[/bold])[/gothic] end.').html.includes('<span class="gothic-text">(<strong>ア</strong>)</span>'));
assert(render('[gothic]ア[/gothic](注)').html.includes(plainFace+'(注)'));
assert(render('[gothic][bold]ア[/bold][/gothic](注)').html.includes('<span class="gothic-text"><strong>ア</strong></span>(注)'));
assert(render('[gothic](注)[/gothic](別注)').html.includes('<span class="gothic-text">(注)</span>(別注)'));
const linkControl = '[gothic](https://example.org/a_(b))';
assert.equal(render(linkControl).html,'<span class="blk">'+linkControl+'</span>');
const closingLinkControl = '[/gothic](https://example.org)';
assert.equal(render(closingLinkControl).html,'<span class="blk">'+closingLinkControl+'</span>');
for(const example of [tagged,choice,paren,circled]) {
  assert.deepEqual(render(example).warnings,[]);
  assert.equal(render(M.normalizeTags(example)).html,render(example).html);
}
for(const example of ['[gothic]ア','[gothic x="x"]ア[/gothic]','[gothic /]','[gothic] [/gothic]',
  '[underlined label-font="gothic"]Alpha[/underlined]','[underlined label="エ" label-font="serif"]Alpha[/underlined]']) {
  assert.equal(render(example).warnings[0].code,'invalid_tag');
  assert(!render(example).html.includes('class="gothic-text"'));
}
assert.equal(css,fs.readFileSync('assets/css/main-20261118squareimages.css','utf8'));
assert.equal(fs.readFileSync('assets/js/markup.js','utf8'),fs.readFileSync('assets/js/markup-20261115asterisk.js','utf8'));
console.log('PASS gothic syntax, canonical labels/refs, strip, malformed, original behavior');
if (!process.argv.includes('--browser')) process.exit();
(async () => {
 const {chromium}=require('../panel/node_modules/playwright');
 const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||undefined});
 try {
  const page=await browser.newPage({viewport:{width:410,height:700}});
  for(const media of ['screen','print']){
   await page.emulateMedia({media});
   const long='Alpha beta gamma delta epsilon. '.repeat(6);
   const wrap='[underlined label="エ" label-font="gothic"][gothic]'+long+'[/gothic][/underlined] after.';
   const html=[tagged,ordinary,paren,circled,prefix+tagged,choice,wrap,'[gothic]ア[/gothic](注)'].map(x=>'<div class="case">'+render(x).html+'</div>').join('');
   await page.setContent('<style>'+css+'</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:260px;font:16px/2 Georgia">'+html+'</div></div>');
   const proof=await page.locator('.case').evaluateAll(rows=>rows.map(row=>{
    const get=(q)=>row.querySelector(q);
    const face=(q)=>get(q)?getComputedStyle(get(q)).fontFamily:null;
    const start=get('.underline-start');
    return {delta:start?start.getBoundingClientRect().left-row.getBoundingClientRect().left:null,
      label:face('.underline-marker .gothic-text'),inner:face('.marker-label'),text:face('.underline-start>:last-child'),
      choice:get('.answer-choice-label')?.textContent||null,choiceFace:face('.answer-choice-text .gothic-text'),
      first:start?.getBoundingClientRect().width||0};
   }));
   const match=o=>assert.match(o,/Kosugi/);
   match(proof[0].label); assert.equal(proof[0].text,'Georgia');assert.equal(proof[0].delta,24);
   assert.equal(proof[1].label,null); assert.equal(proof[1].delta,24);
   match(proof[2].inner); assert.equal(proof[2].text,'Georgia');
   match(proof[3].label);assert.equal(proof[4].delta,0);assert.equal(proof[5].choice,'①'); match(proof[5].choiceFace);
   assert(proof[6].first<100);
   assert.equal(await page.locator(".case").nth(7).textContent(),"ア(注)");
   match(await page.locator(".case").nth(7).locator(".gothic-text").evaluate(n=>getComputedStyle(n).fontFamily));
   if(media==='print') assert((await page.pdf({format:'A4'})).length>1000);
  }
 } finally {await browser.close();}
 console.log('PASS screen and A4 print: only intended glyphs use Kosugi, label tether and indent preserved');
})().catch(e=>{console.error(e);process.exitCode=1;});
