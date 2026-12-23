const assert = require("node:assert/strict"), fs = require("node:fs");
const canonical = require("../assets/js/markup.js");
const published = require("../assets/js/markup-20261115asterisk.js");
const options = {section:"設問"};
const fixture = "[question]問7[/question] 下線部(ア)〜（カ）、marked (ii) in the text. 選択肢(a)〜(d)から選べ。\n\n[ref]大問1[/ref] [ref](IV)[/ref]";
const visible = html => html.replace(/<[^>]+>/g,"");
for (const markup of [canonical,published]) {
  const h = markup.render(fixture, options);
  assert.deepEqual(h.warnings, []);
  assert.equal((h.html.match(/class="gothic-text"><strong>/g) || []).length, 5);
  assert.equal((h.html.match(/class="question-badge"/g) || []).length,1);
  assert.match(visible(h.html),/下線部\(ア\)〜（カ）、marked \(ⅱ\) in the text\. 選択肢ⓐ〜ⓓから選べ。大問１ \(Ⅳ\)/);
  assert.match(visible(markup.render("(a)〜(d)のうち、正しいものを1つ選べ。", options).html), /^ⓐ〜ⓓ/);
  assert.match(visible(markup.render("Read options (a), (b) and (c).", options).html), /ⓐ, ⓑ and ⓒ/);
  assert.match(visible(markup.render("Translate the words marked (1), (2), and (3).", options).html), /\(１\), \(２\), and \(３\)/);
  const plain = "ordinary (a) and (I) are not labels. (a), (b) are variables.";
  assert.equal(markup.render(plain, options).html, markup.render(plain).html);
  const body = "Options (a) and (b) are merely quoted here.";
  assert.doesNotMatch(markup.render(body,{section:"本文"}).html,/ⓐ|gothic-text/);
  const literal = "`選択肢(a)` [name](https://example.com/(a)) [blank mode=\"parenthesis\" label=\"A\" /]";
  assert.doesNotMatch(markup.render(literal,options).html,/ⓐ|gothic-text/);
  assert.match(markup.render("下線部(ア)__word__ と ((a))。",options).html,/class="underline-marker"/);
  const merged = markup.mergeLeadSections([{type:"リード文",text:"選択肢(a)〜(d)から選べ。"},{"type":"本文","text":body}])[0];
  const leadHtml = markup.render(merged.text,{section:merged.type}).html;
  assert.equal((leadHtml.match(/choice-label-text/g)||[]).length,2);
  for (const sample of ["(ii)","［ア］","[iii]","大問1","(I)"]) {
    const source = "[ref]"+sample+"[/ref]";
    const rendered = markup.render(source);
    assert.deepEqual(rendered.warnings,[]);
    assert.match(rendered.html,/gothic-text/);
    assert.equal(markup.strip(source),markup.strip(sample));
  }
  assert.ok(markup.render("[ref][/ref]").warnings.length);
  assert.equal(markup.render("[ref]大問1[/ref]",{answerLines:"print",section:"設問"}).html,markup.render("[ref]大問1[/ref]",{section:"設問"}).html);
}
assert.equal(published.render(fixture,options).html,canonical.render(fixture,options).html);
for(const [file,re] of [["assets/js/viewer.js",/section: label, alignLeadingMarks/],["assets/js/settings.js",/section: label, alignLeadingMarks/],["panel/app.js",/section: field === "problem_text" \? s.type/],["assets/js/exam-tag-toolbar.js",/文中参照.*\[ref\]/]]) assert.match(fs.readFileSync(file,"utf8"),re);
console.log("PASS: prompt references/choices and explicit tags, preserved hierarchy, viewer/print/editor/panel");

if (!process.argv.includes("--browser")) process.exit(0);
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../panel/node_modules/playwright");
(async () => {
  const browser = await chromium.launch({executablePath:process.env.PANEL_CHROMIUM || undefined});
  const root = path.resolve(__dirname,".."), origin = "https://exam-reference.test";
  try {
    const page = await browser.newPage({viewport:{width:390,height:800}});
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><div class="exam-doc" id="view"></div><div id="print-area" class="print-out fs-sm lh-3"></div>'});
      const file = path.resolve(root,"."+url.pathname);
      if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:""});
      return route.fulfill({path:file});
    });
    await page.goto(origin);
    for (const file of ["markup-20261115asterisk.js","print-booklet.js"]) await page.addScriptTag({path:path.join(root,"assets/js",file)});
    await page.evaluate(fixture => {
      document.querySelector("#view").innerHTML = Markup.render(fixture,{section:"設問"}).html;
      document.querySelector("#print-area").innerHTML = '<div class="print-part print-part-q"><div class="print-q"><div class="print-field"><div class="exam-doc">' + Markup.render(fixture,{section:"設問",answerLines:"placeholder"}).html + '</div></div></div></div>';
    },fixture);
    async function assertDisplay(doc) {
      const selection = await doc.locator(".choice-label-text").allTextContents();
      assert.deepEqual(selection,["ⓐ","ⓓ"]);
      assert.equal(await doc.locator(".question-badge").count(),1);
      const refs = await doc.locator(".gothic-text strong").evaluateAll(ns=>ns.map(n=>[n.textContent,getComputedStyle(n).fontWeight,getComputedStyle(n).fontFamily]));
      assert.deepEqual(refs.map(r=>r[0]),["(ア)","（カ）","(ⅱ)","大問１","(Ⅳ)"]);
      assert.ok(refs.every(r=>Number(r[1])>=700&&r[2].includes("Kosugi")),JSON.stringify(refs));
      assert.ok(await doc.locator(".gothic-text .marker-label").evaluateAll(ns=>ns.every(n=>getComputedStyle(n).fontFamily.includes("Kosugi"))));
    }
    await assertDisplay(page.locator("#view"));
    await page.emulateMedia({media:"print"});
    await assertDisplay(page.locator("#print-area"));
    await page.emulateMedia({media:"screen"});
    await page.evaluate(async () => {
      const frame = await PrintBooklet.prepare(document.querySelector("#print-area"),{pageNumbers:true});
      frame.setAttribute("data-ref-regression","true");
    });
    await assertDisplay(page.frameLocator("[data-ref-regression]").locator(".pagedjs_pages"));
    console.log("PASS: bold Kosugi references and circled choices in viewer, normal print, and booklet");
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
