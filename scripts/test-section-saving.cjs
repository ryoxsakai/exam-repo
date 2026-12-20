// Run with Node.js 24+: node scripts/test-section-saving.cjs
// DOM and API boundaries are mocked; no live exam data is read or written.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const initMarker = /^  document\.addEventListener\("DOMContentLoaded", (?:async )?function \(\) \{/m;
const settingsSource = read('assets/js/settings.js');
assert.ok(initMarker.test(settingsSource), 'Settings test hook must match initialization');
const nodes = new Map(), errorToasts = [];
const el = id => {
  if (!nodes.has(id)) nodes.set(id, { value: '', innerHTML: '', textContent: '',
    classList: { add() {}, remove() {} }, appendChild() {} });
  return nodes.get(id);
};
const browser = { console, document: { addEventListener() {} },
  localStorage: { getItem: () => null, setItem() {} },
  UI: { el, $: () => null, $all: () => [], setActiveTab() {}, toast(message, kind) { if (kind === 'err') errorToasts.push(message); }, create: () => ({ innerHTML: '' }), openModal() {},
    escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;') } };
browser.window = browser;
vm.createContext(browser);
for (const file of ['store', 'markup', 'exam-tag-toolbar', 'corpus', 'difficulty']) {
  vm.runInContext(read(`assets/js/${file}.js`), browser);
}
vm.runInContext(settingsSource.replace(initMarker, marker =>
  '  window.sectionSavingTest = { collectReg, ingSectionsToQuestion, previewReg, examSections, renderReg, saveReg, loadExamIntoForm, registerIngest, ingSectionTypes, state };\n' + marker), browser);
const grammar = read('assets/js/markup.js').split('var tagRules = {')[1].split('};')[0];
const tagNames = [...grammar.matchAll(/(?:^|,)\s*"?(\w[\w-]*)"?:/gm)].map(match => match[1]);
const snippets = browser.ExamMarkupToolbar.definitions;
const buttonTags = new Set(snippets.map(item => item.b.match(/\[([a-z-]+)/)?.[1]));
assert.deepEqual(tagNames.filter(name => !buttonTags.has(name)), [], 'Every renderer tag should have a shortcut in the shared toolbar');
const api = browser.sectionSavingTest;
const sections = text => plain(browser.Markup.parseSections(text));
for (const [id, value] of Object.entries({ 'reg-year': '2023', 'reg-university': 'テスト大学',
  'reg-schedule': '一般', 'reg-qnum': '3', 'reg-label': ' III ', 'reg-category': '長文' })) el(id).value = value;
const sec = (type, text) => ({ type, text });
const lead = 'Read the article and answer the questions.';
const body = '[1] The article is short. It ends here.';
const source = '!!!!出典: Example magazine!!!!';
const editorNote = '※選択肢より問題を復元\n{{99}} Reference only.';
const editorialSections = [
  sec('リード文', lead), sec('本文', body + '\n\n' + source), sec('編集注', editorNote),
  sec('設問', '{{56}} Choose.'), sec('解答', '{{56}} CorrectAnswer'), sec('解説', 'Answer explanation.')
];
const fixtures = [
  [sec('リード文', lead), sec('本文', body), sec('設問', '{{問1}} Choose [[1]].')],
  [sec('リード文', '次の問いに答えよ。'), sec('問題', '{{問1}} Which is correct?')],
  [sec('問題', 'Part one.'), sec('問題', 'Part two.'), sec('解答', 'A'), sec('問題', 'Part three.')],
  [sec('リード文', 'Read passage A.'), sec('本文', 'Alpha.'), sec('設問', '{{問1}} A?'),
    sec('リード文', 'Read passage B.'), sec('本文', 'Beta.'), sec('問題', '{{問2}} B?')],
  [sec('リード文', 'First instruction.\nSecond line.'), sec('リード文', 'Another instruction.'), sec('本文', body)],
  [sec('本文', body), sec('リード文', 'Trailing instruction.')],
  [sec('リード文', 'Only an instruction.')],
  [sec('リード文', 'For answers:'), sec('解答', 'A'), sec('リード文', 'For commentary:'), sec('解説', 'Explanation.')],
  [sec('解答', 'A'), sec('解説', 'First.'), sec('解答', 'B'), sec('解説', 'Second.'), sec('全訳', '《題》\n全訳。')],
  [sec('問題', 'Legacy text without section headers.\n{{問1}} A?')],
  [sec('本文', '@@**Old merged instruction.**\n\n' + body), sec('設問', '{{問1}} Choose.')],
  [sec('本文', body), sec('注意事項', 'Custom Japanese section.'), sec('問題', 'Next question.')]
];
fixtures.push(editorialSections);
fixtures.push([sec('設問', '{{問7}} Parent\n{{{(1)}}} Child\n{{{{a}}}} Grandchild\n((1)) First'), sec('解答','{{問7}}\n{{{(1)}}}\n{{{{a}}}} ((1))'), sec('解説','{{問7}}\n{{{(1)}}} Reason')]);
fixtures.push([sec('本文', 'First.\n\n[[=A=]]\n\nNext.'), sec('設問', '{{問1}} 空所 [[=A=]] を選ぶ。'), sec('解答', '[[=A=]] ((1))')]);
// Literal text beside a section-looking label must not disappear during editing.
// Cover repeated saves through both serializers, with real section boundaries
// after multiline literals and free notes retained inside their owning section.
for (const newline of ['\n', '\r\n']) {
  fixtures.push([
    sec('リード文', 'Read the literal examples.'),
    sec('本文', [
      'Alpha.', '{{全訳}}<!--literal example-->', '`code`{{解答}}',
      '{{解説}}<br>', '<span title="example">{{設問}}</span>',
      '<!--', '{{全訳}}', '-->{{解答}}', 'Omega.',
      ':::注釈', '{{全訳}}', 'A literal note.', ':::', 'Body tail.'
    ].join(newline)),
    sec('設問', '{{問1}} Choose.'), sec('全訳', '《題》\n実際の全訳。')
  ]);
  const rawBody = fixtures.at(-1)[1].text;
  assert.deepEqual(sections(['{{本文}}', rawBody, '{{全訳}}', 'Actual translation.'].join(newline)),
    [sec('本文', rawBody), sec('全訳', 'Actual translation.')],
    'Literal masking must not create section headers or discard their original lines');
  assert.match(browser.Markup.strip('##->missing##<!--example-->'), /##->missing##/,
    'Masking an adjacent literal must not create a standalone annotation directive');
}
let rounds = 0;
for (const [fixtureIndex, original] of fixtures.entries()) {
  let current = plain(original), previous = null;
  for (let round = 0; round < 4; round++) {
    const before = JSON.stringify(current);
    api.state.reg.sections = current;
    const regular = plain(api.collectReg().questions[0]);
    const imported = plain(api.ingSectionsToQuestion({ questionNumber: 3, category: ' 長文 ', sections: current }));
    assert.deepEqual(sections(regular.problemText), original, `Fixture ${fixtureIndex}, save ${round}: section boundaries`);
    for (const key of ['problemText', 'answerText', 'commentaryText']) assert.equal(regular[key], imported[key]);
    assert.equal(regular.answerText, original.filter(s => s.type === '解答').map(s => s.text).join('\n\n'));
    assert.equal(regular.commentaryText, original.filter(s => s.type === '解説').map(s => s.text).join('\n\n'));
    assert.equal(regular.label, 'III');
    assert.equal(regular.questionNumber, 3);
    assert.equal(imported.category, '長文');
    assert.equal(JSON.stringify(current), before, 'Saving must not mutate editor state');
    if (previous !== null) assert.equal(regular.problemText, previous, 'Repeated save must be stable');
    previous = regular.problemText;
    current = sections(previous);
    rounds++;
  }
}
assert.equal(api.ingSectionsToQuestion({ sections: [] }).problemText, '');
const withEmptyLead = api.ingSectionsToQuestion({ sections: [sec('リード文', ''), sec('本文', body), sec('リード文', '')] });
assert.deepEqual(sections(withEmptyLead.problemText), [sec('本文', body)], 'Blank placeholders must not add content');
api.state.reg.sections = plain(fixtures[0]);
const beforePreview = JSON.stringify(api.state.reg.sections);
api.previewReg();
assert.equal(JSON.stringify(api.state.reg.sections), beforePreview);
assert.match(el('preview-body').innerHTML, /<strong>Read the article and answer the questions\.<\/strong>/);
assert.doesNotMatch(el('preview-body').innerHTML, /exam-section-title">リード文/);
assert.match(el('preview-body').innerHTML, /\(7 words\)/, 'Preview metrics must exclude the lead');
assert.equal(sections(api.collectReg().questions[0].problemText)[0].type, 'リード文', 'Preview must not affect the next save');
let boxes = [];
browser.UI.create = () => ({ innerHTML: '' });
el('reg-sections').appendChild = box => boxes.push(box.innerHTML);
api.state.config.section_types = ['問題', '本文'];
api.renderReg();
assert.match(boxes[0], /<option value="リード文" selected>リード文<\/option>/);
assert.match(boxes[0], /<option value="編集注">編集注<\/option>/);
assert.equal(api.ingSectionTypes().filter(type => type === '編集注').length, 1);
api.state.config.section_types.push('編集注');
assert.equal(api.ingSectionTypes().filter(type => type === '編集注').length, 1);
api.state.config.section_types.pop();
assert.deepEqual(plain(api.state.config.section_types), ['問題', '本文'], 'Loaded types must not mutate saved configuration');

vm.runInContext(read('assets/js/viewer.js').replace('document.addEventListener("DOMContentLoaded", init);',
  'window.viewerTest = { questionSections, examSections, buildPrintHtml, renderField, renumberPrintSections, corpusSectionTypes, questionSectionText };'), browser);
const stored = api.ingSectionsToQuestion({ sections: plain(fixtures[0]) }).problemText;
const display = plain(browser.viewerTest.examSections(stored));
assert.equal(display[0].type, '本文');
assert.equal(display[0].text, '@@**' + lead + '**\n\n' + body);
assert.equal(display[0].metricText, body);
const legacyDisplay = plain(browser.viewerTest.examSections('{{本文}}\n' + display[0].text + '\n{{設問}}\n{{問1}} Choose [[1]].'));
assert.deepEqual(display.map(s => [s.type, s.text]), legacyDisplay.map(s => [s.type, s.text]), 'Legacy and separate leads retain the same display text');
const print = browser.viewerTest.buildPrintHtml({ questions: [{ question_number: 3, problem_text: stored }] }, {}, false);
assert.match(print, /<strong>Read the article and answer the questions\.<\/strong>/);
assert.doesNotMatch(print, /exam-section-title">リード文/);
const editorialText = api.ingSectionsToQuestion({ sections: editorialSections }).problemText;
const editorialQ = { question_number: 3, problem_text: editorialText };
const editorialDisplay = plain(browser.viewerTest.examSections(editorialText));
assert.deepEqual(editorialDisplay.map(s => s.type), ['本文', '編集注', '設問', '解答', '解説']);
assert.match(browser.viewerTest.renderField('編集注', '', editorNote), /data-sectype="編集注"[\s\S]*?exam-section-title">編集注[\s\S]*?※選択肢より問題を復元/);
assert.equal(editorialDisplay[0].metricText, body + '\n\n' + source);
api.state.reg.sections = plain(editorialSections);
api.previewReg();
assert.match(el('preview-body').innerHTML, /exam-section-title">編集注[\s\S]*?※選択肢より問題を復元/);
const notePrint = browser.viewerTest.buildPrintHtml({ questions: [editorialQ] }, { hideLabels: true }, false);
assert.match(notePrint, /Example magazine[\s\S]*?<div class="print-field-label">編集注<\/div>[\s\S]*?※選択肢より問題を復元[\s\S]*?Choose\./);
assert.equal((notePrint.match(/※選択肢より問題を復元/g) || []).length, 1, 'The note belongs only to the problem side');
const renumberedEditorial = plain(browser.viewerTest.renumberPrintSections(editorialSections));
assert.equal(renumberedEditorial[2].text, editorNote);
assert.equal(renumberedEditorial[3].text, '{{1}} Choose.');
assert.equal(renumberedEditorial[4].text, '{{1}} CorrectAnswer');
assert.ok(!browser.viewerTest.corpusSectionTypes([editorialQ]).includes('編集注'));
assert.doesNotMatch(browser.viewerTest.questionSectionText(editorialQ), /Reference only/);
assert.equal(browser.viewerTest.questionSectionText(editorialQ, ['編集注']), '');
console.log(`PASS: ${fixtures.length} fixtures × 4 save/load cycles (${rounds}); both serializers, legacy formats, previews, print, metrics, and type dropdown`);

// Apply the common order only after collecting embedded sections and legacy
// columns. Never mutate the editor, duplicate content, or reorder the prompts.
const mixedOrder = [sec('本文','Body'),sec('設問','Choose'),sec('全訳','Translation'),
  sec('編集注','Note'),sec('解説','Explanation'),sec('解答','Answer')];
const ordered = [mixedOrder[0],mixedOrder[1],mixedOrder[5],mixedOrder[3],mixedOrder[4],mixedOrder[2]];
const untouched = JSON.stringify(mixedOrder);
api.state.reg.sections = mixedOrder;
assert.deepEqual(sections(api.collectReg().questions[0].problemText),ordered);
assert.deepEqual(sections(api.ingSectionsToQuestion({sections:mixedOrder}).problemText),ordered);
api.previewReg();
assert.match(el('preview-body').innerHTML,/Answer[\s\S]*Explanation[\s\S]*Translation/);
assert.equal(JSON.stringify(mixedOrder),untouched);
assert.deepEqual(plain(browser.Markup.orderAnswerSections(ordered)),ordered);
assert.deepEqual(plain(browser.Markup.orderAnswerSections([mixedOrder[2],mixedOrder[5]])),[mixedOrder[5],mixedOrder[2]]);
const group = [sec('リード文','For the translation'),mixedOrder[2],mixedOrder[4]];
assert.deepEqual(plain(browser.Markup.orderAnswerSections(group)), group);
for (const legacy of [false,true]) {
  const q = { question_number: 1, problem_text: '{{問題}}\nChoose\n{{全訳}}\nTranslation' +
    (legacy ? '' : '\n{{解答}}\nAnswer\n{{解説}}\nExplanation'),
    answer_text: legacy ? 'Answer' : 'Duplicate', commentary_text: legacy ? 'Explanation' : 'Duplicate' };
  const before = JSON.stringify(q);
  for (const renumber of [false,true]) {
    assert.deepEqual(plain(browser.viewerTest.questionSections(q,renumber)).map(s=>s.type),['問題','解答','解説','全訳']);
    const html = browser.viewerTest.buildPrintHtml({questions:[q]}, {renumber,compactCommentary:renumber,optimizeAnswers:renumber},false);
    assert.match(html,/Choose[\s\S]*Answer[\s\S]*Explanation[\s\S]*Translation/);
    assert.doesNotMatch(html,/Duplicate/);
  }
  assert.equal(JSON.stringify(q),before);
}

// Exercise actual save/load entrypoints with an in-memory API and minimal DOM.
async function editorApiTest() {
  const writes = [];
  let question = { question_number: 3, category: '長文', problem_text: stored,
    answer_text: 'A', commentary_text: 'Legacy commentary.' };
  function persist(payload) {
    writes.push(plain(payload));
    const q = payload.questions[0];
    question = { question_number: q.questionNumber, category: q.category, label: q.label,
      problem_text: q.problemText, answer_text: q.answerText, commentary_text: q.commentaryText };
    return Promise.resolve({ exam: { id: 42 } });
  }
  browser.Api = {
    getExam: () => Promise.resolve({ exam: { id: 42, university_name: 'テスト大学', year: 2023,
      schedule: '一般', questions: [plain(question)] } }),
    updateExam: (id, payload) => { assert.equal(id, 42); return persist(payload); },
    createExam: persist,
    getConfig: () => Promise.resolve({ schedules: ['一般'], year_presets: ['2023'], question_categories: ['長文'],
      section_types: ['問題', '本文', '設問', '解答', '解説', '全訳'] }),
    getUniversities: () => Promise.resolve({ universities: [{ id: 1, name: 'テスト大学' }] })
  };
  const flush = () => new Promise(resolve => setImmediate(resolve));
  for (let i = 0; i < 3; i++) {
    api.loadExamIntoForm(42, 3, true);
    await flush();
    assert.equal(api.state.reg.sections[0].type, 'リード文');
    assert.deepEqual(plain(api.state.reg.sections.slice(-2)), [sec('解答', 'A'), sec('解説', 'Legacy commentary.')],
      'Legacy answer columns should be loaded once, with no duplication after resaving');
    api.state.reg.sections[0].text = lead + ' Revision ' + (i + 1) + '.';
    api.previewReg();
    api.saveReg();
    await flush();
    assert.equal(writes.length, i + 1);
    assert.deepEqual(sections(question.problem_text), plain(api.state.reg.sections));
  }
  question = { question_number: 3, category: '長文',
    problem_text: '{{本文}}\n@@**Old merged instruction.**\n\n' + body,
    answer_text: 'A', commentary_text: 'Legacy commentary.' };
  api.loadExamIntoForm(42, 3, true);
  await flush();
  api.saveReg();
  await flush();
  assert.equal(sections(question.problem_text)[0].text, '@@**Old merged instruction.**\n\n' + body);
  assert.equal(question.answer_text, 'A');
  assert.equal(question.commentary_text, 'Legacy commentary.');
  api.state.reg.editingExamId = null;
  api.state.reg.sections = plain(fixtures[1]);
  api.saveReg();
  await flush();
  assert.deepEqual(sections(question.problem_text), fixtures[1]);
  assert.equal(api.state.reg.editingExamId, 42, 'New registration should transition to editing');
  api.state.ing = { universityName: 'テスト大学', year: 2023, schedule: '一般',
    questions: [{ questionNumber: 3, category: '長文', sections: plain(fixtures[3]) }] };
  api.registerIngest();
  await flush();
  assert.deepEqual(sections(question.problem_text), fixtures[3]);
  assert.equal(writes.length, 6);
  assert.deepEqual(errorToasts, [], 'Save/load paths must not swallow errors into UI toasts');
  console.log('PASS: actual edit/save/reload × 3, legacy-column fallback, new registration, and import registration entrypoints with mocked DOM/API');
}
editorApiTest().catch(error => { console.error(error); process.exitCode = 1; });
