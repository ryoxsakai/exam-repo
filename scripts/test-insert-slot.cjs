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
 assert.match(r.html,/<span class="blank-badge">3<\/span>/);
 assert.match(r.html,/class="choice-inline/);
 assert.doesNotMatch(r.html,/label=“a”/);
}
assert.match(M.render('[insert-slot label=“a”/] Body').html,/class="insert-slot"/);
assert.equal(M.strip('Before [insert-slot label=“a”/] after.').replace(/\s+/g,' '),'Before after.');
for(const literal of ['`[insert-slot label="a"/]`','[annotation]\n[insert-slot label=“a”/]\n[/annotation]','[insert-slot label=“ab”/]','[insert-slot label="&quot;"/]','[insert-slot label=“a”]','[insert-slot label="a" label="b"/]']) {
 assert.doesNotMatch(M.render(literal).html,/class="insert-slot"/);
}
assert.equal(fs.readFileSync(path.join(__dirname,'../assets/js/markup.js'),'utf8'),fs.readFileSync(path.join(__dirname,'../assets/js/markup-20261115asterisk.js'),'utf8'));
if(!process.argv.includes('--browser')) {
 console.log('PASS: insertion slots, legacy paragraph labels, visible literals, extracted text and print markup');
} else (async()=>{
 const {chromium}=require('../panel/node_modules/playwright');
 const b=await chromium.launch();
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
  console.log('PASS: inline square, centered label, no radius, black print border');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
