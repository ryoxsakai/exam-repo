const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const markup = require("../assets/js/markup.js");
const publicMarkup = require("../assets/js/markup-20261115asterisk.js");
const source = '(i) （ ii ） [iii] ［iv］ (viii) (xii)';
const expected = "(ⅰ) （ ⅱ ） [ⅲ] ［ⅳ］ (ⅷ) (ⅻ)";
const labels = '[question level="2"](IV)[/question] (iii) を参照。\n\n(ii)__The first phrase.__\n\n[blank mode="parenthesis" label="xi" /] [blank mode="bracket" label="VII" /]';
const literal = "I agree. (I) (IV) (xiii) (mix) ((i)) `(ii)` [ref](https://example.com/(ii)) [ipa](ii)[/ipa]";
const visible = html => html.replace(/<[^>]+>/g, "");

for (const renderer of [markup, publicMarkup]) {
  for (const options of [undefined, {answerLines:"print"}, {answerLines:"placeholder"}, {bodyTitles:true}, {commentary:true}, {zenyaku:true}]) {
    assert.equal(visible(renderer.render(source, options).html), expected);
    const result = renderer.render(labels, options);
    assert.deepEqual(result.warnings, []);
    assert.match(visible(result.html), /\(Ⅳ\)\(ⅲ\).*\(ⅱ\)The first phrase\.\(ⅺ\) \[Ⅶ\]/);
    assert.match(result.html, /<sub class="underline-marker">.*>ⅱ<\/span>/);
  }
  assert.match(renderer.render(labels, {commentary:true}).html, /exam-commentary-level-2/);
  assert.ok(renderer.render(literal, {commentary:true}).html.includes("[ref](https://example.com/(ii))"));
  const safe = visible(renderer.render(literal, {commentary:true}).html);
  assert.ok(safe.replace(/&nbsp;/g," ").replace(/ +/g," ").includes("I agree. (I) (IV) (xiii) (mix) ⓘ `(ii)` [ref]"));
  assert.ok(!/[ⅰ-ⅻ]/.test(safe));
  const lead = renderer.mergeLeadSections([{type:"リード文",text:"空所(ii)を見なさい。"}, {type:"設問",text:source}])[0];
  assert.match(visible(renderer.render(lead.text).html), /空所\(ⅱ\)を見なさい/);
  assert.equal(renderer.strip("(i) （ii）"), "(i) （ii）");
}
assert.equal(markup.render(source).html, publicMarkup.render(source).html);
console.log("PASS: Roman I–XII display, untouched literals/choices/source, and shared view/print paths");

if (!process.argv.includes("--browser")) process.exit(0);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../panel/node_modules/playwright");
const root = path.resolve(__dirname, "..");
(async () => {
  const browser = await chromium.launch({executablePath:process.env.PANEL_CHROMIUM || undefined});
  try {
    const page = await browser.newPage({viewport:{width:390,height:800}});
    const origin = "https://exam-roman.test";
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div class="exam-doc" id="view"></div><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    for (const script of ["markup-20261115asterisk.js","print-booklet.js"]) await page.addScriptTag({path:path.join(root,"assets/js",script)});
    await page.evaluate(source => {
      document.querySelector("#view").innerHTML = Markup.render(source).html;
      document.querySelector("#print-area").innerHTML = '<div class="print-part print-part-q"><div class="print-q"><div class="print-field"><div class="exam-doc">' + Markup.render(source,{answerLines:"placeholder"}).html + '</div></div></div></div>';
    }, source);
    assert.equal(await page.locator("#view").textContent(), expected);
    await page.emulateMedia({media:"print"});
    assert.equal(await page.locator("#print-area .exam-doc").textContent(), expected);
    await page.pdf({format:"A4",path:"/tmp/exam-roman-normal.pdf"});
    await page.emulateMedia({media:"screen"});
    await page.evaluate(async () => {
      const frame = await PrintBooklet.prepare(document.querySelector("#print-area"),{pageNumbers:true});
      frame.setAttribute("data-roman-regression","true");
    });
    assert.equal(await page.frameLocator("[data-roman-regression]").locator(".pagedjs_pages .exam-doc").textContent(), expected);
    console.log("PASS: Chromium mobile-width viewer, normal-print PDF, and paginated booklet");
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
