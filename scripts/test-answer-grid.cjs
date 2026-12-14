const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const origin = 'https://exam-answer-grid.test';
const css = 'assets/css/main-20261118squareimages.css';
const markup = 'assets/js/markup-20261115asterisk.js';
const M = require('../assets/js/markup.js');
const symbol = '[answer-grid type="symbol" labels="1-4" /]';
const word = '[answer-grid type="word" labels="ア-オ" /]';
const sentence = '[answer-grid type="sentence" labels="1-14" rows="2" style="line" /]';
const reference = "[answer-lines::1]";
const sample = [symbol, word, sentence, reference].join('\n');
function readBorders(scope) {
  // CSS border widths are snapped to device pixels. Zoom only after laying
  // out the fixture to distinguish .5pt and 1pt on DPR=1.
  const view = scope.ownerDocument.defaultView;
  const grids = [...scope.querySelectorAll('.print-answer-grid')].filter(grid=>grid.querySelector('.answer-grid-cell'));
  const ref = scope.querySelector('.print-writing-space');
  for (const el of [...grids, ref]) el.style.zoom = '3';
  const width = (el, side) => parseFloat(view.getComputedStyle(el)['border'+side+'Width']);
  const symbolCells = grids.find(grid=>grid.dataset.type==='symbol').querySelectorAll('.answer-grid-cell');
  const wordCells = grids.find(grid=>grid.dataset.type==='word').querySelectorAll('.answer-grid-cell');
  const lineCell = grids.find(grid=>grid.dataset.style==='line').querySelector('.answer-grid-cell');
  const label = symbolCells[0].querySelector('.answer-grid-label');
  const data = {
    sameOutline: [[symbolCells[0],'Top'], [symbolCells[0],'Left'], [symbolCells[3],'Right'],
      [wordCells[2],'Bottom'], [wordCells[4],'Right'], [wordCells[4],'Bottom']]
      .every(([el, side])=>width(el,side)===width(ref,side) && width(el,side)>0),
    thinInside: width(wordCells[1],'Bottom')===width(label,'Bottom') &&
      width(label,'Bottom')>0 && width(label,'Bottom')<width(ref,'Bottom') &&
      width(symbolCells[1],'Left')===width(label,'Bottom'),
    lineUnframed: width(lineCell,'Top')===0 && width(lineCell,'Left')===0 &&
      width(lineCell.querySelector('.answer-grid-rule'),'Bottom')===width(label,'Bottom')
  };
  for (const el of [...grids, ref]) el.style.removeProperty('zoom');
  return data;
}
const expectedBorders = {sameOutline:true, thinInside:true, lineUnframed:true};
const print = text => M.render(text, {answerLines:'print'}).html;
assert.equal(M.normalizeTags(sample), sample);
assert(!M.render(sample).html.includes('answer-grid'));
assert(!M.strip(sample).trim());
for (const [range,expected] of [['1-3,5,7','12357'],['ア-オ','アイウエオ'],['あ-お','あいうえお'],
  ['A-C,a-c,①-③','ABCabc①②③'],['21-23','212223'],['A,C,エ,オ','ACエオ']]) {
  const html = print(symbol.replace('1-4',range));
  assert.equal([...html.matchAll(/class="answer-grid-label">([^<]+)/g)].map(m=>m[1]).join(''), expected);
}
for (const attr of ['labels="4-1"','labels="A-z"','labels="1-101"','count="0"','labels="ア-カ" count="2"',
  'labels="1,,3"', 'count="2" rows="0"', 'count="1" columns="11"', 'count="1" style="bad"']) {
  const warnings = [];
  const tag = '[answer-grid type="word" '+attr+' /]';
  M.normalizeTags(tag,warnings);
  assert.equal(warnings.length,1,tag);
  assert(!print(tag).includes('answer-grid-cell'));
}
assert(!print('inline '+symbol).includes('answer-grid-cell'));
assert(!print('`'+word+'`').includes('answer-grid-cell'));
const phrase = print('[answer-grid type="phrase" count="4" columns="2" /]');
assert.equal(phrase.match(/answer-grid-cell/g).length,4);
assert(!phrase.includes('answer-grid-label'));
assert(print('[answer-lines rows="3" /]\n[answer-box max="20" /]').includes('print-answer-box-cell'));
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
    await page.evaluate(sample=>{
      const hidden=Markup.render(sample,{answerLines:'placeholder'}).html;
      document.querySelector('#screen').innerHTML=hidden;
      document.querySelector('#print-area').innerHTML='<div class="print-exam-q">'+Markup.render(sample,{answerLines:'print'}).html+'</div>';
    },sample);
    assert.equal(await page.locator('#screen .print-answer-grid:visible').count(),0);
    await page.emulateMedia({media:'print'});
    const sizes=await page.locator('#print-area .answer-grid-row').evaluateAll(rows=>rows.map(row=>[
      row.children.length,Math.round(row.querySelector('.answer-grid-space').getBoundingClientRect().height*25.4/96),
      row.scrollWidth>row.clientWidth+1]));
    assert.deepEqual(sizes.slice(0,3),[[4,9,false],[3,11,false],[2,11,false]]);
    assert(sizes.slice(3).every(([n,h,overflow])=>n===1&&h===30&&!overflow));
    assert.deepEqual(await page.locator('#print-area').evaluate(readBorders), expectedBorders);
    const pdf=await page.pdf({format:'A4',printBackground:true});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
    await page.emulateMedia({media:'screen'});
    const book=await page.evaluate(async()=>{
      const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{answerLeft:false,pageNumbers:true});
      const doc=frame.contentDocument;
      return [...doc.querySelectorAll('.pagedjs_page')].map(page=>[...page.querySelectorAll('.answer-grid-cell')].map(cell=>[
        cell.querySelector('.answer-grid-label')?.textContent,cell.querySelectorAll('.answer-grid-rule').length
      ]));
    });
    assert(book.filter(p=>p.length).length>=2);
    assert.deepEqual(book.flat(),[...Array.from('1234アイウエオ',v=>[v,1]),...Array.from({length:14},(_,i)=>[String(i+1),2])]);
    const frame=page.frames().find(f=>f.parentFrame()===page.mainFrame());
    assert.deepEqual(await frame.locator('body').evaluate(readBorders),expectedBorders);
    console.log('Answer grid validation, print layout and booklet pagination passed.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
