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
