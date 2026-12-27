const assert = require('node:assert/strict');
const path = require('node:path');
for (const file of ['markup.js','markup-20261115asterisk.js']) {
  const {render} = require(path.join(__dirname,'../assets/js',file));
  const group = '[question level="2" badge="plain"](A):[/question] [aligned-choices /] [choice label="1" /] harms [choice label="2" /] changes [choice label="3" /] declines [choice label="4" /] promotes\n[question level="2" badge="plain"](B):[/question] [aligned-choices /] [choice label="1" /] exposed [choice label="2" /] subjected [choice label="3" /] closed [choice label="4" /] compared';
  const compact = render(group);
  assert.equal(compact.warnings.length,0);
  assert.equal((compact.html.match(/class="exam-blank-choice-row"/g)||[]).length,2);
  assert.equal((compact.html.match(/class="exam-blank-choice-option"/g)||[]).length,8);
  assert.match(compact.html,/\(Ａ\):/);
  assert.match(compact.html,/\(Ｂ\):/);
  const legacy = render('[question]1[/question] [aligned-choices /] ((a)) first　((b)) second　((c)) third　((d)) fourth');
  assert.match(legacy.html,/exam-blank-choice-row/);
  const implicit = render('空欄[[1]] ((A)) first　((B)) second　((C)) third　((D)) fourth\n空欄[[2]] ((A)) one　((B)) two　((C)) three　((D)) four');
  assert.equal((implicit.html.match(/class="exam-blank-choice-row"/g)||[]).length,2);
  assert.match(render(group.replaceAll("[aligned-choices /] ", "")).html,/exam-blank-choice-row/);
  for(const invalid of [
    group.split('\n')[0].replace('label="3"','label="2"'),
    group.split('\n')[0].replace('(A):','A):')
  ]) assert.doesNotMatch(render(invalid).html,/exam-blank-choice-row/);
}
console.log('PASS aligned alphabetic headings and numeric choices');
