// Exercise the real Paged.js output, with synthetic text and no external requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

module.exports = async function checkRuledLines(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 920 } });
  try {
    const links = read('index.html').match(/<link [^>]*href="assets\/css\/[^>]+>/g).join('');
    await page.route('**/*', route => {
      const u = new URL(route.request().url()), rel = u.pathname.slice(1);
      if (u.origin !== 'https://booklet.test') return route.abort();
      if (!rel) return route.fulfill({contentType:'text/html', body:
        '<!doctype html><html lang="ja"><head><meta charset="utf-8">' + links +
        '</head><body><div id="print-area" class="print-out fs-md lh-3"></div></body></html>'});
      if (!rel.startsWith('assets/') || !path.resolve(root,rel).startsWith(root + path.sep)) return route.abort();
      return route.fulfill({contentType:rel.endsWith('.css') ? 'text/css' : 'application/javascript', body:read(rel)});
    });
    await page.goto('https://booklet.test/');
    await page.addScriptTag({url:'assets/js/markup.js'});
    await page.addScriptTag({url:'assets/js/print-booklet.js'});
    for (const rows of [4, 45]) {
      const data = await page.evaluate(async rows => {
        const area = document.getElementById('print-area');
        area.innerHTML = '<div class="print-part print-part-q"><div class="print-q">' +
          '<div class="print-q-head">Target</div><div class="print-field"><div class="exam-doc">' +
          '<div style="height:800px">Passage</div></div></div>' +
          '<div class="print-field"><div class="exam-doc no-indent"><div>Question</div>' +
          Markup.answerLinesHtml(rows, true) + '<div>Follow up</div>' +
          Markup.answerLinesHtml(4, true) + '<div>Finish</div></div></div></div></div>';
        const original = area.innerHTML;
        const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
        const pages = Array.from(frame.contentDocument.querySelectorAll('.pagedjs_page_content'));
        return {
          text: pages.map(p => p.textContent).join(''),
          rows: pages.map(p => p.querySelectorAll('.print-writing-line').length),
          blocks: pages.flatMap(p => Array.from(p.querySelectorAll('.print-writing-space'),
            box => box.querySelectorAll('.print-writing-line').length)).filter(Boolean),
          unchanged: original === area.innerHTML
        };
      }, rows);
      assert.equal(data.text,'TargetPassageQuestionFollow upFinish');
      assert.equal(data.rows.reduce((a,b)=>a+b,0), rows + 4);
      assert.equal(data.unchanged, true);
      if (rows === 4) assert.deepEqual(data.blocks, [4,4], 'Short fields stay intact at a page boundary');
      else assert.ok(data.rows.filter(Boolean).length > 1, 'Long fields remain splittable');
    }
    console.log('PASS: booklet preserves short ruled fields and paginates long fields without replaying text');
  } finally { await page.close(); }
};
