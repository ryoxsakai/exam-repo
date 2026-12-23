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
      if (url.pathname === "/") return route.fulfill({contentType: "text/html", body: '<link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    for (const script of ["markup-20261115asterisk.js", "print-booklet.js"]) {
      await page.addScriptTag({path: path.join(root, "assets", "js", script)});
    }
    const result = await page.evaluate(async () => {
      const area = document.querySelector("#print-area");
      const layouts = [];
      const normalized = text => text.trim().replace(/\s+/g, " ");
      for (const [height, numbered] of [[905, false], [935, true], [963, false], [986, true]]) {
        const speech = Array.from({length: numbered ? 35 : 22}, (_, i) => `TURN${i} ` + "This is a short continuation running across lines without changing the shared speech column. ".repeat(2));
        const rows = speech.map((text, i) => i % 7 === 3 ? "[continue /] " + text.trim() :
          (numbered ? `[paragraph type="sec" label="${i+1}" /] ` : "") +
          (i === 0 ? "Longer speaker:" : "A:") + " " + text.trim());
        const dialogue = Markup.render("[dialogue]\n" + rows.join("\n") + "\n[/dialogue]", {paraNum: true});
        if (dialogue.warnings.length) throw Error(JSON.stringify(dialogue.warnings));
        area.innerHTML = `<div class="print-part print-part-q">
          <div style="height:${height}px">PREVIOUS CONTENT</div>
          <div class="print-q"><div class="print-q-head">NEXT MAJOR</div>
            <div class="print-field"><div class="exam-doc">
              <span class="blk lead-line"><strong>INTRO LINE</strong></span>
              <span class="blk">FIRST QUESTION</span>
              ${dialogue.html}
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
          numbered,
          labels: [...doc.querySelectorAll(".exam-dialogue-number")].map(cell => cell.textContent),
          aligned: [...doc.querySelectorAll(".exam-dialogue-turn")].every(row => {
            const label = row.querySelector(".sec-paragraph-label")?.getBoundingClientRect();
            const name = (row.querySelector(".exam-dialogue-name > span") || row.querySelector(".exam-dialogue-name")).getBoundingClientRect();
            const speech = row.querySelector(".exam-dialogue-speech").getBoundingClientRect();
            return (!label || name.left > label.right) && speech.left + .5 >= name.right;
          }),
          complete: turns.map(turn => normalized(turn.textContent)).join("|") === speech.map(normalized).join("|"),
          minimum: Math.min(...turns.map(turn => turn.getBoundingClientRect().width)),
          maximum: Math.max(...turns.map(turn => turn.getBoundingClientRect().width)),
        });
      }
      return layouts;
    });
    for (const layout of result) {
      assert.equal(layout.major, layout.intro, JSON.stringify(layout));
      assert.equal(layout.major, layout.first, JSON.stringify(layout));
      assert.deepEqual(layout.labels, layout.numbered ? Array.from({length: 35}, (_, i) => i % 7 === 3 ? "" : `sec ${i+1<10?String.fromCharCode(0xFF10+i+1):i+1}`) : []);
      assert.ok(layout.aligned && layout.complete && layout.minimum > 300 && layout.maximum - layout.minimum < 1, JSON.stringify(layout));
    }
    assert.ok(result.some(layout => layout.major > 0), JSON.stringify(result));
    console.log("Booklet leads, multi-page dialogue text and fixed speech gutter passed");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
