const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
global.window={};require('../assets/js/markup.js');
const M=window.Markup;
const src='[2] Before [insert-slot label=“a”/] after. [insert-slot label="b" /] Tail. [blank]3[/blank] ((c))';
for(const opts of [{paraNum:true},{paraNum:true,answerLines:'print'}]) {
 const r=M.render(src,opts);
 assert.deepEqual(r.warnings,[]);
 assert.match(r.html,/<span class="para-badge">2<\/span>/);
 assert.match(r.html,/<span class="insert-slot">a<\/span>/);
 assert.match(r.html,/<span class="insert-slot">b<\/span>/);
 assert.match(r.html,/<span class="blank-badge">３<\/span>/);
 assert.match(r.html,/class="choice-inline/);
 assert.doesNotMatch(r.html,/label=“a”/);
}
assert.match(M.render('[insert-slot label=“a”/] Body').html,/class="insert-slot"/);
assert.equal(M.strip('Before [insert-slot label=“a”/] after.').replace(/\s+/g,' '),'Before after.');
for(const literal of ['`[insert-slot label="a"/]`','[annotation]\n[insert-slot label=“a”/]\n[/annotation]','[insert-slot label=“ab”/]','[insert-slot label="&quot;"/]','[insert-slot label=“a”]','[insert-slot label="a" label="b"/]']) {
 assert.doesNotMatch(M.render(literal).html,/class="insert-slot"/);
}
const picture='itself. [insert-slot label="1" mode="parenthesis" circled="true" /] Then it spreads.';
const candidates=[
  picture,
  'system?[insert-slot label="3" mode="parenthesis" circled="true" /]From there they can be coughed out.',
  'people!　　[insert-slot label="4" mode="parenthesis" circled="true" /]  The researchers described this.',
  '“It ended.” [insert-slot label="a" /] Next comes the second sentence.',
  '__It ended.__ [insert-slot label="Ⅲ" /] **Next** comes the second sentence.',
  'It ended. （[[1]]） The researchers continued.',
];
for (const text of candidates) for(const opts of [undefined,{answerLines:'print'}]) {
  const rendered=M.render(text,opts);
  assert.deepEqual(rendered.warnings,[]);
  assert.match(rendered.html,/&nbsp;&nbsp;<span class="(?:blank-badge insert-slot-parenthesis|insert-slot|blank-parentheses)/,text);
  assert.match(rendered.html,/<\/span>&nbsp;&nbsp;(?:<strong>)?[A-Z]/,text);
}
for (const text of [
  'Dr. [insert-slot label="1" mode="parenthesis" /] Smith arrived.',
  'They are [insert-slot label="1" mode="parenthesis" /] Usually well informed.',
  'It ended. [insert-slot label="1" mode="parenthesis" /] but it restarted.',
  'It ended. [insert-slot label="1" mode="parenthesis" /], Then it restarted.',
  'It ended. [insert-slot label="1" mode="parenthesis" /]',
  '[insert-slot label="1" mode="parenthesis" /] Then it spread.',
  'Audience (not an insertion point) received it.',
]) assert.doesNotMatch(M.render(text).html,/<\/span>&nbsp;&nbsp;/,text);
assert.match(M.render(picture).html,/>①<\/span>/);
assert.equal(fs.readFileSync(path.join(__dirname,'../assets/js/markup.js'),'utf8'),fs.readFileSync(path.join(__dirname,'../assets/js/markup-20261115asterisk.js'),'utf8'));
if(!process.argv.includes('--browser')) {
 console.log('PASS: insertion slots, legacy paragraph labels, visible literals, extracted text and print markup');
} else (async()=>{
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
 const b=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||undefined});
 try {
  const page=await b.newPage();
  await page.setContent('<div id="print-area" style="display:block!important"><div class="exam-doc">'+M.render(src).html+'</div></div>');
  await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../assets/css/main-20261118squareimages.css'),'utf8')});
  for(const media of ['screen','print']){
   await page.emulateMedia({media});
   const boxes=await page.locator('.insert-slot').evaluateAll(xs=>xs.map(x=>{
    const s=getComputedStyle(x), r=x.getBoundingClientRect();
    return {label:x.textContent,width:r.width,height:r.height,radius:s.borderRadius,border:s.borderTopWidth,style:s.borderTopStyle,color:s.borderTopColor,display:s.display,align:s.alignItems,justify:s.justifyContent};
   }));
   assert.deepEqual(boxes.map(b=>b.label),['a','b']);
   for(const v of boxes) {
    assert.ok(v.width>0&&Math.abs(v.width-v.height)<.5,JSON.stringify(v));
    assert.equal(v.radius,'0px');
    assert.ok(parseFloat(v.border)>=1,JSON.stringify(v));
    assert.equal(v.style,'solid');
    assert.equal(v.display,'inline-flex');
    assert.equal(v.align,'center');assert.equal(v.justify,'center');
    if(media==='print')assert.equal(v.color,'rgb(0, 0, 0)');
   }
  }
  for(const width of [375,1024]) for(const media of ['screen','print']) {
   await page.setViewportSize({width,height:760});
   await page.emulateMedia({media});
   await page.setContent('<div id="print-area" style="display:block!important"><div class="exam-doc" style="font:18px/1.5 Georgia">'+M.render(picture).html+'</div></div>');
   await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../assets/css/main-20261118squareimages.css'),'utf8')});
   const gaps=await page.locator('.insert-slot-parenthesis').evaluate(slot=>{
     const before=slot.previousSibling, after=slot.nextSibling;
     const left=document.createRange(),right=document.createRange();
     left.setStart(before,before.textContent.length-2);left.setEnd(before,before.textContent.length);
     right.setStart(after,0);right.setEnd(after,2);
     return {left:left.getBoundingClientRect().width,right:right.getBoundingClientRect().width};
   });
   assert(gaps.left>0 && Math.abs(gaps.left-gaps.right)<.1,JSON.stringify({width,media,gaps}));
   if(media==='print') assert((await page.pdf({format:'A4'})).length>1000);
  }
  console.log('PASS: centered square slots and equal measured gaps around sentence insertion on desktop, mobile and print');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
