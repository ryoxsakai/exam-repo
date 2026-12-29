const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root=path.resolve(__dirname,'..'), read=p=>fs.readFileSync(path.join(root,p),'utf8');
const M=require('../assets/js/markup.js');
const mark=(n,mode='parenthesis')=>`[mark label="${n}" mode="${mode}" /]`;
for(const [n,shown] of [['1','１'],['12','12'],['３','３'],['123','123']]){
 const s=mark(n), legacy=`([mark label="${n}" /])`;
 for(const opt of [{},{answerLines:'print'},{section:'リード文'}]){
  const r=M.render(s,opt);assert.deepEqual(r.warnings,[]);assert.equal(r.html,M.render(legacy,opt).html);
  assert.match(r.html,new RegExp(`blank-parentheses">\\(<span class="mark-number">${shown}<\\/span>\\)`));
  assert.equal(M.render(mark(n,'parentheses'),opt).html,r.html);
  assert.equal(M.render(mark(n,'boxed'),opt).html,M.render(`[mark label="${n}" /]`,opt).html);
  assert.equal(M.render(M.normalizeTags(s),opt).html,r.html);
 }
 assert.equal(M.strip(s).trim(),'');
}
assert.match(M.render(mark(12)+'.').html,/blank-with-tail.*blank-parentheses.*mark-number.*\)<\/span>\./);
assert.match(M.render('（[mark label="1" /]）').html,/blank-parentheses">（<span class="mark-number">１<\/span>）/);
for(const [n,shown] of [['1','１'],['12','12'],['３','３']]) { const r=M.render(mark(n,'bracket')); assert.deepEqual(r.warnings,[]); assert.match(r.html,/mark-number-bracket/); assert.ok(r.html.includes(shown)); assert.equal(M.strip(mark(n,'bracket')).trim(),''); }
for(const bad of [mark(1,'circle'),mark('A'), '[mark label="1" mode="parenthesis" mode="boxed" /]']) assert.ok(M.render(bad).warnings.some(w=>w.code==='invalid_tag'));
assert.doesNotMatch(M.render('`'+mark(1)+'`').html,/class="mark-number"/);
const ctx={document:{addEventListener(){}},UI:{el:()=>null,escapeHtml:String},Difficulty:{BAND_LABEL:{}},localStorage:{getItem:()=>null}};ctx.window=ctx;vm.createContext(ctx);
for(const name of ['store','markup','viewer'])vm.runInContext(read('assets/js/'+name+'.js').replace('document.addEventListener("DOMContentLoaded", init);','window.qa={buildPrintHtml,renumberPrintSections};'),ctx);
const fixture='{{リード文}}\n空欄'+mark(21)+'〜'+mark(22)+'の語を選べ。\n{{本文}}\nThe new sentence '+mark(21)+' has a mark. And '+mark(22)+'.\n'+mark(1)+'\n{{設問}}\n[mark label="21" /] [choice label="1" /] term';
const exam={questions:[{question_number:1,problem_text:fixture,answer_text:'[mark label="21" /] [circled label="1" /]'}]};
for(const renumber of [true,false]){
 const html=ctx.qa.buildPrintHtml(exam,{side:'question',renumber});assert.equal((html.match(/blank-parentheses/g)||[]).length,5);assert.equal((html.match(/mark-number">21</g)||[]).length,3);assert.match(html,/mark-number">22</);assert.doesNotMatch(html,/\[mark label|\uE170/);
}
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
assert.equal(read('assets/css/main.css'),read('assets/css/main-20261118squareimages.css'));
assert.match(read('assets/js/exam-tag-toolbar.js'),/括弧付きマーク.*\[mark label="1" mode="parenthesis" \/\]/);
console.log('PASS semantic mark wrappers, legacy, validation, print and no renumbering');
if(process.argv.includes('--browser')) (async()=>{
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'../panel/node_modules/playwright');const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||undefined});
 try{
  const page=await browser.newPage({viewport:{width:375,height:812}});const origin='https://mark-parenthesis.test';
  await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin||u.pathname.startsWith('/api/'))return route.fulfill({status:404,body:''});if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div class="exam-doc" id="view"></div><div id="print-area" class="print-out fs-sm lh-3"></div>'});const p=path.resolve(root,'.'+u.pathname);return p.startsWith(root+path.sep)&&fs.existsSync(p)?route.fulfill({path:p}):route.fulfill({status:404,body:''});});
  await page.goto(origin);await page.addScriptTag({path:path.join(root,'assets/js/print-booklet.js')});
  const html=M.render('A sentence with '+mark(21)+' and '+mark(22)+'. Other '+mark(12)+' text. [mark label="12" /]').html;
  await page.evaluate(html=>{document.querySelector('#view').innerHTML=html;document.querySelector('#print-area').innerHTML='<div class="print-part print-part-q"><div class="print-q"><div class="print-field"><div class="exam-doc">'+html+'</div></div></div></div>';},html);
  async function check(container){const result=await container.locator('.exam-doc, #view').first().evaluate(root=>{
    const marks=[...root.querySelectorAll('.mark-number')], base=marks.at(-1).getBoundingClientRect();
    return [...root.querySelectorAll('.blank-parentheses')].map(el=>{const m=el.querySelector('.mark-number'),r=m.getBoundingClientRect(),doc=el.ownerDocument,v=doc.defaultView,range=doc.createRange();range.selectNodeContents(el.firstChild);const l=range.getBoundingClientRect();range.selectNodeContents(el.lastChild);const t=range.getBoundingClientRect();const css=v.getComputedStyle(m);return {left:r.left-l.right,right:t.left-r.right,width:r.width,base:base.width,font:parseFloat(css.fontSize),nowrap:v.getComputedStyle(el).whiteSpace,height:r.height,baseHeight:base.height};});});
    assert.equal(result.length,3);for(const x of result){assert.ok(x.left>0.8&&x.right>0.8,JSON.stringify(x));assert.ok(Math.abs(x.left-x.right)<.5,JSON.stringify(x));assert.ok(Math.abs(x.left-.15*x.font)<.5,JSON.stringify(x));assert.ok(Math.abs(x.width-x.base)<.5&&Math.abs(x.height-x.baseHeight)<.5,JSON.stringify(x));assert.equal(x.nowrap,'nowrap');}}
  await check(page.locator('body')); // screen uses #view first
  await page.emulateMedia({media:'print'});await check(page.locator('#print-area'));
  await page.emulateMedia({media:'screen'});await page.setViewportSize({width:1280,height:1000});
  await page.evaluate(async()=>{const f=await PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:true});f.setAttribute('data-mark-parenthesis-test','true');});
  await check(page.frameLocator('[data-mark-parenthesis-test]').locator('.pagedjs_pages'));
  console.log('PASS symmetric geometry and same mark frame on screen, print and booklet');
  // Mixed inline ordering uses the actual mark frame width, on narrow and wide surfaces.
  const ordering=M.render('[order-slots mode="underline"][] [#29] [] [#30] [][/order-slots]\n\n[order-slots mode="underline" size="wide"][] [#29] [][/order-slots]\n\n[order-slots mode="underline"][] [] [][/order-slots]').html;
  const orderPage=await browser.newPage();
  await orderPage.setContent('<style>'+read('assets/css/main.css')+'</style><div id="print-area" class="exam-doc" style="display:block;font-size:24px">'+ordering+'</div>');
  for(const width of [375,1280]){
   await orderPage.setViewportSize({width,height:1000});
   for(const media of ['screen','print']){
    await orderPage.emulateMedia({media});
    const result=await orderPage.locator('#print-area').evaluate(root=>[...root.querySelectorAll('.order-slots')].map(group=>[...group.querySelectorAll('.mark-number,.blank-underline')].map(el=>({width:el.getBoundingClientRect().width,underline:el.classList.contains('blank-underline'),label:el.textContent,border:getComputedStyle(el).borderBottomWidth}))));
    assert.equal(result.length,3);assert.equal(result[0].length,5);
    const base=result[0][1].width;assert.ok(base>0);
    for(const x of result[0]){assert.ok(Math.abs(x.width-base)<.5,JSON.stringify(x));if(x.underline)assert.ok(parseFloat(x.border)>0);}
    assert.deepEqual(result[0].filter(x=>!x.underline).map(x=>x.label),['29','30']);
    assert.ok(result[1][0].width>result[1][1].width);
    assert.ok(result[2][0].width>base);
   }
  }
  console.log('PASS mixed ordering underline/mark widths at desktop/mobile size; explicit wide and standalone lines preserved');

  // Parenthesized cells and enclosed mark frames share a vertical centre.
  const parentPage=await browser.newPage();
  const parent=M.render('If you don’t mind, could I [order-slots mode="parenthesis"][]([#1])[][]([#2])[][/order-slots] the seminar?').html;
  await parentPage.setContent('<style>'+read('assets/css/main.css')+'</style><div id="print-area" class="exam-doc" style="display:block;font-size:24px">'+parent+'</div>');
  for(const width of [375,1280]){
   await parentPage.setViewportSize({width,height:1000});
   for(const media of ['screen','print']){
    await parentPage.emulateMedia({media});
    const cells=await parentPage.locator('#print-area').evaluate(root=>[...root.querySelectorAll('.order-slot')].map(el=>{
     const r=el.getBoundingClientRect(),b=el.querySelector('.blank-parenthesis'),m=el.querySelector('.mark-number'),br=b.getBoundingClientRect(),mr=m?.getBoundingClientRect(),edges=[...b.querySelectorAll('.blank-edge')].map(x=>x.getBoundingClientRect());
     return {width:r.width,center:r.top+r.height/2,blankCenter:br.top+br.height/2,markCenter:mr?mr.top+mr.height/2:null,label:m?.textContent,align:getComputedStyle(el).verticalAlign,font:parseFloat(getComputedStyle(el).fontSize),left:edges[0].left,right:edges[1].right,markLeft:mr?.left,markRight:mr?.right,innerLeft:edges[0].right,innerRight:edges[1].left};
    }));
    assert.equal(cells.length,6);assert.deepEqual(cells.filter(x=>x.label).map(x=>x.label),['１','２']);
    for(const c of cells){assert.ok(c.width>0);assert.equal(c.align,'middle');assert.ok(Math.abs(c.center-c.blankCenter)<.5,JSON.stringify(c));if(c.markCenter!==null){assert.ok(Math.abs(c.center-c.markCenter)<.5,JSON.stringify(c));assert.ok(c.markLeft>=c.innerLeft-.5&&c.markRight<=c.innerRight+.5,JSON.stringify(c));}}
    for(let i=1;i<cells.length;i++){const a=cells[i-1],b=cells[i];if(Math.abs(a.center-b.center)<.5)assert.ok(b.left-a.right>=.25*b.font-.5,JSON.stringify([a,b]));}
   }
  }
  await parentPage.close();
  console.log('PASS parenthesized order cells: vertical centers, adjacent spacing, marks kept inside parentheses');

 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
