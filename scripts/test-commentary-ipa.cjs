const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ctx = {
  Difficulty: {BAND_LABEL: {}},
  document: {addEventListener() {}},
  localStorage: {getItem: () => null},
  UI: {el: () => null, escapeHtml: s => String(s)}
};
ctx.window = ctx;
vm.createContext(ctx);

const markupFile = read('index.html').match(/src="(assets\/js\/markup[^"?]*\.js)/)[1];
assert.equal(read(markupFile), read('assets/js/markup.js'));
vm.runInContext(read('assets/js/store.js'), ctx);
vm.runInContext(read(markupFile), ctx);
const hook = 'document.addEventListener("DOMContentLoaded", init);';
const viewer = read('assets/js/viewer.js');
assert.ok(viewer.includes(hook));
vm.runInContext(viewer.replace(hook,
  'window.testIpa = {renderDisplayContent, printField, questionSections};'), ctx);

const positives = [
  [
    "[ipa]θ[/ipa]",
    "θ",
    "/",
    "/"
  ],
  [
    "[ipa]ˈwel.θi[/ipa]（1）",
    "wél.θi",
    "/",
    "/"
  ],
  [
    "[ipa delimiters=\"brackets\"]θiːm[/ipa]",
    "θiːm",
    "[",
    "]"
  ],
  [
    "[ipa delimiters=\"slash\"]ˌɪn.təˈfɪə[/ipa]",
    "ɪ̀n.təfɪ́ə",
    "/",
    "/"
  ],
  [
    "//breθ//",
    "breθ",
    "/",
    "/"
  ],
  [
    "[ipa]β θ χ φ ɣ ð ɛ æ ə ɚ ɡ ŋ ɑ ɔ ʊ ɹ ɜ ʒ ɲ ã n̩ t͡ʃ ǀ ʔ ɾ ɬ ʍ[/ipa]",
    "β θ χ φ ɣ ð ɛ æ ə ɚ ɡ ŋ ɑ ɔ ʊ ɹ ɜ ʒ ɲ ã n̩ t͡ʃ ǀ ʔ ɾ ɬ ʍ",
    "/",
    "/"
  ],
  [
    "[ipa]pəˈfɔːm[/ipa]",
    "pəfɔ́ːm",
    "/",
    "/"
  ],
  [
    "//ˌæk.sɪˈden.təl//",
    "æ̀k.sɪdén.təl",
    "/",
    "/"
  ],
  [
    "[ipa]ˈt͡ʃaɪld[/ipa]",
    "t͡ʃáɪld",
    "/",
    "/"
  ],
  [
    "[ipa]ˈa͡ɪ[/ipa]",
    "á͡ɪ",
    "/",
    "/"
  ],
  [
    "[ipa]ˈã[/ipa]",
    "ã́",
    "/",
    "/"
  ],
  [
    "[ipa]ˈi̯a[/ipa]",
    "i̯á",
    "/",
    "/"
  ],
  [
    "[ipa]ˈn̩a[/ipa]",
    "ˈn̩a",
    "/",
    "/"
  ],
  [
    "[ipa]ˈl̍ɪ[/ipa]",
    "ˈl̍ɪ",
    "/",
    "/"
  ],
  [
    "[ipa]ˈθ[/ipa]",
    "ˈθ",
    "/",
    "/"
  ],
  [
    "[ipa]ˈt.a[/ipa]",
    "ˈt.a",
    "/",
    "/"
  ],
  [
    "[ipa]ˈt a[/ipa]",
    "ˈt a",
    "/",
    "/"
  ],
  [
    "[ipa]ˈt‿a[/ipa]",
    "ˈt‿a",
    "/",
    "/"
  ],
  [
    "[ipa]ˈt-a[/ipa]",
    "ˈt-a",
    "/",
    "/"
  ],
  [
    "[ipa]ˈtˌa[/ipa]",
    "ˈtà",
    "/",
    "/"
  ],
  [
    "[ipa]ˈˌta[/ipa]",
    "ˈˌta",
    "/",
    "/"
  ],
  [
    "[ipa]ˈkátə[/ipa]",
    "ˈkátə",
    "/",
    "/"
  ],
  [
    "[ipa]ˈkátə[/ipa]",
    "ˈkátə",
    "/",
    "/"
  ]
];
const negatives = [
  "http://theme//word// and https://example.com/word",
  "/θiːm/",
  "[ipa]http://theme[/ipa]",
  "[ipa]θ[other]i[/ipa]",
  "[ipa]θ\nword[/ipa]",
  "[ipa] θ [/ipa]",
  "[ipa]α[/ipa]",
  "[ipa]ˈː[/ipa]",
  "[ipa delimiters=\"angles\"]θiːm[/ipa]",
  "[ipa]θi<script>[/ipa]",
  "x//breθ//",
  "//breθ//θ",
  "//breθ///",
  "// breθ //"
];

for (const render of [ctx.testIpa.renderDisplayContent, ctx.testIpa.printField]) {
  for (const [source, body, before, after] of positives) {
    const html = render('解説', source, {});
    assert.ok(html.includes('<span class="exam-ipa-token">' + before +
      '<span class="exam-ipa">' + body + '</span>' + after + '</span>'), source);
    assert.ok(!render('本文', source, {}).includes('class="exam-ipa"'), source);
  }
  for (const source of negatives) {
    assert.ok(!render('解説', source, {}).includes('class="exam-ipa"'), source);
  }
  assert.ok(render('解説', positives[1][0], {}).replace(/<[^>]*>/g, '').includes('（1）'));
  assert.ok(!render('解説', '[ipa]θi<script>[/ipa]', {}).includes('<script>'));
}

for (const record of [
  {problem_text: '{{解説}}\n\n[ipa]θ[/ipa]'},
  {problem_text: '問題文', commentary_text: '[ipa]θ[/ipa]'}
]) {
  const commentary = ctx.testIpa.questionSections(record, false).find(s => s.type === '解説');
  assert.ok(ctx.testIpa.printField(commentary.type, commentary.text, {}).includes('<span class="exam-ipa">θ</span>'));
}
assert.equal(ctx.Markup.normalizeTags('[ipa]ˌɪn.təˈfɪə[/ipa]'), '[ipa]ˌɪn.təˈfɪə[/ipa]');
console.log('IPA commentary typography and display-only stress verified for screen and print');
