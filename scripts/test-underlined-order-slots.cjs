#!/usr/bin/env node
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const M=require(path.join(root,'assets/js/markup-20261115asterisk.js'));
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const css=fs.readFileSync(path.join(root,'assets/css/main-20261118squareimages.css'),'utf8').replace(/@import[^;]+;/g,'');
const under='[underlined label="(A)"][order-slots mode="parenthesis"][][ア][][イ][][/order-slots][/underlined]';
const unadorned='[order-slots mode="parenthesis"][][ア][][イ][][/order-slots]';
const ordinary='[underlined]ordinary marked words[/underlined]';
const boxed='[underlined][order-slots mode="boxed"][][1][][/order-slots][/underlined]';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-dev-shm-usage','--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:900,height:400}});
  const html=[under,unadorned,ordinary,boxed].map((s,n)=>'<div id="case'+n+'" class="exam-doc" style="font-size:18px;line-height:1.8;margin:20px 40px">'+M.render(s,{section:'本文'}).html+'</div>').join('');
  await page.setContent('<style>'+css+'</style>'+html);
  const result=await page.evaluate(()=>{
   function inspect(n){
    return [...document.querySelectorAll('#case'+n+' .order-slot')].map(slot=>{
     let st=getComputedStyle(slot,'::after'),rc=slot.getBoundingClientRect();
     return {content:st.content,width:parseFloat(st.borderBlockEndWidth)||0,style:st.borderBlockEndStyle,left:rc.left+(parseFloat(st.left)||0),right:rc.right-(parseFloat(st.right)||0),top:rc.top,height:rc.height};
    });
   }
   return {under:inspect(0),plain:inspect(1),boxed:inspect(3),ordinary:getComputedStyle(document.querySelector('#case2 u')).textDecorationLine};
  });
  assert.equal(result.under.length,5);
  for(const x of result.under){assert.equal(x.content,'""');assert.ok(x.width>0);assert.equal(x.style,'solid')}
  for(let i=1;i<result.under.length;i++){assert.ok(Math.abs(result.under[i].left-result.under[i-1].right)<1,JSON.stringify(result.under))}
  for(const x of [...result.plain,...result.boxed]){assert.equal(x.content,'none');assert.equal(x.width,0)}
  assert.equal(result.ordinary,'underline');
  await page.emulateMedia({media:'print'});
  console.log('5 joined stroke pieces; nonunderlined/boxed groups untouched; ordinary underline unchanged');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
