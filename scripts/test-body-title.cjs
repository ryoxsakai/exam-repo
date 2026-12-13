const assert = require('node:assert/strict');
const M = require('../assets/js/markup.js');
const body = text => M.render(text, {paraNum: true, bodyTitles: true}).html;
for (const title of ['PART 1', 'Part A', 'The Future of Medicine', '生命の起源']) {
  const html = body('First paragraph.\n'+title+'\nNext paragraph.');
  assert.ok(html.includes('<span class="blk body-title"><b>'+title+'</b></span><span class="blk indent">Next paragraph.'));
  assert.doesNotMatch(M.render(title).html, /body-title/);
  assert.doesNotMatch(M.render(title, {paraNum:true, zenyaku:true}).html, /body-title/);
}
for (const line of ['Hello.', 'Really?”', 'Go!', '本文。', 'なぜ？', '続く！', 'One.  Two', 'Still,',
  'A: Hello', 'P1: Text', '- Item', '[1] Text', '[paragraph label="1" /] Text', '[no-indent /] Text',
  '[blank]A[/blank]', 'The [[A]]', '[choice]1[/choice] Text', '[question]問1[/question] Text',
  '[word-bank]one two[/word-bank]', '[boxed]\nText\n[/boxed]', '[source]Journal[/source]', '@@**Lead**']) {
  assert.doesNotMatch(body(line), /body-title/, line);
}
console.log('PASS body titles');

const translation = text => M.render(text, {paraNum:true, bodyTitles:true, zenyaku:true}).html;
for (const title of ['《人はなぜ眠るのか？》', 'PART 1', 'Part A', '生命の起源']) {
  assert.ok(translation(title+'\n次の段落です。').includes(
    '<span class="blk body-title"><b>'+title+'</b></span><span class="blk indent">次の段落です。'));
}
for (const line of ['通常の訳文。', '誰ですか？', '訳の途中、', '「こんにちは」', '先生：こんにちは',
  '（1）訳文', '《見出し》続きの訳文', '[no-indent /] 左寄せ', '[paragraph label="1" /] 訳文', '[[A]]']) {
  assert.doesNotMatch(translation(line), /body-title/, line);
}
assert.equal(M.extractZenyakuTitle('{{全訳}}\n《人はなぜ眠るのか？》\n訳文。'), '人はなぜ眠るのか？');
console.log('PASS translation titles');
