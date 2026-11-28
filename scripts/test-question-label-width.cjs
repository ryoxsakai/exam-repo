"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

for (const asset of ["markup.js", "markup-20261115asterisk.js"]) {
  const context = {};
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../assets/js", asset), "utf8"), context);

  const { Markup } = context;
  const cases = [
    ["Writing Question", "Writing Question"],
    ["Ｗｒｉｔｉｎｇ　Ｑｕｅｓｔｉｏｎ", "Writing Question"],
    ["Short-Answer Questions", "Short-Answer Questions"],
    ["Part A", "Part A"],
    ["a", "ａ"],
    ["(B)", "(Ｂ)"],
    ["1", "１"],
    ["10", "10"],
    ["1.2", "1.2"],
    ["問1", "問１"],
    ["ABC", "ＡＢＣ"],
  ];

  for (const [source, displayed] of cases) {
    assert.ok(Markup.questionBadge({ label: source, level: 1 }).includes(">" + displayed + "</span>"), source);
    const { html, warnings } = Markup.render("{{" + source + "}} Prompt");
    assert.ok(html.includes(">" + displayed + "</span>"), source + " header");
    assert.equal(warnings.length, 0);
  }
  const grouped = Markup.render("{{{Writing Question}}} Prompt").html;
  assert.match(grouped, /class="question-badge question-level-2">Writing Question<\/span>/);
  assert.match(grouped, /class="question-subgroup question-subgroup-level-2"/);
  const bold = Markup.render("**Writing Question:** Prompt").html;
  assert.match(bold, /<strong>Writing Question:<\/strong>/);
  assert.doesNotMatch(bold, /question-badge/);
}

console.log("Exam question label checks passed");
