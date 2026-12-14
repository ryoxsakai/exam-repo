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
const counted = '[answer-lines rows="12" count="words" /]';
const essayExam = { questions: [{ question_number:1, category:'英作文',
  problem_text:'{{問題}}\nWrite an essay.\n' + counted + '\n{{解答}}\nSample.\n' + counted }] };
for (const writingSpace of [true, false]) {
  const printed = example.buildPrintHtml(essayExam, {...opts, writingSpace}, false);
  assert.equal((printed.match(/class="print-writing-line"/g)||[]).length,12);
  assert.equal((printed.match(/class="print-answer-word-count"/g)||[]).length,1);
  assert(!printed.includes('answer-lines::'));
  assert(!example.buildPrintHtml(essayExam, {...opts, writingSpace, side:'answer'}, false).includes('print-answer-word-count'));
}
assert.equal(Markup.render(counted).html, '');
assert.equal(Markup.strip(counted), '');
assert(!html.includes('print-answer-word-count'));
assert.match(example.renderField('設問','',counted,null), /hidden data-print-answer-lines="12" data-count-words/);
for (const src of ['[answer-lines rows="1" count="word" /]', '[answer-lines rows="0" count="words" /]',
    '[answer-lines rows="101" count="words" /]', 'Inline ' + counted, ':::注釈\n' + counted + '\n:::']) {
  assert(!Markup.render(src,{answerLines:'print'}).html.includes('print-answer-word-count'));
}
assert.equal((Markup.render('[answer-lines count="words" rows="1" /]',{answerLines:'print'}).html.match(/class="print-writing-line"/g)||[]).length,1);
const boxProblem = '{{設問}}\n{{問1}} Explain the passage.\n[answer-box::80-100]\n{{問2}} Explain the example.\n[answer-box::95]\n{{解答}}\nModel response\n[answer-box::25]';
const boxExam = {...exam, questions: [{question_number:1, category:'英作文', problem_text:boxProblem}]};
const boxHtml = example.buildPrintHtml(boxExam, opts, false);
const occurrences = (value, token) => value.split(token).length - 1;
assert.equal(occurrences(boxHtml, 'class="print-answer-box-cell"'),195);
assert.equal(occurrences(boxHtml, 'class="print-answer-box-row"'),10);
assert.deepEqual([...boxHtml.matchAll(/class="print-answer-box-count">(\d+)/g)].map(x=>Number(x[1])),[80,100,95]);
assert.equal(counts(boxHtml).length,0,'Explicit manuscript grid supersedes automatic ruled box');
assert.equal(occurrences(example.buildPrintHtml(boxExam,{...opts,side:'answer'},false), 'print-answer-box-cell'),0);
assert.equal(Markup.render('[answer-box::80-100]').html,'');
assert.equal(occurrences(Markup.render('[answer-box::400]',{answerLines:'print'}).html,'class="print-answer-box-cell"'),400);
for(const src of ['[answer-box::100-80]','[answer-box::0]','[answer-box::401]','[answer-box::2.5]','Text [answer-box::100]','```\n[answer-box::100]\n```',':::注釈\n[answer-box::100]\n:::']){
  const output=Markup.render(src,{answerLines:'print'}).html;
  assert(!output.includes('print-answer-box-cell'));
  assert(output.includes('[answer-box::'));
}
assert(example.renderField('設問','','[answer-box::80-100]',null).includes('data-print-answer-box="placeholder"'));
console.log('PASS: manuscript cells, bounds, exact positions, uneven last row, answer exclusion and automatic-box fallback');
for (const [max, rows, step] of [[1, 1, 0], [19, 1, 0], [20, 1, 0], [21, 2, 19], [100, 5, 0], [150, 8, 10], [397, 20, 3]]) {
  const grid = Markup.render('[answer-box::' + max + ']', {answerLines:'print'}).html;
  assert.equal(occurrences(grid, 'class="print-answer-box-cell"'), max);
  assert.equal(occurrences(grid, 'class="print-answer-box-row"'), rows);
  assert.equal(occurrences(grid, ' data-answer-box-start'), 1);
  assert.equal(occurrences(grid, ' data-answer-box-end'), 1);
  assert.equal(occurrences(grid, ' data-answer-box-step'), step);
}


