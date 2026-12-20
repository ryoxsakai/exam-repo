const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "..");
const markup = require("../assets/js/markup-20261115asterisk.js");
const source = fs.readFileSync(path.join(root, "assets/js/viewer.js"), "utf8");
const markupOpts = new Function("isBodySection", source.match(/function markupOpts\(label, dialogueSource\) \{[\s\S]*?\n  \}/)[0] + "\nreturn markupOpts;")(label => label === "本文");
const mark = n => '[mark label="' + n + '" /]';
const text = [
  mark(1) + " A short introduction with a few words before the longer part of this sentence carries onto the second line.",
  "@@" + mark(10) + "　Developing a reliable layout takes careful inspection of a few sample lines.",
  mark(12) + "While choosing options, compare the space between the first numbers and the prose that follows.",
  mark(123) + "   Four distinct leading numbers keep the frame size and layout consistent.",
  "[paragraph label=\"3\" mode=\"bracket\" /] A numbered paragraph keeps its own placement.",
  "An inline " + mark(7) + " mark should not change the paragraph.",
  mark(8),
  mark(10) + ' [circled label="2" /]',
].join("\n\n");
for (const label of ["本文","問題","設問","解答","解説","全訳"]) {
  const r = markup.render(text, markupOpts(label));
  if (label !== "解説") assert.deepEqual(r.warnings, []);
  assert.equal((r.html.match(/class="blk mark-led-paragraph"/g) || []).length, /^(本文|問題|設問)$/.test(label) ? 4 : 0);
  if (label === "問題") assert.equal(require("../assets/js/markup.js").render(text, markupOpts(label)).html,r.html);
}
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../panel/node_modules/playwright");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PANEL_CHROMIUM || undefined });
  try {
    const page = await browser.newPage({viewport:{width:375,height:812}});
    const origin = "https://booklet-layout.test";
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname.startsWith("/api/")) return route.fulfill({status:404,body:""});
      if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div id="view" class="exam-doc"></div><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    await page.addScriptTag({path:path.join(root,"assets/js/print-booklet.js")});
    await page.evaluate(html => {
      document.querySelector("#view").innerHTML = html;
      document.querySelector("#print-area").innerHTML =
        '<div class="print-part print-part-q"><div class="print-q"><div class="print-field"><div class="exam-doc">' + html + '</div></div></div></div>';
    },markup.render(text,markupOpts("問題")).html);
    function rows(container) {
      return container.locator(".mark-led-paragraph").evaluateAll(nodes => nodes.map(el => {
        const view = el.ownerDocument.defaultView, document = el.ownerDocument, column = el.firstElementChild;
        const label = column.firstElementChild.getBoundingClientRect(), text = column.nextSibling;
        const range = document.createRange(); range.selectNodeContents(text);
        const lines = [...range.getClientRects()];
        const style = view.getComputedStyle(el);
        return {first:lines[0].left-el.getBoundingClientRect().left, remaining:lines.slice(1).map(l=>l.left-el.getBoundingClientRect().left), gap:lines[0].left-label.right, font:parseFloat(style.fontSize), width:label.width};
      }));
    }
    function check(actual, wrapped) {
      assert.equal(actual.length,4);
      if (wrapped) assert.ok(actual[0].remaining.length > 0);
      for (const row of actual) {
        assert.ok(Math.abs(row.first-actual[0].first)<0.6,JSON.stringify(actual));
        assert.ok(Math.abs(row.width-actual[0].width)<0.6);
        assert.ok(Math.abs(row.gap-1.3*row.font)<0.6,JSON.stringify(actual));
        for (const x of row.remaining) assert.ok(Math.abs(x-row.first)<0.6,JSON.stringify(actual));
      }
    }
    check(await rows(page.locator("#view")),true);
    await page.emulateMedia({media:"print"});
    check(await rows(page.locator("#print-area")),false);
    await page.emulateMedia({media:"screen"});
    await page.setViewportSize({width:1280,height:1000});
    await page.evaluate(async () => {
      const frame = await PrintBooklet.prepare(document.querySelector("#print-area"),{pageNumbers:true});
      frame.setAttribute("data-mark-alignment-test","true");
    });
    check(await rows(page.frameLocator("[data-mark-alignment-test]").locator(".pagedjs_pages")),false);
    console.log("Leading mark gaps and hanging alignment passed on screen, normal print and Paged.js.");
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
