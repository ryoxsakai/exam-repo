const assert = require('node:assert/strict');
const { render } = require('../assets/js/markup-20261115asterisk.js');
const child = n => `[question level="2" style="inverse"]${n}[/question]`;
const src = `[question]問4[/question] 次の${child(1)}と${child(2)}を読め。\n${child(1)} sample [[6]]\n${child(2)} sample [[7]]\n`;
for (const opts of [{}, { lead: true }, { answerLines: 'print' }]) {
  const { html } = render(src, opts);
  assert.equal((html.match(/question-badge-inverse/g) || []).length, 4);
  assert.equal((html.match(/question-subgroup-level-2/g) || []).length, 2);
  assert.equal((html.match(/class="blank-badge"/g) || []).length, 2);
  assert(!html.includes('[question'));
  assert(html.includes('question-badge">問４</span>'));
}
assert(!render('[question level="2"](2)[/question] text').html.includes('question-badge-inverse'));
assert(!render('[question level="1" style="inverse"]2[/question]').html.includes('question-badge-inverse'));
assert(!render('[question level="2" style="inverse"]<b>2</b>[/question]').html.includes('question-badge-inverse'));
console.log('inverse child numbering OK');
for (const opts of [{}, { lead: true }, { answerLines: 'print' }]) {
  const { html } = render(`{{問10}} ${child(9)} ((1))　${child(10)} ((2))\n${child(99)} sample`, opts);
  assert(html.includes('question-badge-inverse">9</span>'));
  assert(html.includes('question-badge-inverse"><span class="question-badge-two-digits">10</span></span>'));
  assert(html.includes('question-badge-inverse"><span class="question-badge-two-digits">99</span></span>'));
  assert(html.includes('question-badge">問10</span>'));
}
const { readFileSync } = require('node:fs');
for (const file of ['main.css', 'main-20261118squareimages.css']) {
  const css = readFileSync(require('node:path').join(__dirname, '../assets/css', file), 'utf8');
  assert.match(css, /\.question-badge\.question-badge-inverse \{\s*[^}]+width: 1\.15em; height: 1\.15em; padding: 0;/);
  assert.match(css, /\.question-badge-inverse > \.question-badge-two-digits \{ font-size: \.84em; \}/);
}
