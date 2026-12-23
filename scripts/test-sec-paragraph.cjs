const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
global.window = {};
require('../assets/js/markup.js');
const M = window.Markup;
const first = '[paragraph type=“sec”]1[/paragraph] This __starts__ the paragraph. See sec 10.';
const second = '[paragraph type="sec"]10[/paragraph] Another paragraph.';
const old = '@@**sec 1**　　This __starts__ the paragraph. See sec 10.';
const newSec='[paragraph type=“sec” label=“1” /] This __starts__ the paragraph. See sec 10.';
const newNum='[paragraph label="10" /] Regular paragraph. [blank]2[/blank]';
assert.deepEqual(M.render(newSec).warnings,[]);
assert.equal(M.render(newSec,{paraNum:true}).html,M.render(first,{paraNum:true}).html);
assert.equal(M.strip(newSec).replace(/\s+/g,' '),M.strip(first).replace(/\s+/g,' '));
assert.match(M.render(newNum).html,/labelled-paragraph paragraph-no-hang"><span class="paragraph-label-column"><span class="para-badge">10<\/span><\/span>Regular paragraph/);
assert.match(M.render('[paragraph label=“1” /] Text').html,/class="blk labelled-paragraph paragraph-no-hang"/);
assert.equal(M.strip(newNum).trim(),M.strip('[10] Regular paragraph. [blank]2[/blank]').trim());
for(const invalid of ['[paragraph label=“1” /]', '[paragraph type=“other” label=“1”] Body', 'See [paragraph label=“1” /] Body', '[paragraph label="&quot;"] Body', '`[paragraph label=“1” /]` Body']) {
  assert.doesNotMatch(M.render(invalid).html,/class="paragraph-label-column"/);
}

const parsed = M.parseSections('{{本文}}\n'+first+'\n'+second+'\n{{設問}}\nSee sec 1.');
assert.deepEqual(parsed.map(x=>x.type), ['本文','設問']);
const html = M.render(parsed[0].text,{paraNum:true,answerLines:'print'}).html;
assert.match(html, /<span class="blk sec-paragraph paragraph-no-hang"><strong class="sec-paragraph-label">sec １<\/strong>This <u[^>]*>starts<\/u>/);
assert.match(html, /sec 10<\/strong>Another paragraph/);
assert.match(html, /See sec 10\./);
assert.doesNotMatch(html, /\[\/?paragraph/);
assert.equal(M.strip(first).replace(/\s+/g,' '), M.strip(old).replace(/\s+/g,' '));
for(const t of ['See '+first, '`'+first+'`','[paragraph type=“other”]1[/paragraph] Answer.', ':::注釈\n'+first+'\n:::']) {
  assert.doesNotMatch(M.render(t).html,/class="sec-paragraph-label"/);
}
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
if(!process.argv.includes('--browser')) {
  console.log('PASS: sec paragraph tags, literal protection, extracted text and section boundaries');
} else {
 (async()=>{
  const {chromium}=require('../panel/node_modules/playwright');
  const browser=await chromium.launch(process.env.PANEL_CHROMIUM ? {executablePath:process.env.PANEL_CHROMIUM} : {});
  try {
   const page=await browser.newPage();
   await page.setContent('<div id="print-area" style="display:block!important"><div id="sample" class="exam-doc"></div></div>');
   await page.addStyleTag({content:read('assets/css/main-20261118squareimages.css')});
   const fixtures=[true,false].map(sec=>({
     selector:sec?'.sec-paragraph':'.labelled-paragraph',
     text:Array.from([1,10,35],n=>'[paragraph'+(sec?' type=“sec”':'')+' label=“'+n+'” indent="true" /] '+('Word after word should wrap with a hanging indent. '.repeat(10))).join('\n')
   }));
   for(const media of ['screen','print']){
    await page.emulateMedia({media});
    for(const width of [280,620]) for(const f of fixtures){
     const a=await page.evaluate(({h,width,selector})=>{
      const sample=document.querySelector('#sample');
      sample.style.cssText='font:16px Arial;width:'+width+'px;text-align:left';
      sample.innerHTML=h;
      return Array.from(sample.querySelectorAll(selector),row=>{
       const box=row.getBoundingClientRect();
       const text=row.lastChild; const range=document.createRange();range.selectNodeContents(text);
       const lines=Array.from(range.getClientRects()).filter(r=>r.width>0);
       return lines.map(r=>r.left-box.left);
      });
     },{h:M.render(f.text,{paraNum:true,answerLines:'print'}).html,width,selector:f.selector});
     assert.equal(a.length,3,JSON.stringify({media,width,selector:f.selector}));
     for(const lines of a){
      assert.ok(lines.length>1,JSON.stringify(a));
      for(const l of lines)assert.ok(Math.abs(l-a[0][0])<0.5,JSON.stringify({media,width,a}));
     }
    }
   }
   console.log('PASS: first-line and wrapped x positions; 1, 10, 35; narrow, wide, screen and print');
  } finally{await browser.close();}
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
