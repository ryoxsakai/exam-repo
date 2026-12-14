const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const markup = require('../assets/js/markup.js');
const table = '| 項目 | Score |\n| :--- | ---: |\n| 例 | **42** |';
const tagged = borders => '[table borders="' + borders + '"]\n' + table + '\n[/table]';
const two = '[columns count="2" widths="2:1"]\n[column]\nLEFT\n' + tagged('none') +
  '\n[/column]\n[column]\nRIGHT\n[image src="https://example.test/figure.png" alt="Chart" /]\n[/column]\n[/columns]';
const three = '[columns widths="1:1:1" count="3"]\n[column]\nONE\n[/column]\n[column]\nTWO\n[/column]\n[column]\nTHREE\n[/column]\n[/columns]';
assert(!markup.render(table).html.includes('exam-table-tagged'));
for (const border of ['all','rows','none']) {
  const result = markup.render(tagged(border));
  assert.deepEqual(result.warnings, []);
  assert(result.html.includes('exam-table-borders-' + border));
  assert(result.html.includes('text-align:right'));
  assert(result.html.includes('<strong>42</strong>'));
  assert(!markup.strip(tagged(border)).includes('[table'));
}
const legacy = '[table borders="none"]\n| | X | Y |\n| --- | --- | --- |\n' +
  '|\n((1)) | first |  |\n|\n((2)) | left | right |\n[/table]';
