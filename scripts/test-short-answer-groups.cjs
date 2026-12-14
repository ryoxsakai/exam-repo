// Real renderer and label markup, independent of browser geometry.
const assert = require('node:assert/strict');
module.exports = function checkGroups(api, M) {
  const mixed = [
    '[question]問1[/question]',
    '[question level="2"](i)[/question] [circled label="B" /]',
    '[question level="2"](ii)[/question] [circled label="A" /]',
    '[question]問2[/question] A sentence referring to (i) and (ii).',
    '[question]問3[/question]',
    '[blank mode="answer" label="ア" /] third',
    '[blank mode="answer" label="イ" /] fourth',
    '[question]問4[/question]',
    '[question level="2"](1)[/question] ○',
    '[question level="2"](2)[/question] ×'
  ].join('\n');
  const result = api.renderOptimizedAnswers(mixed, {});
  const count = (s, c) => s.split('class="' + c + '"').length - 1;
  assert.equal(count(result,'print-answer-group'),3);
  assert.equal(count(result,'print-answer-item'),6);
  assert.equal(count(result,'question-badge question-level-2'),4);
  assert.equal(count(result,'blank-answer-label'),2);
  const plain = s => s.replace(/<[^>]*>|&#8288;|[\s\u2060]/g,'');
  assert.equal(plain(result),plain(M.render(mixed).html),'no repeated, omitted or reordered answers');
  // Do not flatten multiline prose, notes, or deeper hierarchy.
  const a = '{{問1}}\n{{{(a)}}} yes\n{{{(b)}}} no';
  for (const other of ['\nExplanation', '\n{{{{(1)}}}} detail', '\n##term::語義##', '\n{{{(c)}}}']) {
    assert.equal(api.renderOptimizedAnswers(a + other,{}), M.render(a + other).html);
  }
  assert.equal(count(api.renderOptimizedAnswers(a,{}),'print-answer-item'),2);
  console.log('PASS: compact sibling choices, words, and true/false answers keep their parent and sequence');
};
