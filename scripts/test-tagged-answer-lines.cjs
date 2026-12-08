const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ctx = { console, document: {addEventListener() {}}, localStorage: {getItem: () => null}, UI: {el: () => null, escapeHtml: s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')} };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['store', 'markup', 'difficulty', 'viewer']) {
  const src = fs.readFileSync(path.join(root, 'assets/js', f + '.js'), 'utf8');
  vm.runInContext(src.replace('document.addEventListener("DOMContentLoaded", init);', 'window.example = {buildPrintHtml, renderField};'), ctx);
}
const {Markup, example} = ctx;
const tagged = [
  '{{設問}}',
  '{{問1}} 次の日本語を英語に直しなさい。',
  '[answer-lines::3]',
  '{{問2}} 次の英文を日本語に訳しなさい。',
  '[answer-lines::7]',
  '{{解答}}',
  'Model response',
  '[answer-lines::4]'
].join('\n');
const counts = html => [...html.matchAll(/aria-label="(?:英作文の)?解答欄（(\d+)行）"/g)].map(x => Number(x[1]));
const exam = {id: 11, university_name:'合成大学', year:2026, schedule:'前期', questions:[
  {question_number:1, category:'和訳', problem_text:tagged},
  {question_number:2, category:'英作文', problem_text:'{{問題}}\nDescribe an object.\n[answer-lines::12]'},
  {question_number:3, category:'英作文', problem_text:'{{問題}}\nDescribe a place.'}
]};
const opts = {writingSpace: true, writingLines: 5};
const html = example.buildPrintHtml(exam, opts, false);
assert.deepEqual(counts(html), [3,7,12,5]);
assert.deepEqual(counts(example.buildPrintHtml(exam, {...opts, writingSpace:false}, false)), [3,7,12]);
assert.deepEqual(counts(example.buildPrintHtml(exam, {...opts, side:'answer', optimizeAnswers:true}, false)), []);
assert(!html.includes('[answer-lines::'));
assert(html.indexOf('問1') < html.indexOf('（3行）') && html.indexOf('（3行）') < html.indexOf('問2'));
assert.equal((html.match(/class="print-writing-line"/g)||[]).length, 27);
assert.equal(Markup.render('[answer-lines::5]').html, '');
assert.deepEqual(counts(Markup.render('[answer-lines::100]', {answerLines:'print'}).html), [100]);
for (const bad of ['[answer-lines::0]','[answer-lines::-5]','[answer-lines::101]','[answer-lines::2.5]','inline [answer-lines::5]','```\n[answer-lines::5]\n```',':::注釈\n[answer-lines::5]\n:::']) {
  const doc = Markup.render(bad, {answerLines:'print'}).html;
  assert.deepEqual(counts(doc), []);
  assert(doc.includes('[answer-lines::'));
}
assert(example.renderField('設問', '', tagged, null).includes('hidden data-print-answer-lines="3"'));
assert(!example.renderField('解説', '', '[answer-lines::5]', null).includes('data-print-answer-lines'));
console.log('PASS: exact and ordered rows, multiple tags, default fallback, validity, literals and hidden viewer placeholders');

if (process.env.RUN_BROWSER === '1') {
  const {chromium} = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
  const origin = 'https://exam-answer-lines.test';
  (async () => {
    const browser = await chromium.launch({headless:true});
    try {
      const page = await browser.newPage();
      page.on("pageerror", e => console.error(e.message));

      const long = Markup.render('[answer-lines::65]', {answerLines:'print'}).html;
      const fixture = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><script src="/assets/js/print-booklet.js"></script><main id="print-area" class="print-out">' + html + long + '</main>';
      await page.route(origin+'/**', async route => {
        const rel=new URL(route.request().url()).pathname;
        if (rel==='/') return route.fulfill({contentType:'text/html',body:fixture});
        const file=path.resolve(root,'.'+rel);
        assert(file.startsWith(root+path.sep));
        await route.fulfill({contentType:rel.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(file)});
      });
      await page.goto(origin);
      await page.emulateMedia({media:'print'});
      assert.equal(await page.locator('#print-area .print-writing-line').count(),92);
      const pdf=await page.pdf({format:'A4',printBackground:true});
      assert(Buffer.from(pdf).subarray(0,4).equals(Buffer.from('%PDF')));
      if (process.env.EXAM_TEST_PDF) fs.writeFileSync(process.env.EXAM_TEST_PDF,pdf);
      await page.emulateMedia({media:'screen'});
      const rows = await page.evaluate(async () => {
        const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{answerLeft:false,pageNumbers:true});
        return [...frame.contentDocument.querySelectorAll('.pagedjs_page')].map(p=>p.querySelectorAll('.print-writing-line').length);
      });
      assert.equal(rows.reduce((a,b)=>a+b,0),92);
      assert(rows.filter(x=>x>0).length>=3, '65-line answer box flows across pages');
      await page.setContent('<div id="exam-modal-title">Fixture</div><div id="exam-modal-body"><section class="exam-section">' +
        example.renderField('設問', '', '{{問1}} Translate.\n[answer-lines::7]', null) +
        example.renderField('解答', '', 'Response\n[answer-lines::9]', null) + '</section></div><div id="print-area"></div>');
      await page.addScriptTag({path:path.join(root,'assets/js/markup.js')});
      await page.addScriptTag({path:path.join(root,'assets/js/store.js')});
      await page.addScriptTag({path:path.join(root,'assets/js/ui.js')});
      await page.addScriptTag({path:path.join(root,'assets/js/difficulty.js')});
      await page.addScriptTag({content:
        'window.print=()=>{window.didPrint=true;};'
      });
      await page.addScriptTag({content:fs.readFileSync(path.join(root,'assets/js/viewer.js'),'utf8')
        .replace('document.addEventListener("DOMContentLoaded", init);','window.directPrint=printExam;')});
      assert.equal(await page.locator('#exam-modal-body .print-writing-space').count(),0);
      await page.evaluate(() => directPrint());
      assert.equal(await page.evaluate(() => window.didPrint),true);
      assert.equal(await page.locator('#print-area .print-writing-line').count(),7);
      assert.equal(await page.locator('#print-area [data-print-answer-lines]').count(),0);
      console.log('PASS: A4 PDF generated; booklet retains all 92 rows across pages, and modal prints only the tagged problem rows', rows);
    } finally {await browser.close();}
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
