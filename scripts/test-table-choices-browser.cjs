const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const origin = 'https://exam-table-layout.test';
const css = 'assets/css/main-20261118squareimages.css';
const markup = 'assets/js/markup-20261115asterisk.js';
const tests = [
  '| | A欄 | B欄 |\n| --- | --- | --- |\n| {{a}} | Sample | ((1)) cat　((2)) dog　((3)) ant　((4)) rat　((5)) fox |\n| {{b}} | Example | ((1)) sun　((2)) moon　((3)) star　((4)) sky　((5)) air |',
  '| | A欄 | B欄 |\n| --- | --- | --- |\n| {{a}} | Sample | ((1)) A long option with enough words that it must wrap naturally within the track without changing the label alignment.　((2)) Other choice　((3)) Third example　((4)) Fourth　((5)) Last |\n| {{b}} | Example | ((1)) First　((2)) Second　((3)) Third　((4)) Fourth　((5)) Last |',
  '| Word | Meaning |\n| --- | --- |\n| Plain | Text with a reference ((1)) only |\n| Plain | ((1)) one　((3)) three |'
];
const actual = process.env.EXAM_TABLE_FIXTURE &&
  JSON.parse(fs.readFileSync(process.env.EXAM_TABLE_FIXTURE, 'utf8')).questions.find(q => q.question_number === 4).problem_text.split('{{解答}}')[0];
if (actual) tests.push(actual);

(async () => {
  const browser = await chromium.launch({headless: true, ...(process.env.PANEL_CHROMIUM ? {executablePath: process.env.PANEL_CHROMIUM} : {})});
  try {
    const page = await browser.newPage({viewport: {width: 1000, height: 900}});
    await page.route(origin + '/**', async route => {
      const rel = new URL(route.request().url()).pathname.slice(1);
      if (!rel) return route.fulfill({contentType: 'text/html', body:
        '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="' + css + '"><script src="' + markup + '"></script><script src="assets/js/print-booklet.js"></script><div id="screen" class="exam-doc"></div><div id="print-area" class="print-out"></div>'});
      const f = path.resolve(root, rel);
      assert(f.startsWith(root + path.sep));
      const type = rel.endsWith('.css') ? 'text/css' : 'application/javascript';
      return fs.existsSync(f) ? route.fulfill({contentType: type, body: fs.readFileSync(f)}) : route.fulfill({status: 404, body: ''});
    });
    await page.goto(origin);
    const layouts = await page.evaluate(({tests, actual}) => {
      const area = document.querySelector('#screen');
      area.innerHTML = tests.map(text => '<section>' + Markup.render(text).html + '</section>').join('');
      document.querySelector('#print-area').innerHTML = '<div class="print-exam-q">' + Markup.render(actual || tests[1]).html + '</div>';
      const measure = width => {
        area.style.width = width + 'px';
        return [...area.querySelectorAll('section')].map(section => {
          const grids = [...section.querySelectorAll('.exam-table-choice-grid')];
          return grids.map(grid => ({
            cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
            xs: [...grid.children].map(x => x.getBoundingClientRect().x),
            words: [...grid.querySelectorAll('.exam-table-choice-text')].map(x => x.textContent),
            label: grid.firstElementChild?.firstElementChild?.textContent,
            height: grid.firstElementChild?.getBoundingClientRect().height,
            line: parseFloat(getComputedStyle(grid.firstElementChild).lineHeight),
            overflow: grid.scrollWidth > grid.clientWidth + 1
          }));
        });
      };
      return [measure(820), measure(650), measure(315)];
    }, {tests, actual});
    assert.deepEqual(layouts.map(set => set.slice(0,2).map(rows => rows[0].cols)), [[3,2],[3,2],[1,1]]);
    assert(layouts[0][1][0].height > layouts[0][1][0].line * 1.5, 'Long text wraps');
    for (const set of layouts) {
      assert.equal(set[2].length, 0, 'Plain and non-sequential table cells stay unchanged');
      for (const rows of set.filter(r => r.length)) {
        assert(rows.every(r => !r.overflow && r.words.length === 5 && /①|^1$/.test(r.label)));
        assert(rows.every(r => JSON.stringify(r.xs) === JSON.stringify(rows[0].xs)), 'Column starts are shared across rows');
      }
    }
    if (actual) assert.deepEqual(layouts.map(set => set[3][0].cols), [2,2,1]);
    await page.emulateMedia({media: 'print'});
    assert.equal(await page.locator('#print-area .exam-table-choice-grid').first().evaluate(x => getComputedStyle(x).gridTemplateColumns.split(' ').length), 2);
    const pdf = await page.pdf({format: 'A4', printBackground: true});
    assert(Buffer.from(pdf).subarray(0,4).equals(Buffer.from('%PDF')));
    if (process.env.EXAM_TABLE_TEST_PDF) fs.writeFileSync(process.env.EXAM_TABLE_TEST_PDF, pdf);
    await page.emulateMedia({media: 'screen'});
    const booklet = await page.evaluate(async () => {
      const frame = await PrintBooklet.prepare(document.querySelector('#print-area'), {answerLeft: false, pageNumbers: true});
      return [...frame.contentDocument.querySelectorAll('.pagedjs_page .exam-table-choice-grid')].map(x =>
        ({cols: frame.contentWindow.getComputedStyle(x).gridTemplateColumns.split(' ').length, options: x.children.length}));
    });
    assert.equal(booklet.length, actual ? 6 : 2);
    assert(booklet.every(r => r.cols === 2 && r.options === 5), 'Booklet preserves all choices in two columns');
    console.log('Table choices: mobile 1, standard 2, compact 3; starts align; no clipping; native and booklet print verified.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
