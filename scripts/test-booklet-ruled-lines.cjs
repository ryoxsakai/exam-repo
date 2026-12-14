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
    // A heading can fit where the next block cannot. Exercise both the nested
    // question/field case and a later field in a question already in progress.
    for (const fieldOnly of [false, true]) {
      const result = await page.evaluate(async fieldOnly => {
        const area = document.getElementById('print-area');
        const spacer = '<div style="height:910px">Before</div>';
        const field = '<div class="print-field"><div class="print-field-label">Label</div>' +
          '<div class="exam-doc"><div style="height:135px;break-inside:avoid">First text</div></div></div>';
        area.innerHTML = '<div class="print-part print-part-q">' +
          (fieldOnly ? '<div class="print-q">' + spacer : spacer + '<div class="print-q"><div class="print-q-head">Title</div>') +
          field + '</div></div>';
        const before = area.innerHTML;
        const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
        const pages = Array.from(frame.contentDocument.querySelectorAll('.pagedjs_page_content'));
        return { pages:pages.map(p => p.textContent), original:before === area.innerHTML };
      }, fieldOnly);
      assert.deepEqual(result.pages,['Before',(fieldOnly ? '' : 'Title') + 'LabelFirst text']);
      assert.ok(result.original);
    }
    // A title or a label on its own must stay with the following text even
    // when an intervening empty block or a nested field would split the two.
    for (const label of [
      '<span class="blk body-title"><b>Title</b></span>',
      '<div class="question-block-header"><span class="question-badge">Title</span></div>',
      '<span class="blk"><span class="blank-badge">Title</span></span>',
      '<span class="blk"><span class="mark-number">Title</span></span>',
      '<div class="exam-commentary-entry"><div class="exam-commentary-label">Title</div><div class="exam-commentary-body"></div></div>'
    ]) {
      const check = await page.evaluate(async label => {
        const area = document.getElementById('print-area');
        area.innerHTML = '<div class="print-part print-part-q"><div class="print-q">' +
          '<div style="height:884px">Before</div><div class="print-field">' +
          '<div class="print-field-label">Label</div><div class="exam-doc">' + label +
          '<div style="height:.6em"></div><div style="height:190px;break-inside:avoid">First text</div>' +
          '</div></div></div></div>';
        const before = area.innerHTML;
        const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
        const pages = Array.from(frame.contentDocument.querySelectorAll('.pagedjs_page_content'));
        return { pages:pages.map(p => p.textContent), original:before === area.innerHTML };
      }, label);
      assert.deepEqual(check.pages, ['Before', 'LabelTitleFirst text'], label);
      assert.ok(check.original);
    }
    // A final child label with break-after:avoid must not pull a previous
    // multi-page question back from its start when the next question wraps.
    for (const unit of ['print-q', 'print-field']) {
      const check = await page.evaluate(async unit => {
        const area = document.getElementById('print-area');
        area.innerHTML = '<div class="print-part print-part-q"><div class="' + unit + '">' +
          '<div style="height:960px">First</div><div style="height:840px;break-inside:avoid">Second</div>' +
          '<div class="question-subgroup"><div class="question-block-header question-level-2">Last</div></div>' +
          '</div><div class="' + unit + '" style="break-inside:avoid;height:260px">Next</div></div>';
        const before = area.innerHTML;
        const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
        const pages = Array.from(frame.contentDocument.querySelectorAll('.pagedjs_page_content'));
        return {original:before === area.innerHTML, pages:pages.map(p => p.textContent.trim())};
      }, unit);
      assert.ok(check.original);
      assert.deepEqual(check.pages, ['First', 'SecondLast', 'Next'], unit);
    }
    // Repeated inline separators at a page break must resume after the
    // correct preceding sibling, even when a paragraph spans several pages.
    const repeated = await page.evaluate(async () => {
      const area = document.getElementById('print-area');
      let text = '';
      for (let i = 1; i <= 14; ++i) {
        text += '<div>';
        for (let j = 1; j <= 10; ++j) text += '<span>[' + i + '.' + j + ']</span> → 追加の解説文と次の項目への参照です。';
        text += '</div>';
      }
      area.innerHTML = '<div class="print-field"><div class="exam-doc"><div class="blk">' + text + '</div></div></div>';
      const before = area.innerHTML, expected = area.textContent.replace(/\s/g, '');
      const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
      const pages = Array.from(frame.contentDocument.querySelectorAll('.pagedjs_page_content'));
      const actual = pages.map(p => p.textContent).join('').replace(/\s/g, '');
      return { count:pages.length, original:before === area.innerHTML, matches:expected === actual };
    });
    assert.ok(repeated.count > 1);
    assert.ok(repeated.original);
    assert.ok(repeated.matches, 'repeated inline separators are not replayed');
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
    // A page-ending label must not be left behind when the field moves.
    // Save and reload the same markup used by the PDF exporter. CSSOM-only
    // rules generated by Paged.js disappear in an outerHTML round-trip.
    for (const field of ['[answer-lines rows="4" /]', '[answer-box max="60" /]']) {
      const check = await page.evaluate(async field => {
        const area = document.getElementById('print-area');
        const sample = Markup.render('[question](1)[/question]\n' + field +
          '\n\n[question](2)[/question]\n[answer-lines rows="3" /]', { answerLines: 'print' }).html;
        area.innerHTML = '<div class="print-part print-part-q"><div class="print-q">' +
          '<div class="print-q-head">Target</div><div class="print-field"><div class="exam-doc">' +
          '<div style="height:800px">Passage</div>' + sample + '</div></div></div></div>';
        const before = area.innerHTML;
        const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
        const doc = frame.contentDocument;
        const pages = Array.from(doc.querySelectorAll('.pagedjs_page_content'));
        const copy = doc.documentElement.cloneNode(true);
        copy.querySelectorAll('script').forEach(node => node.remove());
        const replay = document.createElement('iframe');
        replay.width = 794;
        replay.height = 1123;
        const done = new Promise(resolve => { replay.onload = resolve; });
        replay.srcdoc = '<!doctype html>' + copy.outerHTML;
        document.body.appendChild(replay);
        await done;
        const inner = replay.contentDocument.querySelectorAll('.print-writing-line')[1];
        const stroke = parseFloat(replay.contentWindow.getComputedStyle(inner).borderTopWidth);
        replay.remove();
        return { changed:before !== area.innerHTML, stroke,
          badges: pages.map(p => p.querySelectorAll('.question-badge').length),
          fields: pages.map(p => p.querySelectorAll('.print-writing-space').length),
          rows: doc.querySelectorAll('.print-writing-line').length,
          cells: doc.querySelectorAll('.print-answer-box-cell').length };
      },field);
      assert.equal(check.changed,false);
      assert.deepEqual(check.badges, check.fields, 'A short answer field travels with its heading');
      assert.equal(check.rows,field.includes('lines') ? 7 : 3);
      assert.equal(check.cells,field.includes('box') ? 60 : 0);
      assert.ok(check.stroke > 0, 'Internal rules survive serialization of booklet PDF markup');
    }
    // A transformed 5x border can split in a Chromium print column,
    // even when the digits and the mark's bounding box still fit.
    await page.setViewportSize({width:1280,height:1250});
    const gap = await page.evaluate(async () => {
      const area = document.getElementById('print-area');
      area.innerHTML = '<div style="height:850px">Passage</div>' +
        '<div class="print-answer-group"><div class="print-answer-item">' + Markup.blankHtml('\uE17013') +
        '<div class="print-answer-text">A</div></div></div>';
      const frame = await PrintBooklet.prepare(area, {pageNumbers:true});
      frame.style.left = '0';
      frame.style.zIndex = '1000';
      const mark = frame.contentDocument.querySelector('.mark-number');
      const edge = mark.closest('.pagedjs_page_content').getBoundingClientRect();
      // Position within two marker heights of the column end, independently of local fonts.
      const item = mark.closest('.print-answer-group');
      item.style.marginTop = (parseFloat(frame.contentWindow.getComputedStyle(item).marginTop) +
        edge.bottom - mark.getBoundingClientRect().bottom - 26) + 'px';
      return edge.bottom - mark.getBoundingClientRect().bottom;
    });
    assert.ok(gap > 0 && gap < 45, 'The mark sits just inside the page boundary');
    const shot = await page.frameLocator('iframe[title="冊子印刷用ドキュメント"]').locator('.mark-number').screenshot();
    const strokes = await page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      const w = canvas.width = img.width, h = canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, w, h).data;
      return [0,h-3].map(start => {
        let count = 0;
        for (let x = 0; x < w; x++) {
          if ([0,1,2].some(y => px[4 * ((start + y) * w + x)] < 200)) count++;
        }
        return count / w;
      });
    }, shot.toString('base64'));
    assert.ok(strokes.every(ratio => ratio > .85), 'Both horizontal strokes survive at a page edge');
    console.log('PASS: booklet preserves short ruled fields and paginates long fields without replaying text');
  } finally { await page.close(); }
};
