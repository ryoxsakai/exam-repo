const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "..");
const canonical = require("../assets/js/markup.js");
const renderer = require("../assets/js/markup-20261115asterisk.js");
const input = '[boxed layout="document"]\n[heading align="center"]Health Fair[/heading]\n' +
  '[heading marker="arrow"]Prepare [blank mode="parenthesis" label="5" /].[/heading]\nFIRST PUBLIC TEXT\n\n' +
  '[heading marker="triangle"][blank mode="parenthesis" label="3" /].[/heading]\nSECOND PUBLIC TEXT\n[/boxed]';
const result = renderer.render(input);
assert.deepEqual(result.warnings, []);
assert.equal(canonical.render(input).html, result.html);
assert.match(result.html, /exam-boxed-document-title/);
assert.match(result.html, /exam-boxed-document-marker">➢/);
assert.match(result.html, /exam-boxed-document-marker">▶/);
assert.match(result.html, /blank-value">５/);
assert.match(result.html, /blank-value">３/);
assert.equal((result.html.match(/exam-boxed-document-lead/g) || []).length, 2);
assert.match(renderer.render('[boxed]\nLegacy body.\n[/boxed]').html, /class="exam-boxed-passage">Legacy body\.<\/div>/);
assert.match(renderer.render('[paragraph type="sec" label="2" /] [heading]TITLE[/heading]').html, /sec 2<\/strong><b>TITLE<\/b>/);
assert.ok(renderer.render('[boxed layout="grid"]\nKeep this text\n[/boxed]').warnings.length);
assert.ok(!renderer.strip(input).includes("[heading"));
console.log("Document markup and legacy behavior passed.");

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../panel/node_modules/playwright");
const origin = "https://booklet-layout.test";
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PANEL_CHROMIUM || undefined });
  try {
    const page = await browser.newPage({ viewport: {width: 375, height: 812} });
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname.startsWith("/api/")) return route.fulfill({status: 404, body: ""});
      if (url.pathname === "/") return route.fulfill({contentType: "text/html", body: '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div id="screen-poster" class="exam-doc"></div><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    for (const script of ["markup-20261115asterisk.js", "print-booklet.js"]) {
      await page.addScriptTag({path: path.join(root, "assets", "js", script)});
    }
    await page.evaluate(input => {
      const html = Markup.render(input).html;
      document.getElementById("screen-poster").innerHTML = html;
      document.getElementById("print-area").innerHTML = '<div class="exam-doc">' + html + '</div>';
    }, input);
    const screen = await page.locator("#screen-poster .exam-boxed-document").evaluate(el => ({
      width: el.getBoundingClientRect().width,
      parentWidth: el.parentElement.getBoundingClientRect().width,
      padding: parseFloat(getComputedStyle(el).paddingInlineStart),
      border: getComputedStyle(el).borderTopStyle,
      title: getComputedStyle(el.querySelector(".exam-boxed-document-title")).textAlign,
      rowBorder: getComputedStyle(el.querySelector(".exam-boxed-document-text")).borderTopStyle,
      markerBefore: el.querySelector(".exam-boxed-document-marker").getBoundingClientRect().left <
        el.querySelector(".exam-boxed-document-marker + span").getBoundingClientRect().left,
    }));
    assert.ok(Math.abs(screen.width - screen.parentWidth) < 1 && screen.padding > 0);
    assert.equal(screen.border, "solid"); assert.equal(screen.rowBorder, "none");
    assert.equal(screen.title, "center"); assert.ok(screen.markerBefore);
    await page.emulateMedia({media:"print"});
    const print = await page.locator("#print-area .exam-boxed-document").evaluate(el => ({
      docBreak: getComputedStyle(el).breakInside,
      leadBreak: getComputedStyle(el.querySelector(".exam-boxed-document-lead")).breakInside,
      border: getComputedStyle(el).borderTopColor,
    }));
    assert.deepEqual(print, {docBreak:"auto",leadBreak:"avoid",border:"rgb(0, 0, 0)"});
    await page.emulateMedia({media:"screen"});
    await page.setViewportSize({width:1280,height:1000});
    const layouts = await page.evaluate(async () => {
      const area = document.getElementById("print-area");
      const results = [];
      for (const height of [865, 900, 930, 950, 970]) {
        const rows = Array.from({length: 95}, (_, i) => "POSTERROW" + String(i).padStart(2,"0") + " Text resumes here after the title.");
        const brief = '[boxed layout="document"]\n[heading align="center"]POSTERTITLE[/heading]\n' +
          '[heading marker="arrow"]STARTSECTION[/heading]\n' + rows.slice(0,45).join("\n") + '\n' +
          '[heading marker="triangle"]NEXTSECTION[/heading]\n' + rows.slice(45).join("\n") + '\n[/boxed]';
        area.innerHTML = '<div class="print-part print-part-q"><div style="height:' + height + 'px">PREVIOUS</div>' +
          '<div class="print-q"><div class="print-field"><div class="exam-doc">' +
          Markup.render(brief).html + '</div></div></div></div>';
        const frame = await PrintBooklet.prepare(area, {pageNumbers: true});
        const pages = [...frame.contentDocument.querySelectorAll(".pagedjs_page_content")];
        const loc = value => pages.findIndex(p => p.textContent.includes(value));
        results.push({ pages:pages.length, title:loc("POSTERTITLE"), firstHead:loc("STARTSECTION"), first:loc("POSTERROW00"),
          secondHead:loc("NEXTSECTION"), second:loc("POSTERROW45"), last:loc("POSTERROW94"),
          rows:pages.flatMap(p => p.textContent.match(/POSTERROW\d{2}/g) || []).length });
      }
      return results;
    });
    for (const layout of layouts) {
      assert.ok(layout.title >= 0 && layout.last > layout.title && layout.rows === 95, JSON.stringify(layout));
      assert.equal(layout.title, layout.firstHead, JSON.stringify(layout));
      assert.equal(layout.firstHead, layout.first, JSON.stringify(layout));
      assert.equal(layout.secondHead, layout.second, JSON.stringify(layout));
    }
    assert.ok(layouts.some(x => x.title > 0), JSON.stringify(layouts));
    console.log("375px viewer, native print styles and multi-page Paged.js layout passed.");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
