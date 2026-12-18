const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const viewer = fs.readFileSync(path.join(root, "assets/js/viewer.js"), "utf8");
const markup = require(path.join(root, "assets/js/markup-20261115asterisk.js"));
const start = viewer.indexOf("  function renderOptimizedAnswers(");
const end = viewer.indexOf("  // Literal source notes", start);
assert.ok(start >= 0 && end > start);
const render = new Function("Markup", viewer.slice(start, end) + "\nreturn renderOptimizedAnswers;")(markup);

const groups = (html) => [...html.matchAll(/class="print-answer-group"/g)].length;
const shorts = Array.from({ length: 8 }, (_, i) => "{{問" + (i + 1) + "}}((" + (i % 4 + 1) + "))").join("　");
const long = "(A) 第一の資料を用いて理由を具体的に説明する　(B) もう一つの資料を参照して同じ傾向が見られるかを判断する。（各15～30字）";
assert.ok(long.length < 80);
const mixed = render(shorts + "\n\n{{問9}} " + long + "\n{{問10}}((1))\n{{問11}}((2))", {});
assert.equal(groups(mixed), 3);
assert.equal([...mixed.matchAll(/class="print-answer-item(?: print-answer-long)?"/g)].length, 11);
assert.equal([...mixed.matchAll(/class="print-answer-item print-answer-long"/g)].length, 1);
assert.ok(mixed.indexOf("問８") < mixed.indexOf("print-answer-long"));
assert.match(mixed.slice(mixed.indexOf("print-answer-long")), /問(?:10|１０)/);
assert.ok(mixed.includes("同じ傾向が見られるかを判断する"));
assert.equal(groups(render(shorts, {})), 1);
assert.match(render("{{問1}} First line.\nSecond line.", {}), /print-answer-long/);
