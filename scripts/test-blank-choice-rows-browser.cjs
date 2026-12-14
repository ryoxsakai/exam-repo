const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const origin = 'https://exam-blank-choice.test';
const css = 'assets/css/main-20261118squareimages.css';
const markup = 'assets/js/markup-20261115asterisk.js';
const sample = [
  '空欄[[Ⅰ]]　((A)) A long option that must wrap even when four columns are visible　((B)) second　((C)) third　((D)) fourth',
  '空欄[[Ⅱ]]　[choice label="A" /] first　[choice label="B" /] second　[choice label="C" /] third　[choice label="D" /] fourth',
  '空欄[[Ⅲ]]　((a)) 1st　((b)) 2nd　((c)) 3rd　((d)) 4th'
].join('\n');
const invalid = sample.split('\n')[0] + '\n空欄[[Ⅱ]]　((A)) a　((C)) c　((B)) b　((D)) d';
const actual = process.env.EXAM_BLANK_CHOICE_FIXTURE ?
  JSON.parse(fs.readFileSync(process.env.EXAM_BLANK_CHOICE_FIXTURE, 'utf8')).split('{{設問}}')[1].split('{{2}}')[0] : '';
(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox'],
    ...(process.env.PANEL_CHROMIUM ? {executablePath:process.env.PANEL_CHROMIUM} : {})});
  try {
    const page = await browser.newPage({viewport:{width:1000,height:920}});
    await page.route(origin+'/**', async route => {
      const rel = new URL(route.request().url()).pathname.slice(1);
      if (!rel) return route.fulfill({contentType:'text/html',body:
        '<!doctype html><meta charset=utf-8><link rel="stylesheet" href="'+css+'"><script src="'+markup+'"></script><script src="assets/js/print-booklet.js"></script><div id="screen" class="exam-doc"></div><div id="print-area" class="print-out"></div>'});
      const file=path.resolve(root,rel);
      assert(file.startsWith(root+path.sep));
      return fs.existsSync(file) ? route.fulfill({contentType:rel.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(file)}) : route.fulfill({status:404,body:''});
    });
    await page.goto(origin);
    const result = await page.evaluate(({sample,invalid,actual})=>{
      const screen=document.querySelector('#screen');
      screen.innerHTML=[sample,invalid,actual].map(text=>'<section>'+Markup.render(text).html+'</section>').join('');
      document.querySelector('#print-area').innerHTML='<div class="print-exam-q">'+Markup.render(actual||sample).html+'</div>';
      return [820,390,220].map(w=>{
        screen.style.width=w+'px';
        return [...screen.children].map(s=>[...s.querySelectorAll('.exam-blank-choice-options')].map(g=>[
          getComputedStyle(g).gridTemplateColumns.split(' ').length,
          [...g.children].map(x=>x.getBoundingClientRect().x),
          [...g.querySelectorAll('.exam-blank-choice-text')].map(x=>x.textContent),
          g.scrollWidth > g.clientWidth+1
        ]));
      });
    },{sample,invalid,actual});
    for(const [i,r] of result.entries()){
      assert.equal(r[0].length,3);
      assert.equal(r[1].length,0,'Out-of-order choices may not be consumed');
      if(actual) assert.equal(r[2].length,7);
      for(const group of r.filter(x=>x.length)) {
        assert(group.every(x=>x[0]===[4,2,1][i] && x[2].length===4 && !x[3]));
        assert(group.every(x=>JSON.stringify(x[1])===JSON.stringify(group[0][1])),'Options share column starts');
      }
      assert.deepEqual(r[0][1][2],['first','second','third','fourth']);
    }
    await page.emulateMedia({media:'print'});
    const pdf=await page.pdf({format:'A4',printBackground:true});
    assert(pdf.subarray(0,4).toString()==='%PDF');
    assert.equal(await page.locator('#print-area .exam-blank-choice-options').count(),actual?7:3);
    await page.emulateMedia({media:'screen'});
    const book=await page.evaluate(async()=>{
      const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{answerLeft:false,pageNumbers:true});
      return [...frame.contentDocument.querySelectorAll('.pagedjs_page .exam-blank-choice-options')].map(x=>[
        x.children.length,frame.contentWindow.getComputedStyle(x).gridTemplateColumns.split(' ').length,
        [...x.children].map(c=>c.getBoundingClientRect().x-x.getBoundingClientRect().x),x.scrollWidth>x.clientWidth+1
      ]);
    });
    assert.equal(book.length,actual?7:3);
    assert(book.every(x=>x[0]===4&&x[1]>=2&&!x[3]&&JSON.stringify(x[2])===JSON.stringify(book[0][2])));
    console.log('Blank options: 4/2/1 shared columns, no clipping, normal print and booklet pass.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
