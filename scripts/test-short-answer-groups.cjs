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
  const parent = n => '[question badge="plain"](' + n + ')[/question]';
  const mark = n => '[mark label="' + n + '" /] [circled label="' + (n % 5 + 1) + '" /]';
  const grouped = [parent(1), mark(7), mark(8), mark(9), parent(2), mark(10), mark(11), mark(12)].join('\n');
  for (const sample of [grouped, M.normalizeTags(grouped),
        grouped.replace(parent(1), '[question]問4[/question]').replace(parent(2), '[question badge="outline"]問5[/question]')]) {
    const html = api.renderOptimizedAnswers(sample, {});
    assert.equal(count(html,'print-answer-group'),2);
    assert.equal(count(html,'print-answer-item'),6);
    assert.equal(count(html,'mark-number'),6);
    assert.equal(count(html,'question-subgroup question-subgroup-level-2'),2);
    assert.equal(plain(html),plain(M.render(sample).html));
    assert.match(html,/９[\s\S]*?question-block-header[\s\S]*?10/);
  }
  // A second parent, explanation or blank label must not become part of the previous short mark.
  for (const tail of ['\ncontinuation','\n[blank mode="answer" label="B" /] yes',
        '\n[question level="3"]a[/question] no','\n[mark label="9" /] [blank mode="answer" label="C" /] word']) {
    const ambiguous = [parent(1),mark(7),mark(8)].join('\n') + tail;
    assert.equal(api.renderOptimizedAnswers(ambiguous,{}),M.render(ambiguous).html);
  }
  const simple = [mark(21), mark(22)].join('\n');
  assert.equal(count(api.renderOptimizedAnswers(simple,{}),'print-answer-item'),2);
  assert.equal(plain(api.renderOptimizedAnswers(simple,{})),plain(M.render(simple).html));
  console.log('PASS: compact sibling choices, words, and true/false answers keep their parent and sequence');
};
