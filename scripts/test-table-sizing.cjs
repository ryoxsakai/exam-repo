'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const { render, normalizeTags } = require('../assets/js/markup.js');

const body = '\n| A | B |\n| :--- | :---: |\n| reference | [choice label="1" /] one [choice label="2" /] two [choice label="3" /] three [choice label="4" /] four [choice label="5" /] five |\n';
const table = attributes => '[table' + attributes + ']' + body + '[/table]';
const legacy = render(table(' borders="all"')).html;
assert.match(legacy, /is-compact/);
assert.doesNotMatch(legacy, /colgroup|min-width:0|padding:/);
const compact = render(table(' padding="compact" borders="none"')).html;
assert.match(compact, /exam-table-borders-none/);
assert.equal((compact.match(/padding:\.24em \.4em/g) || []).length, 4);

const sized = render(table(' choice-columns="2" widths="1:2" borders="rows" width="80%"')).html;
assert.match(sized, /exam-table-borders-rows[^>]*style="width:80%;min-width:0;table-layout:fixed"/);
assert.match(sized, /<colgroup><col style="width:33\.333333%"><col style="width:66\.666667%"><\/colgroup>/);
assert.deepEqual(Array.from(sized.matchAll(/exam-table-choice-text">([^<]+)/g), m => m[1]), ['one', 'two', 'three', 'four', 'five']);
assert.doesNotMatch(sized, /is-compact/);
assert.match(render(table(' borders="none" widths="2:1"')).html, /exam-table-borders-none[^>]*style="width:100%;/);
assert.match(render(table(' width="47%"')).html, /style="width:47%;min-width:0;table-layout:auto"/);
assert.match(render(table(' choice-columns="1"')).html, /grid-template-columns:minmax\(0,1fr\)/);
assert.match(render('[columns]\n[column]\n' + table(' width="90%" widths="2:1"') + '\n[/column]\n[column]\nOther column\n[/column]\n[/columns]').html, /width:90%;min-width:0;table-layout:fixed/);

for (const invalid of [' width="0%"', ' width="101%"', ' width="80px"', ' width="80%;color:red"', ' widths="1:0"', ' widths="1:2:3"', ' choice-columns="3"', ' padding="0"']) {
  const warnings = [];
  normalizeTags(table(invalid), warnings);
  assert.ok(warnings.some(w => w.tag === 'table'), invalid);
  assert.doesNotMatch(render(table(invalid)).html, /min-width:0|colgroup/, invalid);
}
for (const filename of ['index.html', 'setting/index.html']) {
  const html = fs.readFileSync(path.join(root, filename), 'utf8');
  const asset = html.match(/src="([^"?]*\/markup[^"?]*\.js)/)[1];
  assert.equal(fs.readFileSync(path.resolve(root, path.dirname(filename), asset), 'utf8'), fs.readFileSync(path.join(root, 'assets/js/markup.js'), 'utf8'));
}
console.log('PASS: legacy behavior, tag validation, source order and active parsers');

if (process.argv.includes('--browser')) (async () => {
  const { chromium } = require('../panel/node_modules/playwright');
  const browser = await chromium.launch({headless: true, ...(process.env.PANEL_CHROMIUM ? {executablePath: process.env.PANEL_CHROMIUM} : {})});
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    const css = fs.readFileSync(path.join(root, 'assets/css/main-20261118squareimages.css'), 'utf8');
    const sample = render(table(' width="80%" widths="1:2" choice-columns="2"')).html;
    const uneven = render('[columns]\n[column]\n[table width="70%"]\n| A | B |\n| --- | --- |\n| x | significantly-longer-label-with-more-content |\n[/table]\n[/column]\n[column]\nOther column\n[/column]\n[/columns]').html;
    await page.setContent('<style>' + css + '</style><div id="print-area" class="print-out exam-doc" style="display:block"><div class="wide" style="width:720px">' + sample + '</div><div class="narrow" style="width:220px">' + sample + '</div><div class="padding-standard">' + render(table(' borders="none"')).html + '</div><div class="padding-compact">' + compact + '</div><div class="nested" style="width:1000px">' + uneven + '</div></div>');
    for (const media of ['screen', 'print']) {
      await page.emulateMedia({media});
      const allocation = await page.locator('.nested table').evaluate(table => {
        const wrapper = table.closest('.exam-table-wrap');
        const [first, second] = table.tBodies[0].rows[0].cells;
        return { mode: getComputedStyle(table).tableLayout, width: table.offsetWidth,
          available: wrapper.clientWidth, first: first.offsetWidth, second: second.offsetWidth };
      });
      assert.equal(allocation.mode, 'auto');
      assert.ok(Math.abs(allocation.width - allocation.available * .7) <= 2, JSON.stringify(allocation));
      assert.ok(allocation.second > allocation.first * 1.5, JSON.stringify(allocation));
      const padding = await page.locator('.padding-standard td, .padding-compact td').evaluateAll(cells => cells.map(c => parseFloat(getComputedStyle(c).paddingLeft)));
      assert.ok(Math.abs(padding[2] / padding[0] - .5) < .02, JSON.stringify(padding));
      for (const [name, expected] of [['wide', 2], ['narrow', 1]]) {
        const g = await page.locator('.' + name).evaluate(el => {
          const table = el.querySelector('table'), cells = table.rows[0].cells, choices = [...el.querySelectorAll('.exam-table-choice')];
          return { wrapper: el.getBoundingClientRect().width, width: table.getBoundingClientRect().width, a: cells[0].getBoundingClientRect().width, cols: new Set(choices.map(c => c.getBoundingClientRect().left)).size, ys: choices.map(c => c.getBoundingClientRect().top) };
        });
        assert.ok(Math.abs(g.width - g.wrapper * .8) <= 2, JSON.stringify(g));
        assert.ok(Math.abs(g.a / g.width - 1 / 3) < .03, JSON.stringify(g));
        assert.equal(g.cols, expected, JSON.stringify(g));
        assert.equal(g.ys[0] === g.ys[1], expected === 2);
        assert.ok(g.ys[4] > g.ys[3], JSON.stringify(g));
      }
    }
    await page.close();
  } finally { await browser.close(); }
  console.log('PASS: screen/print table width, column ratios, and responsive choice rows');
})().catch(error => { console.error(error); process.exitCode = 1; });