const joined = legacy.replace(/\|\n\(\(/g, '| ((');
assert.deepEqual(markup.render(legacy).warnings, []);
assert.equal(markup.render(legacy).html, markup.render(joined).html);
assert.equal(markup.normalizeTags(legacy), legacy);
assert.equal((markup.render(legacy).html.match(/<td>/g) || []).length, 6);
assert(markup.render(legacy).html.includes('<td>first</td><td></td>'));
for (const suspect of [
  legacy.replace('none', 'rows'), legacy.replace('none', 'all'),
  legacy.replace('((2))', '((4))'), legacy.replace('right |', 'right | extra |'),
  legacy.replace('((1))', 'text'), legacy.replace('|\n((2))', '| ((2))'),
  legacy.replace('| | X', '| A | X'), legacy.replace('((2))', '| ((2))'),
]) {
  assert(markup.render(suspect).warnings.length, suspect);
}
assert(markup.render('[table]\n' + table + '\n[/table]').html.includes('exam-table-borders-all'));
assert(markup.normalizeTags(three).startsWith('[columns count="3" widths="1:1:1"]'));
assert.deepEqual(markup.render(two).warnings, []);
assert(markup.render(two).html.includes('exam-column-weight-2'));
assert(markup.render(two).html.includes('alt="Chart"'));
assert(!markup.strip(two).includes('[column'));
assert.equal((markup.render(three).html.match(/class="exam-column /g)||[]).length,3);
for (const invalid of [
  tagged('grid'), '[table borders="none"]\n' + table,
  '[table]\n|Head|Number|\n|---|---|\n|Extra|7|Do not drop|\n[/table]',
  two.replace('count="2"', 'count="3"'), two.replace('2:1', '2'),
  two.replace('2:1', '2:1;display:none'), two.replace('[column]\nLEFT', '[column]\n[column]\nLEFT'),
]) {
  const result=markup.render(invalid);
  assert(result.warnings.length, invalid);
  assert(!result.html.includes('exam-columns '), invalid);
  assert(!result.html.includes('exam-table-tagged') || invalid.startsWith('[columns'), invalid);
}
const wordBank = '[word-bank columns="2"]\napply\napprove\n[/word-bank]';
const pronunciation = '[pronunciation][syllable label="1"]ca[/syllable][syllable label="2"]ble[/syllable][/pronunciation]';
const sound = '下線部の発音\n\nt__oe__\n' + two.replace('LEFT', 't__oe__\n' + wordBank).replace('RIGHT', pronunciation);
const validationWarnings = [];
const normalizedSound = markup.normalizeTags(sound, validationWarnings);
assert.deepEqual(validationWarnings, [], 'Settings validation accepts both column children');
assert.equal(markup.normalizeTags(normalizedSound), normalizedSound);
const soundRender = markup.render(sound);
assert.deepEqual(soundRender.warnings, []);
assert.equal((soundRender.html.match(/t<u>oe<\/u>/g) || []).length, 2);
assert(soundRender.html.includes('exam-pronunciation'));
assert(soundRender.html.includes('exam-word-bank'));
assert(markup.render(two.replace('LEFT', 't__oe__')).html.includes('<sub class="underline-marker">t</sub>'));
assert(markup.render(two.replace('LEFT', 't__oe__'), {phoneticWords:true}).html.includes('t<u>oe</u>'));
for (const notAllowed of [
  '[boxed]\n' + wordBank + '\n[/boxed]',
  '[bold]' + pronunciation + '[/bold]',
  two.replace('LEFT', pronunciation.replace('label="2"', 'label="0"')),
]) {
  const warnings = [];
  markup.normalizeTags(notAllowed, warnings);
  assert(warnings.length, notAllowed);
}

const literal = String.fromCharCode(96).repeat(3);
assert(!markup.render(literal+'\n'+tagged('none')+'\n'+literal).html.includes('exam-table-tagged'));
assert(!markup.render(':::注釈\n'+two+'\n:::').html.includes('exam-columns '));
assert(!markup.render(two.replace('LEFT',literal+'\n[answer-lines rows="2" /]\n'+literal),{answerLines:'print'}).html.includes('print-writing-space'));
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
assert.equal(read('assets/css/main.css'),read('assets/css/main-20261118squareimages.css'));
console.log('PASS: compatibility, table alignment, nested table, safe fallback, literal blocks and paired assets');

if (process.env.RUN_BROWSER === '1') (async()=>{
  const {chromium} = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
  const browser = await chromium.launch({headless:true,...(process.env.PANEL_CHROMIUM ? {executablePath:process.env.PANEL_CHROMIUM} : {})});
  try {
    const page=await browser.newPage();
    const sample=markup.render(two.replace(/\n\[image .+\n/,'\n')+'\n'+three+'\n'+tagged('rows')+'\n'+tagged('all')+'\n'+table).html;
    const fixture='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main.css"><script src="/assets/js/print-booklet.js"></script><main id="print-area" class="print-out exam-doc" style="display:block">'+sample+'</main>';
    const origin='https://exam-layout-tags.test';
    await page.route(origin+'/**', route=>{
      const rel=new URL(route.request().url()).pathname;
      return rel==='/' ? route.fulfill({contentType:'text/html',body:fixture}) :
        route.fulfill({contentType:rel.endsWith('.css')?'text/css':'application/javascript',body:read('.'+rel)});
    });
    await page.goto(origin);
    const measure=el=>Array.from(el.children, n=>{const b=n.getBoundingClientRect();return [b.x,b.y,b.width];});
    const pair=page.locator('.exam-columns-2'), triple=page.locator('.exam-columns-3');
    const borders=el=>{const s=el.ownerDocument.defaultView.getComputedStyle(el);return [s.borderLeftWidth,s.borderBottomWidth];};
    const cells=[['none','0px','0px'],['rows','0px','1px'],['all','1px','1px']];
    async function confirmBorders(scope) {
      for(const [mode,left,bottom] of cells) assert.deepEqual(await scope.locator('.exam-table-borders-'+mode+' td').first().evaluate(borders),[left,bottom]);
    }
    await page.locator('#print-area').evaluate(el=>{el.style.width='680px'});
    let [l,r]=await pair.evaluate(measure);
    assert(Math.abs(l[2]/r[2]-2)<.01 && l[1]===r[1]);
    assert.equal(new Set((await triple.evaluate(measure)).map(x=>x[1])).size, 1);
    await confirmBorders(page);
    await page.locator('#print-area').evaluate(el=>{el.style.width='300px'});
    [l,r]=await pair.evaluate(measure);
    assert.equal(l[0],r[0]); assert.equal(l[2],r[2]); assert(l[1]<r[1]);
    assert.equal(new Set((await triple.evaluate(measure)).map(x=>x[1])).size, 3);
    await page.locator('#print-area').evaluate(el=>{el.style.width=''});
    await page.emulateMedia({media:'print'});
    await confirmBorders(page);
    const pdf=await page.pdf({format:'A4',printBackground:false});
    assert.equal(Buffer.from(pdf).subarray(0,4).toString(),'%PDF');
    if(process.env.LAYOUT_PDF) fs.writeFileSync(process.env.LAYOUT_PDF,pdf);
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:true}));
    const booklet=page.frameLocator('iframe[title="冊子印刷用ドキュメント"]');
    await confirmBorders(booklet);
    [l,r]=await booklet.locator('.exam-columns-2').evaluate(measure);
    assert(l[1]===r[1] && Math.abs(l[2]/r[2]-2)<.01);
    assert.equal(await booklet.locator('.exam-columns-3 .exam-column').count(),3);
    await page.locator('#print-area').evaluate((el,html)=>{el.innerHTML=html},soundRender.html.replace(/<img\b[^>]*>/g,""));
    async function confirmSound(scope) {
      assert.equal(await scope.locator('.exam-column .underline-marker').count(),0);
      assert.equal(await scope.locator('.exam-column u').first().textContent(),'oe');
      assert.equal(await scope.locator('.exam-column .exam-pronunciation-unit').count(),2);
      assert.equal(await scope.locator('.exam-column .word-bank [role="listitem"]').count(),2);
    }
    await confirmSound(page);
    await page.emulateMedia({media:'print'});
    await confirmSound(page);
    assert.equal(Buffer.from(await page.pdf({format:'A4',printBackground:false})).subarray(0,4).toString(),'%PDF');
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:true}));
    await confirmSound(page.frameLocator('iframe[title="冊子印刷用ドキュメント"]').last());
    const longSource='[columns count="2"]\n[column]\n' +
      Array.from({length:60},(_,i)=>'LEFTLINE'+i+' content.').join('\n') +
      '\n[/column]\n[column]\n' + Array.from({length:60},(_,i)=>'RIGHTLINE'+i+' content.').join('\n') + '\n[/column]\n[/columns]';
    await page.locator('#print-area').evaluate((el,html)=>{el.innerHTML=html},markup.render(longSource).html);
    await page.evaluate(()=>PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:true}));
    const longPrinted=page.frameLocator('iframe[title="冊子印刷用ドキュメント"]').last();
    assert.equal(await longPrinted.locator('.exam-column .blk').count(),120,'Multipage booklet keeps all paragraphs');
    console.log('PASS: wide/narrow columns, ordinary A4 PDF and booklets retain geometry and selected borders');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
