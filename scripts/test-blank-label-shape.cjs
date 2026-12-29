const assert=require('node:assert/strict');
const M=require('../assets/js/markup.js');
const A=require('../assets/js/markup-20261115asterisk.js');
const src=(mode,label,shape,rest='')=>`[blank mode="${mode}" label="${label}" label-shape="${shape}" ${rest}/]`;
for(const parser of [M,A]) {
  for(const [mode,cls] of [['parenthesis','blank-parenthesis'],['bracket','blank-bracket'],['boxed','blank-badge'],['underline','blank-underline'],['answer','blank-answer'],['commentary','blank-commentary']]) {
    const out=parser.render(src(mode,'6','circle')).html; assert(out.includes(cls) && out.includes('⑥') && !out.includes('mark-number'),out);
  }
  for(const [input,expected] of [['０','⓪'],['５０','㊿'],['Ａ','Ⓐ'],['a','ⓐ'],['ア','㋐']]) assert(parser.render(src('parenthesis',input,'circle')).html.includes(expected));
  for(const [input,expected] of [['B','(Ｂ)'],['2','(２)'],['12','(12)']]) assert(parser.render(src('boxed',input,'parenthesis')).html.includes(expected));
  for(const x of [src('parenthesis','51','circle'),src('parenthesis','AB','circle'),src('bracket','1','parenthesis'),src('parenthesis','1','boxed'),src('underline','1','circle','label-position="before-subscript" ')]) assert(parser.normalizeTags(x).includes('[blank '),x);
  for(const x of ['[mark label="12" mode="parenthesis" /]','[blank mode="underline" label="1" label-position="before-subscript" label-shape="boxed" /]']) assert(!parser.render(x).html.includes('[blank '));
  const box='[boxed columns="5"]\n[choice label="1" /] alpha\n[choice label="2" /] beta\n[choice label="3" /] gamma\n[choice label="4" /] delta\n[choice label="5" /] epsilon\n[/boxed]';
  const out=parser.render(box).html;assert(out.includes('exam-boxed-choices') && out.includes('data-choice-columns="5"'),out);assert.equal((out.match(/class="answer-choice"/g)||[]).length,5);
  assert(!parser.render(box.replace('columns="5"','columns="9"')).html.includes('data-choice-columns="9"'));
}
console.log('Blank shape and boxed choice group fixtures passed');
