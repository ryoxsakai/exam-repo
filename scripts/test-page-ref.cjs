const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.resolve(__dirname, '..'), repo = name => fs.readFileSync(path.join(root,name),'utf8');
const ctx = {};ctx.window=ctx;vm.runInNewContext(repo('assets/js/markup.js'),ctx);
const M=ctx.Markup;
const map = '[image src="/map.svg" alt="Map" size="full" id="map" /]';
const ref = '[page-ref target="map" format="the map on Page {n}" fallback="the map" /]';
const jp = '[page-ref target="map" format="{n}ページ" fallback="地図" /]';
assert.match(M.render('see '+ref+'. '+jp).html,/data-page-format="the map on Page \{n\}">the map<.*data-page-format="\{n\}ページ">地図</);
assert.match(M.render(map).html,/data-page-target="map".*src="\/map\.svg"/);
assert.equal(M.strip('see '+ref+'.').trim(),'see the map.');
assert.doesNotMatch(M.render('`'+ref+'`').html,/data-page-ref=/);
assert.doesNotMatch(M.render(ref.replace('Page {n}','Page 15')).html,/data-page-ref=/);
assert.doesNotMatch(M.render(ref.replace('target="map"','target="&quot; onclick=&quot;bad"')).html,/data-page-ref=/);
assert.equal(repo('assets/js/markup.js'),repo('assets/js/markup-20261115asterisk.js'));
console.log('PASS page-reference markup, safe fallback, format, image ID and strip');
if(process.argv.includes('--browser')) (async ()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
  const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||undefined});
  try {
    const page=await browser.newPage(), origin='https://page-ref.test';
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin) return route.fulfill({status:404,body:''});
      if(u.pathname==='/') return route.fulfill({contentType:'text/html',body:'<!doctype html><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      if(u.pathname==='/map.svg') return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="black"/></svg>'});
      const f=path.resolve(root,'.'+u.pathname);
      return f.startsWith(root+path.sep)&&fs.existsSync(f)?route.fulfill({path:f}):route.fulfill({status:404,body:''});
    });
    await page.goto(origin);
    await page.addScriptTag({content:repo('assets/js/print-booklet.js')});
    const result=await page.evaluate(async({lead,figure})=>{
      const area=document.querySelector('#print-area');
      const filler=('<p>'+('A short sentence prepares the next page of this printed question. ').repeat(10)+'</p>').repeat(35);
      area.innerHTML='<div class="print-cover" style="display:block;break-after:page">COVER</div><div class="print-q">FIRST '+lead+filler+'<div style="display:block;break-before:page">'+figure+'</div></div><div class="print-q" style="display:block;break-before:page">SECOND '+lead+'</div>';
      const frame=await PrintBooklet.prepare(area,{pageNumbers:true,answerLeft:true});
      const d=frame.contentDocument;
      const image=d.querySelector('[data-page-target]');
      const number=image?.closest('.pagedjs_page')?.querySelector('.booklet-folio')?.textContent;
      const refs=Array.from(d.querySelectorAll('.exam-page-ref'),x=>x.textContent);
      const fallback=Array.from(area.querySelectorAll('.exam-page-ref'),x=>x.textContent);
      return {number,refs,fallback};
    },{lead:M.render('Please see '+ref+'. '+jp).html,figure:M.render(map).html});
    assert.ok(Number(result.number)>1,JSON.stringify(result));
    assert.deepEqual(result.refs,['the map on Page '+result.number,result.number+'ページ','the map','地図'],JSON.stringify(result));
    assert.deepEqual(result.fallback,['the map','地図','the map','地図']);
    console.log('PASS page references share actual booklet folio incl. cover offset, scope and missing-target fallback');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
