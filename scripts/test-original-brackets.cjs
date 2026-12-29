const assert=require('node:assert/strict');
for (const M of [require('../assets/js/markup.js'),require('../assets/js/markup-20261115asterisk.js')]) {
 const mark='[mark label="9" mode="bracket" /]';const markHtml=M.render(mark).html;assert(markHtml.includes('mark-number-bracket')&&!markHtml.includes('[mark '));
 const slots=M.render('[order-slots mode="underline"][] [#9:bracket] [] [] [] [#10:bracket] [][/order-slots]').html;assert.equal((slots.match(/mark-number-bracket/g)||[]).length,2);assert.equal((slots.match(/blank-underline/g)||[]).length,5);
 const under=M.render('[blank mode="bracket" underline="true" label="A" /]').html;assert(under.includes('blank-bracket-underlined')&&under.includes('Ａ'));
 assert(M.render('[insert-slot label="あ" mode="bracket" /]').html.includes('insert-slot-bracket'));
 const ref='[ref type="blank" mode="parenthesis"]A[/ref]';let h=M.render(ref+'\n[answer-box min="15" max="30" /]',{answerLines:'print'}).html;assert(h.includes('blank-reference blank-parenthesis') && h.includes('print-writing-space-after-ref'));
 assert(!M.render(ref+'\n\n[answer-box min="15" max="30" /]',{answerLines:'print'}).html.includes('print-writing-space-after-ref'));
 assert(M.render('[underlined style="wavy"]original text[/underlined]').html.includes('wavy'));
 assert(M.render('[ref type="paragraph" mode="bracket"]1[/ref]').html.includes('para'));
}
console.log('Original marks, insert-slot, underlined bracket and refs pass');
