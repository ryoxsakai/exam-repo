const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "..");
const canonical = require("../assets/js/markup.js");
const markup = require("../assets/js/markup-20261115asterisk.js");
const p = n => '[paragraph label="' + n + '" mode="bracket" inline="true" /]';
const lead = markup.mergeLeadSections([
  {type:"リード文", text:"Read paragraphs " + p(1) + "〜" + p(10) + "."},
  {type:"本文", text:"The text starts here."},
])[0].text;
const question = 'Refer to paragraph ' + p(2) + ' in the article. [mark label="14" /]';
const commentary = p(3) + 'の冒頭で、[bold]根拠[/bold]が示されている。';
const legacy = 'Raw [1] reference.\n[paragraph label="2" mode="bracket" indent="true" /] Hanging.\n[paragraph type="sec" label="3" /] Section.';
const html = [lead,question,commentary,legacy].map(text => {
  const result = markup.render(text);
  assert.deepEqual(result.warnings, []);
  assert.equal(canonical.render(text).html, result.html);
  return result.html;
});
assert.match(html[0], /<strong>Read paragraphs .*?\[１\]<\/span>〜.*?\[10\]<\/span>\.<\/strong>/);
assert.match(html[1], /\[２\].*?class="mark-number">14/);
assert.match(html[2], /\[３\].*?<strong>根拠<\/strong>/);
assert.match(html[3], /para-badge-inline/);
assert.match(html[3], /class="paragraph-label-column"><span class="para-label-bracket">\[２\]/);
assert.match(html[3], /sec-paragraph-label/);
assert.equal(markup.strip(commentary), "の冒頭で、根拠が示されている。");
for (const tag of [p(1).replace(' mode="bracket"', ''),p(1).replace('inline="true"', 'inline="false"'), p(1).replace('inline="true"', 'indent="true" inline="true"')]) {
  assert.ok(markup.render("Example " + tag).warnings.length);
  assert.doesNotMatch(markup.render("Example " + tag).html, /para-label-bracket-inline/);
}

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../panel/node_modules/playwright");
const origin = "https://booklet-layout.test";
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PANEL_CHROMIUM || undefined });
  try {
    const page = await browser.newPage();
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname.startsWith("/api/")) return route.fulfill({status: 404, body: ""});
      if (url.pathname === "/") return route.fulfill({contentType: "text/html", body: '<link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div id="view" class="exam-doc" style="width:100px"></div><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    for (const script of ["markup-20261115asterisk.js", "print-booklet.js"]) await page.addScriptTag({path: path.join(root, "assets", "js", script)});
    await page.evaluate(html => {
      document.getElementById("view").innerHTML = html;
      document.getElementById("print-area").innerHTML = '<div class="print-part print-part-q"><div class="print-q"><div class="print-field"><div class="exam-doc">' + html + '</div></div></div></div>';
    }, html.join(""));
    async function metrics(container) {
      return container.locator(".para-label-bracket-inline").evaluateAll(nodes => nodes.map(el => {
        const cs = el.ownerDocument.defaultView.getComputedStyle(el);
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(el);
        return [el.textContent, cs.fontFamily.match(/Kosugi/)?.[0], cs.marginInlineEnd, cs.marginInlineStart, cs.whiteSpace, cs.display, range.getClientRects().length];
      }));
    }
    const expected = ["[１]","[10]","[２]","[３]"].map(label => [label,"Kosugi","0px","0px","nowrap","inline-block",1]);
    assert.deepEqual(await metrics(page.locator("#view")), expected);
    await page.emulateMedia({media:"print"});
    assert.deepEqual(await metrics(page.locator("#print-area")), expected);
    await page.emulateMedia({media:"screen"});
    await page.evaluate(async () => {
      const frame = await PrintBooklet.prepare(document.querySelector("#print-area"), {pageNumbers:true});
      frame.setAttribute("data-inline-regression", "true");
    });
    assert.deepEqual(await metrics(page.frameLocator("[data-inline-regression]").locator(".pagedjs_pages")), expected);
    console.log("Inline paragraph references passed in viewer, normal print, and Paged.js.");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