if (process.env.RUN_BROWSER === '1') {
  const {chromium} = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
  const origin = 'https://exam-answer-lines.test';
  (async () => {
    const browser = await chromium.launch({headless:true,
      ...(process.env.PANEL_CHROMIUM ? {executablePath:process.env.PANEL_CHROMIUM} : {})});
    try {
      const page = await browser.newPage();
      page.on("pageerror", e => console.error(e.message));

      const long = Markup.render('[answer-lines rows="65" count="words" /]', {answerLines:'print'}).html;
      const stepped = Markup.render('[answer-box::150]', {answerLines:'print'}).html;
      const fixture = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><script src="/assets/js/print-booklet.js"></script><main id="print-area" class="print-out">' + html + boxHtml + stepped + long + '</main>';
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
      const countBox = isBooklet => {
        const doc = isBooklet ? document.querySelector('iframe[title="冊子印刷用ドキュメント"]').contentDocument : document;
        const scope = doc.querySelector(isBooklet ? '#booklet-pages' : '#print-area') || doc;
        const boxes = [...scope.querySelectorAll('.print-answer-word-count')];
        if (boxes.length !== 1) return false;
        const last = boxes[0].previousElementSibling;
        if (!last || !last.classList.contains('print-writing-line') ||
            last.parentElement.querySelectorAll('.print-writing-line').length !== 3) return false;
        const box = boxes[0].getBoundingClientRect(), line = last.getBoundingClientRect();
        return Math.abs(line.right-box.right)<1 && box.top>line.bottom && box.width>=70 && box.height>=28 &&
          parseFloat(doc.defaultView.getComputedStyle(boxes[0]).borderLeftWidth)>0;
      };
      assert(await page.evaluate(countBox,false), 'One total box below the right end of the last line');
      const sizes = await page.locator('[data-print-answer-box="print"]').first().evaluate(el => ({
        usesFullWidth: Math.abs(el.getBoundingClientRect().width - el.parentElement.clientWidth) < 1,
        rows:[...el.querySelectorAll('.print-answer-box-row')].map(row => row.children.length),
        square:[...el.querySelectorAll('.print-answer-box-cell')].every(cell=> {
          const r=cell.getBoundingClientRect(); return Math.abs(r.width-r.height)<1 && r.width>10;
        })
      }));
      assert.deepEqual(sizes.rows,[20,20,20,20,20]);
      assert(sizes.square,'Each cell is square on paper');
      assert(sizes.usesFullWidth,'Manuscript box fills available print width');
      // Native print fragments the same DOM. A non-first row can start the
      // next sheet, but adjacent rows must share one stroke on the same sheet.
      const nativeRows=await page.locator('#print-area .print-answer-box-row').evaluateAll(rows => {
        const [a,b]=rows;
        const top=parseFloat(getComputedStyle(b.firstElementChild).borderTopWidth);
        return { top, overlap:a.getBoundingClientRect().bottom-b.getBoundingClientRect().top };
      });
      assert(nativeRows.top > 0 && Math.abs(nativeRows.top-nativeRows.overlap)<0.1);
      const readBorders = (booklet) => {
        const doc = booklet ? document.querySelector('iframe[title="冊子印刷用ドキュメント"]').contentDocument : document;
        const scope = doc.querySelector(booklet ? '#booklet-pages' : '#print-area') || doc;
        const ruled = scope.querySelector('.print-writing-space:not([data-print-answer-box])');
        const rows = [...scope.querySelectorAll('[aria-label="解答欄（150字）"] .print-answer-box-row')];
        const first = rows.find(row => row.hasAttribute('data-answer-box-start'));
        const last = rows.find(row => row.hasAttribute('data-answer-box-end'));
        const step = rows.flatMap(row => [...row.querySelectorAll('[data-answer-box-step]')]);
        const border = (element, edge) => {
          const style = doc.defaultView.getComputedStyle(element);
          return [style['border' + edge + 'Width'], style['border' + edge + 'Style'], style['border' + edge + 'Color']];
        };
        return {
          count: last.children.length, stepCount: step.length,
          fullWidth: Math.abs(first.getBoundingClientRect().width - first.closest('[data-print-answer-box]').parentElement.clientWidth) < 1,
          square: Math.abs(first.firstElementChild.getBoundingClientRect().width - first.firstElementChild.getBoundingClientRect().height) < 1,
          reference: border(ruled, 'Top'),
          ruledInside: border(ruled.children[1], 'Top'),
          gridHorizontal: border(first.children[5], 'Bottom'),
          outside: [border(first.children[5], 'Top'), ...step.map(cell => border(cell, 'Bottom')),
            border(last.firstElementChild, 'Bottom'), border(last.firstElementChild, 'Left'),
            border(last.lastElementChild, 'Right')],
          inside: border(last.children[1], 'Left'),
        };
      };
      function checkBorders(result) {
        assert.equal(result.count, 10);
        assert(result.fullWidth && result.square, 'Grid fills width and keeps square cells');
        assert.equal(result.stepCount, 10);
        assert.notEqual(result.reference[0], '0px');
        assert.equal(result.reference[2], 'rgb(0, 0, 0)');
        for (const edge of result.outside) assert.deepEqual(edge, result.reference);
        assert.deepEqual(result.ruledInside, result.reference, 'Ruled dividers print as solid black at outline width');
        assert.deepEqual(result.gridHorizontal, ['1px', 'solid', 'rgb(0, 0, 0)']);
        assert.equal(result.inside[2], 'rgb(102, 102, 102)');
      }
      checkBorders(await page.evaluate(readBorders, false));
      const pdf=await page.pdf({format:'A4',printBackground:false});
      assert(Buffer.from(pdf).subarray(0,4).equals(Buffer.from('%PDF')));
      if (process.env.EXAM_TEST_PDF) fs.writeFileSync(process.env.EXAM_TEST_PDF,pdf);
      await page.emulateMedia({media:'screen'});
      const rows = await page.evaluate(async () => {
        const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{answerLeft:false,pageNumbers:true});
        return [...frame.contentDocument.querySelectorAll('.pagedjs_page')].map(p=>p.querySelectorAll('.print-writing-line').length);
      });
      const cellsInBooklet = await page.evaluate(() => document.querySelector('iframe[title="冊子印刷用ドキュメント"]').contentDocument.querySelectorAll('.pagedjs_page .print-answer-box-cell').length);
      assert.equal(cellsInBooklet,345);
      checkBorders(await page.evaluate(readBorders, true));
      assert(await page.evaluate(countBox,true), 'The total and the last ruled line stay together in a booklet');
      const replay = await page.evaluate(async () => {
        const doc = document.querySelector('iframe[title="冊子印刷用ドキュメント"]').contentDocument;
        const copy = doc.documentElement.cloneNode(true);
        copy.querySelectorAll('script').forEach(node => node.remove());
        const frame = document.createElement('iframe');
        frame.width = 794;
        frame.height = 1123;
        const done = new Promise(resolve => { frame.onload = resolve; });
        frame.srcdoc = '<!doctype html>' + copy.outerHTML;
        document.body.appendChild(frame);
        await done;
        const rows = [...frame.contentDocument.querySelectorAll('[data-count-words] .print-writing-line')];
        const width = (el,side) => parseFloat(frame.contentWindow.getComputedStyle(el)['border'+side+'Width']);
        const result = {n:rows.length, borders: rows.every(row => ['Top','Left','Right','Bottom'].every(side=>width(row,side)>0)),
          bottom: width(rows.at(-1),'Bottom'), total: width(frame.contentDocument.querySelector('.print-answer-word-count'),'Bottom')};
        frame.remove();
        return result;
      });
      assert.equal(replay.n,65);
      assert(replay.borders && replay.bottom>0 && replay.total>0, 'All counted field strokes survive booklet PDF export');

      if (process.env.EXAM_TEST_BOOKLET_PDF) {
        const printable = await page.evaluate(() => {
          const doc = document.querySelector('iframe[title="冊子印刷用ドキュメント"]').contentDocument;
          const css = [...doc.styleSheets].flatMap(sheet => {
            try { return [...sheet.cssRules].map(rule => rule.cssText); } catch { return []; }
          }).join('\n');
          return '<!doctype html><style>' + css + '</style>' + doc.body.innerHTML;
        });
        const booklet = await browser.newPage();
        await booklet.setContent(printable);
        await booklet.pdf({path:process.env.EXAM_TEST_BOOKLET_PDF,preferCSSPageSize:true,printBackground:false});
        await booklet.close();
      }
      assert.equal(rows.reduce((a,b)=>a+b,0),92);
      assert(rows.filter(x=>x>0).length>=3, '65-line answer box flows across pages');
      await page.setContent('<link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div id="exam-modal-title">Fixture</div><div id="exam-modal-body"><section class="exam-section">' +
        example.renderField('設問', '', '{{問1}} Translate.\n[answer-lines rows="7" count="words" /]\n[answer-box::80-100]', null) +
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
      assert.equal(await page.locator('#exam-modal-body .print-writing-space:not([data-print-answer-box])').count(),0);
      assert.equal(await page.locator('#exam-modal-body [data-print-answer-box]').isVisible(),false);
      assert.equal(await page.locator('#exam-modal-body .print-answer-word-count').count(),0);
      await page.evaluate(() => directPrint());
      assert.equal(await page.locator('#print-area .print-answer-word-count').count(),1);
      await page.emulateMedia({media:'print'});
      assert.equal(await page.locator('#print-area .print-answer-box-cell').count(),100);
      assert.equal(await page.locator('#print-area [data-print-answer-box]').isVisible(),true);
      assert.notEqual(await page.locator('#print-area .print-answer-box-row').nth(1).locator('.print-answer-box-cell').first().evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
      assert.equal(await page.evaluate(() => window.didPrint),true);
      assert.equal(await page.locator('#print-area .print-writing-line').count(),7);
      assert.equal(await page.locator('#print-area [data-print-answer-lines]').count(),0);
      await page.emulateMedia({media:'screen'});
      const attribution = 'https://example.test/' + 'long_file_name_for_a_figure_'.repeat(6) + '.png';
      await page.setContent('<link rel="stylesheet" href="/assets/css/main-20261118squareimages.css">' +
        '<div class="exam-doc" style="width:280px">' + Markup.render('[source]' + attribution + '[/source]').html + '</div>');
      assert.equal(await page.locator('.cite').textContent(),attribution);
      assert(await page.locator('.exam-doc').evaluate(e => e.scrollWidth<=e.clientWidth), 'Long source fits the mobile body');
      console.log('PASS: A4 PDF generated; booklet retains all 92 rows across pages, and modal prints only the tagged problem rows', rows);
    } finally {await browser.close();}
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
