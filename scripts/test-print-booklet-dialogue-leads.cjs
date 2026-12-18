// Synthetic regression for print fragments; no live exam API calls.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../panel/node_modules/playwright");
const origin = "https://booklet-layout.test", root = path.resolve(__dirname, "..");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PANEL_CHROMIUM || undefined });
  try {
    const page = await browser.newPage();
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname.startsWith("/api/")) return route.fulfill({status: 404, body: ""});
      if (url.pathname === "/") return route.fulfill({contentType: "text/html", body: '<link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><script src="/assets/js/print-booklet.js"></script><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    const result = await page.evaluate(async () => {
      const area = document.querySelector("#print-area");
      const layouts = [];
      for (const height of [905, 935, 963, 986]) {
        const speech = Array.from({length: 22}, (_, i) => `TURN${i} ` + "This is a short continuation running across lines without changing the shared speech column. ".repeat(2));
        area.innerHTML = `<div class="print-part print-part-q">
          <div style="height:${height}px">PREVIOUS CONTENT</div>
          <div class="print-q"><div class="print-q-head">NEXT MAJOR</div>
            <div class="print-field"><div class="exam-doc">
              <span class="blk lead-line"><strong>INTRO LINE</strong></span>
              <span class="blk">FIRST QUESTION</span>
              <div class="exam-dialogue">${speech.map((text, i) =>
                `<div class="exam-dialogue-turn"><strong class="exam-dialogue-name"><span>${i === 0 ? "Longer speaker:" : "A:"}</span></strong><span class="exam-dialogue-speech">${text}</span></div>`).join("")}</div>
            </div></div>
          </div>
        </div>`;
        const frame = await PrintBooklet.prepare(area, {pageNumbers: true});
        const doc = frame.contentDocument;
        const pages = [...doc.querySelectorAll(".pagedjs_page_content")];
        const loc = (s) => pages.findIndex(e => e.textContent.includes(s));
        const turns = [...doc.querySelectorAll(".exam-dialogue-speech")];
        layouts.push({
          major: loc("NEXT MAJOR"), intro: loc("INTRO LINE"), first: loc("FIRST QUESTION"),
          complete: turns.map(turn => turn.textContent.trim()).join("|") === speech.map(s => s.trim()).join("|"),
          minimum: Math.min(...turns.map(turn => turn.getBoundingClientRect().width)),
          maximum: Math.max(...turns.map(turn => turn.getBoundingClientRect().width)),
        });
      }
      return layouts;
    });
    for (const layout of result) {
      assert.equal(layout.major, layout.intro, JSON.stringify(layout));
      assert.equal(layout.major, layout.first, JSON.stringify(layout));
      assert.ok(layout.complete && layout.minimum > 300 && layout.maximum - layout.minimum < 1, JSON.stringify(layout));
    }
    assert.ok(result.some(layout => layout.major > 0), JSON.stringify(result));
    console.log("Booklet leads, multi-page dialogue text and fixed speech gutter passed");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
