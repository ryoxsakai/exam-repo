const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'..');
const ctx={Difficulty:{BAND_LABEL:{}},document:{addEventListener(){}},saved:{},localStorage:{getItem:k=>ctx.saved[k]??null,setItem:(k,v)=>ctx.saved[k]=v},UI:{el:()=>null,escapeHtml:s=>String(s)}};ctx.window=ctx;vm.createContext(ctx);
const markupFile=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/src="(assets\/js\/markup[^"?]*\.js)/)[1];
for(const file of ['assets/js/store.js',markupFile])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'assets/js/viewer.js'),'utf8').replace('document.addEventListener("DOMContentLoaded", init);','window.testPrint={renumberPrintSections,buildPrintHtml,state};'),ctx);
const renumber=secs=>JSON.parse(JSON.stringify(ctx.testPrint.renumberPrintSections(secs)));
assert.equal(ctx.Store.getPrintRenumber(),false);ctx.Store.setPrintRenumber(true);assert.equal(ctx.Store.getPrintRenumber(),true);
// A passage can start a paragraph with the second of three underlined spans.
// Its marker is independent of a numbered question or blank on either side.
for (const [start,end] of [['__','__'],['==','=='],['~~','~~']]) {
  const passage = 'Intro (1)__First__.\n(2)' + start + 'Second' + end + '.  End (3)__Third__.';
  const example = [{type:'本文',text:passage}, {type:'設問',text:'(1)\n(2)\n(3)'},
    {type:'解答',text:'全訳下線部(1)〜(3)参照。'}, {type:'解説',text:'(1) First\n(2) Second\n(3) Third'}];
  assert.deepEqual(renumber(example),example);
}
const sourceMarkers=[
  {type:'本文',text:'Before [underlined label="(1)"]first[/underlined].\n[underlined label="(2)"]second[/underlined].  Then [underlined label="(3)"]third[/underlined].'},
  {type:'設問',text:'[question](1)[/question]\n[question](2)[/question]\n[question](3)[/question]'},
  {type:'解答',text:'全訳下線部(1)〜(3)参照。'}
];
const snapshot=JSON.stringify(sourceMarkers);
const kept=renumber(sourceMarkers);
assert.equal(kept[0].text,'Before (1)__first__.\n(2)__second__.  Then (3)__third__.');
assert.equal(kept[2].text,sourceMarkers[2].text);
assert.equal(JSON.stringify(sourceMarkers),snapshot);
const distinct=renumber([
  {type:'本文',text:'(8)__Part__\n（9）~~Other~~\n[[8]] [[9]]'},
  {type:'設問',text:'{{問8}} 下線部(8)〜(9)の内容。[[8]]\n{{問9}} Question [[9]]'},
  {type:'解説',text:'問8では下線部(8)〜(9)参照。[[9]]'}
]);
assert.equal(distinct[0].text,'(8)__Part__\n（9）~~Other~~\n[[1]] [[2]]');
assert.equal(distinct[1].text,'{{問1}} 下線部(8)〜(9)の内容。[[1]]\n{{問2}} Question [[2]]');
assert.equal(distinct[2].text,'問1では下線部(8)〜(9)参照。[[2]]');
const ordinary=renumber([{type:'問題',text:'(8) Before __word__\n(9) Next'}, {type:'解答',text:'(8) A\n(9) B'}]);
assert.equal(ordinary[0].text,'(1) Before __word__\n(2) Next');
assert.equal(ordinary[1].text,'(1) A\n(2) B');
// A bracketed question heading keeps its original label even if a blank
// with the same number is renumbered independently.
const parenHeading=renumber([
  {type:'本文',text:'[underlined label="(1)"]A[/underlined] [[3]] [[5]]\n(4)__D__'},
  {type:'設問',text:'{{(1)}} A\n[question](3)[/question] [[3]]\n{{(4)}} D\n{{（5）}} [[5]]'},
  {type:'解答',text:'(1) A\n(3) C\n(4) D\n（5） E'},
  {type:'解説',text:'(3) See [[3]].\n（5） See [[5]].'}
]);
assert.equal(parenHeading[0].text,'(1)__A__ [[1]] [[2]]\n(4)__D__');
assert.equal(parenHeading[1].text,'{{(1)}} A\n{{(3)}} [[1]]\n{{(4)}} D\n{{（5）}} [[2]]');
assert.equal(parenHeading[2].text,'(1) A\n(3) C\n(4) D\n（5） E');
assert.equal(parenHeading[3].text,'(3) See [[1]].\n（5） See [[2]].');
const secs=[{type:'本文',text:'[1] In 1966 [[66]] and [[--67--]].  ##word::問7##\n![問7](https://example.com/66.png)\n!!!!Source 問7 1966!!!!'}, {type:'設問',text:'{{問7}} [[66]]\n((1)) First choice\n((2)) Second choice\n{{問8}} [[67]]'}, {type:'解答',text:'問7：[[66]] = 2\n問8：[[67]] = 1'}, {type:'解説',text:'問7の説明。大問7はそのまま。問8も参照。'}];
const original=JSON.stringify(secs),r=renumber(secs);
assert.equal(JSON.stringify(secs),original);
assert.equal(r[0].text,'[1] In 1966 [[1]] and [[--2--]].  ##word::問7##\n![問7](https://example.com/66.png)\n!!!!Source 問7 1966!!!!');
assert.equal(r[1].text,'{{問1}} [[1]]\n((1)) First choice\n((2)) Second choice\n{{問2}} [[2]]');
assert.equal(r[2].text,'問1：[[1]] = 2\n問2：[[2]] = 1');
assert.equal(r[3].text,'問1の説明。大問7はそのまま。問2も参照。');
// Teikyo 2026 I: only blank 3 (and 6 on day two) appears in the passage.
// Question-side answer slots define the sequence, not that partial passage.
for(const body of ['Only [[3]].','Only [[3]] and [[--6--]].']) {
  const teikyo=[{type:'リード文',text:'See [[8]] and [[1]]〜[[8]].'},
    {type:'本文',text:body},
    {type:'設問',text:Array.from({length:8},(_,i)=>'{{問'+(i+1)+'}} Question [[ '+(i+1)+' ]]'+(i===2?' repeated [[3]]':'')).join('\n')+'\n{{問9}} [[A]] [[ 　]]'},
    {type:'解答',text:Array.from({length:8},(_,i)=>'{{'+(i+1)+'}}(('+((i%4)+1)+'))').join(' ')},
    {type:'解説',text:'[[3]] and [[6]], {{3}} and {{6}}.'}];
  const before=JSON.stringify(teikyo);
  assert.deepEqual(renumber(teikyo),teikyo);
  assert.equal(JSON.stringify(teikyo),before);
}
const questionBlanks=renumber([{type:'リード文',text:'[[70]] and [[66]]〜[[70]], [[99]] stays unknown.'},
  {type:'本文',text:'Only [[--68--]], [[A]] and [[ 　]].'},
  {type:'設問',text:'{{問7}} First [[66]].\n{{問8}} Second [[68]], repeated [[68]].\n{{問9}} Third [[70]].'},
  {type:'解答',text:'{{問7}} {{66}}((2))\n{{問8}} {{68}}((3))\n{{問9}} {{70}}((4))'},
  {type:'解説',text:'[[68]], {{68}} and (66)〜(70).'}]);
assert.equal(questionBlanks[0].text,'[[3]] and [[1]]〜[[3]], [[99]] stays unknown.');
assert.equal(questionBlanks[1].text,'Only [[--2--]], [[A]] and [[ 　]].');
assert.equal(questionBlanks[2].text,'{{問1}} First [[1]].\n{{問2}} Second [[2]], repeated [[2]].\n{{問3}} Third [[3]].');
assert.equal(questionBlanks[3].text,'{{問1}} {{1}}((2))\n{{問2}} {{2}}((3))\n{{問3}} {{3}}((4))');
assert.equal(questionBlanks[4].text,'[[2]], {{2}} and (1)〜(3).');
const partialBlankExam={questions:[{question_number:1,problem_text:'{{本文}}\nOnly [[68]].\n{{設問}}\n{{問7}} [[66]]\n{{問8}} [[68]]\n{{問9}} [[70]]',answer_text:'{{66}} A\n{{68}} B\n{{70}} C'}]};
const partialBefore=JSON.stringify(partialBlankExam),partialHtml=ctx.testPrint.buildPrintHtml(partialBlankExam,{renumber:true});
assert(partialHtml.includes('Only <span class="blank-with-tail"><span class="blank-badge">２</span>.</span>'));
for(const type of ['本文','設問','問題','リード文'])ctx.Store.setPrintSection(type,false);
const partialAnswers=ctx.testPrint.buildPrintHtml(partialBlankExam,{renumber:true});
assert(!partialAnswers.includes('print-part-q'));
assert(partialAnswers.includes('question-badge">２</span><span class="qtext">B'));
for(const type of ['本文','設問','問題','リード文'])ctx.Store.setPrintSection(type,true);
assert.equal(ctx.testPrint.buildPrintHtml(partialBlankExam,{renumber:true}),partialHtml);
assert(ctx.testPrint.buildPrintHtml(partialBlankExam,{renumber:false}).includes('blank-badge">68</span>'));
assert.equal(JSON.stringify(partialBlankExam),partialBefore);
// Use the stored question order even when the source numbers are nonascending.
const storedBlankOrder=renumber([{type:'本文',text:'[[66]]'},
  {type:'設問',text:'{{問7}} [[70]]\n{{問8}} [[66]]'},
  {type:'設問',text:'{{問9}} [[68]]\n{{問10}} [[80]]'}]);
assert.equal(storedBlankOrder[0].text,'[[2]]');
assert.equal(storedBlankOrder[2].text,'{{問3}} [[3]]\n{{問4}} [[4]]');
assert.equal(renumber([{type:'問題',text:'[[0068]]'},
  {type:'設問',text:'[[0066]] [[68]] [[70]]'}])[0].text,'[[2]]');
// Aichi 2025 VI has passage blanks 25..28 followed by separate answer slots
// 29..32. Its question-side range is a reference, not a complete definition.
const separateBlankGroups=renumber([{type:'本文',text:'[[25]] [[26]] [[27]] [[28]]'},
  {type:'設問',text:'{{問25}}〜{{問28}}: [[25]]〜[[28]].\n{{問29}} [[29]]\n{{問30}} [[30]]\n{{問31}} [[31]]\n{{問32}} [[32]]'}]);
assert.equal(separateBlankGroups[0].text,'[[1]] [[2]] [[3]] [[4]]');
assert(separateBlankGroups[1].text.includes('[[1]]〜[[4]]'));
assert(separateBlankGroups[1].text.includes('{{問1}} [[5]]'));
assert.equal(renumber([{type:'本文',text:'[[66]] [[68]] [[70]]'},
  {type:'設問',text:'{{問7}} Reference [[70]].'}])[0].text,'[[1]] [[2]] [[3]]');
const separateBlankIds=renumber([{type:'本文',text:'[[7]]'},
  {type:'設問',text:'{{問7}} [[8]]\n{{問8}} [[7]]'},
  {type:'解答',text:'{{問7}} {{8}}\n{{問8}} {{7}}'}]);
assert.equal(separateBlankIds[0].text,'[[2]]');
assert.equal(separateBlankIds[1].text,'{{問1}} [[1]]\n{{問2}} [[2]]');
assert.equal(separateBlankIds[2].text,'{{問1}} {{1}}\n{{問2}} {{2}}');
// A question-side range alone is a reference, not a new blank definition.
assert.equal(renumber([{type:'本文',text:'[[71]] [[49]] [[50]]'},
  {type:'設問',text:'Fill [[49]]〜[[71]].'}])[0].text,'[[1]] [[2]] [[3]]');
// A passage's (4) must not allocate 問4 before the actual question headings.
// This reproduces the reported 2, 3, 4, 1 without changing any source order.
const outOfOrder=[{type:'問題',text:'(4)__Passage reference.__\n{{問1}} First\n{{問2}} Second\n{{問3}} Third\n{{問4}} Fourth'},
  {type:'解答',text:'{{問1}} A\n{{問2}} B\n{{問3}} C\n{{問4}} D'},
  {type:'解説',text:'問4の説明。\n(4) Passage explanation.'}];
assert.deepEqual([...renumber(outOfOrder)[0].text.matchAll(/\{\{問(\d+)\}\}/g)].map(m=>+m[1]),[1,2,3,4]);
assert.equal(renumber(outOfOrder)[0].text,outOfOrder[0].text);
assert.equal(renumber(outOfOrder)[1].text,outOfOrder[1].text);
// Real-data shape: IUHW 2026 IV/V has (1), (4), (6) below 問1.
const nested=renumber([{type:'本文',text:'__(1) first__ and __(4) fourth__.'},
  {type:'設問',text:'{{問7}} First\n(1)\n((1)) one\n(4)\n((4)) four\n(6)\n{{問8}} Second\n(2)\n(3)\n(5)\n{{問9}} Third\n{{問10}} Fourth'},
  {type:'解答',text:'{{問7}}(1)((2)) (4)((3)) (6)((4))\n{{問8}}(2)((1))\n{{問9}} A\n{{問10}} B'},
  {type:'解説',text:'問10の説明。\n(4) Fourth reference.'}]);
assert.deepEqual([...nested[1].text.matchAll(/\{\{問(\d+)\}\}/g)].map(m=>+m[1]),[1,2,3,4]);
assert(nested[1].text.includes('(4)\n((4)) four\n(6)'));
assert.equal(nested[2].text,'{{問1}}(1)((2)) (4)((3)) (6)((4))\n{{問2}}(2)((1))\n{{問3}} A\n{{問4}} B');
assert.equal(nested[3].text,'問4の説明。\n(4) Fourth reference.');
// Plain numeric badges are a separate sequence from the named question groups.
const namedAndNumeric=renumber([{type:'設問',text:'{{問7}} Group one\n{{66}} Child one\n{{68}} Child two\n{{問8}} Group two\n{{70}} Child three'},
  {type:'解答',text:'{{問7}} {{66}}((4)) {{68}}((2))\n{{問8}} {{70}}((1))'}]);
assert.equal(namedAndNumeric[0].text,'{{問1}} Group one\n{{1}} Child one\n{{2}} Child two\n{{問2}} Group two\n{{3}} Child three');
assert.equal(namedAndNumeric[1].text,'{{問1}} {{1}}((4)) {{2}}((2))\n{{問2}} {{3}}((1))');
// A lower-level parenthesis also stays unchanged when a blank uses its number.
const lowerBlankCollision=renumber([{type:'本文',text:'[[4]] then [[1]].'},
  {type:'設問',text:'{{問7}} Group\n(4) Lower four\n(1) Lower one'},
  {type:'解答',text:'{{問7}}(4) A\n(4) B\n[[4]] C'}]);
assert.equal(lowerBlankCollision[0].text,'[[1]] then [[2]].');
assert.equal(lowerBlankCollision[1].text,'{{問1}} Group\n(4) Lower four\n(1) Lower one');
assert.equal(lowerBlankCollision[2].text,'{{問1}}(4) A\n(4) B\n[[1]] C');
const bodyRefs=renumber([{type:'本文',text:'{{問10}}は後で答える。\n問10への参照。'},
  {type:'設問',text:'{{問7}} First\n{{問8}} Second\n{{問9}} Third\n{{問10}} Fourth\n{{問7}} repeated'},
  {type:'解説',text:'問10の説明。大問10・質問10件・疑問10・問100・問10abcは維持。'}]);
assert.equal(bodyRefs[0].text,'{{問4}}は後で答える。\n問4への参照。');
assert.equal(bodyRefs[1].text,'{{問1}} First\n{{問2}} Second\n{{問3}} Third\n{{問4}} Fourth\n{{問1}} repeated');
assert.equal(bodyRefs[2].text,'問4の説明。大問10・質問10件・疑問10・問100・問10abcは維持。');
assert.equal(renumber([{type:'問題',text:'{{66}} A\n{{68}} B\n{{66}} reference'},{type:'解答',text:'66: B\n68: A'}])[1].text,'1: B\n2: A');
assert.equal(renumber([{type:'設問',text:'(66) A\n(67) B'},{type:'解説',text:'(66) Explanation\n(67) Explanation'}])[1].text,'(1) Explanation\n(2) Explanation');
assert.equal(renumber([{type:'問題',text:'問7 A\n問8 B'}])[0].text,'問1 A\n問2 B');
assert.equal(renumber([{type:'本文',text:'[1] paragraph\n((3)) choice\n1980 year'}])[0].text,'[1] paragraph\n((3)) choice\n1980 year');
// Answer labels often use {{N}} while the question defines only [[N]] blanks.
const blankSections = [
  {type:'問題',text:'Choose [[66]], [[--68--]], and [[70]].'},
  {type:'解答',text:'{{66}}((4))　{{68}}((66))　{{70}} 66.5'},
  {type:'解説',text:'{{66}}〜{{68}} Numbers 66, 68 and 70 stay.\n{{70}} [[66]] is the blank.\n66\n66.5\n[66] paragraph\n((66)) choice'}
];
let blankResult = renumber(blankSections);
assert.equal(blankResult[0].text,'Choose [[1]], [[--2--]], and [[3]].');
assert.equal(blankResult[1].text,'{{1}}((4))　{{2}}((66))　{{3}} 66.5');
assert.equal(blankResult[2].text,'{{1}}〜{{2}} Numbers 66, 68 and 70 stay.\n{{3}} [[1]] is the blank.\n66\n66.5\n[66] paragraph\n((66)) choice');
// Resolve each number, not just whether a question-number map exists at all.
const mixed = renumber([
  {type:'本文',text:'[[66]] then [[68]].'},
  {type:'設問',text:'{{問7}} Choose [[66]].\n{{問8}} Choose [[68]].'},
  {type:'解答',text:'{{問7}} {{66}}((4))　{{問8}} {{68}}((66))\n66: 68\n(68) 66\n問66：68\n[[7]] = 66\n{{99}} Unknown'},
  {type:'講評',text:'{{66}} and {{68}}. ##word::問66##\nhttps://example.com/問66\n!!!!問66!!!!'}
]);
assert.equal(mixed[2].text,'{{問1}} {{1}}((4))　{{問2}} {{2}}((66))\n1: 68\n(2) 66\n問1：68\n[[1]] = 66\n{{99}} Unknown');
assert.equal(mixed[3].text,'{{1}} and {{2}}. ##word::問66##\nhttps://example.com/問66\n!!!!問66!!!!');
// An explicit question label wins over a different blank with the same number.
assert.equal(renumber([{type:'問題',text:'[[68]] [[66]]\n{{66}} A\n{{68}} B'},
  {type:'解答',text:'{{66}} 68; [[66]] 68'}])[1].text,'{{1}} 68; [[2]] 68');
// A transformed badge must not be interpreted as an original number again.
assert.equal(renumber([{type:'設問',text:'{{問7}} A\n{{問1}} B'},
  {type:'解答',text:'{{問7}} 7　{{問1}} 1'}])[1].text,'{{問1}} 7　{{問2}} 1');
assert.equal(renumber([{type:'解答',text:'{{66}}((7))\n問7：66\n66: B'}])[0].text,'{{66}}((7))\n問7：66\n66: B');
// Reference-only text must not allocate numbers, even when it comes first.
const rangeSections = [
  {type:'リード文',text:'Fill [[49]]〜[[71]]. Review [[71]] and {{71}} first. {{99}} stays unknown.'},
  {type:'リード文',text:'Again [[49]]～[[71]].'},
  {type:'問題',text:Array.from({length:23},(_,i)=>'[[ '+(i+49)+' ]]').join(' ')},
  {type:'解答',text:Array.from({length:23},(_,i)=>'{{'+(i+49)+'}}(('+((i%8)+1)+'))').join('　')},
  {type:'解説',text:'{{49}}〜{{56}}; {{57}}〜{{64}}; {{65}}〜{{71}}. Values 49 and 71 stay.'},
  {type:'リード文',text:'Last reference [[71]].'}
];
const rangeBefore=JSON.stringify(rangeSections),ranges=renumber(rangeSections);
assert.equal(ranges[0].text,'Fill [[1]]〜[[23]]. Review [[23]] and {{23}} first. {{99}} stays unknown.');
assert.equal(ranges[1].text,'Again [[1]]～[[23]].');
assert.deepEqual([...ranges[2].text.matchAll(/\[\[ (\d+) \]\]/g)].map(m=>+m[1]),Array.from({length:23},(_,i)=>i+1));
assert.deepEqual([...ranges[3].text.matchAll(/\{\{(\d+)\}\}/g)].map(m=>+m[1]),Array.from({length:23},(_,i)=>i+1));
assert.deepEqual(ranges[3].text.match(/\(\(\d+\)\)/g),rangeSections[3].text.match(/\(\(\d+\)\)/g));
assert.equal(ranges[4].text,'{{1}}〜{{8}}; {{9}}〜{{16}}; {{17}}〜{{23}}. Values 49 and 71 stay.');
assert.equal(ranges[5].text,'Last reference [[23]].');
assert.equal(JSON.stringify(rangeSections),rangeBefore);

// Legacy merged instructions and other range expressions have the same mapping.
for(const join of ['〜','～','~','-','–','—','から',' to ']) {
  const legacy=renumber([{type:'問題',text:'@@**Fill [[49]]'+join+'[[71]].**\n\n[[49]] [[50]] [[71]]'},
    {type:'解答',text:'{{49}} A　{{50}} B　{{71}} C'}]);
  assert.equal(legacy[0].text,'@@**Fill [[1]]'+join+'[[3]].**\n\n[[1]] [[2]] [[3]]');
  assert.equal(legacy[1].text,'{{1}} A　{{2}} B　{{3}} C');
}
assert.equal(renumber([{type:'問題',text:'[[49]]〜[[50]]〜[[71]] are references.\n[[71]] [[49]] [[50]]'}])[0].text,
  '[[2]]〜[[3]]〜[[1]] are references.\n[[1]] [[2]] [[3]]','Definitions retain appearance order, not numeric order');

const questionRefs=renumber([
  {type:'リード文',text:'See 問9, {{問9}} and [[9]]. 問7〜9; {{問7}}〜{{問9}}; {{問7-9}}.'},
  {type:'本文',text:'See {{問9}} before the questions.\n問9の説明を参照。\n{{問9}}を参照。\n(9)の説明も参照。\n[[66]]'},
  {type:'設問',text:'問7〜9を解きなさい。\n{{問7}}〜{{問9}}を解きなさい。\n{{問7}} First\n{{問8}} Second\n{{問9}} Third\n{{問7}} repeated'},
  {type:'解説',text:'問7〜9, 問7から問9, {{問7-9}}, {{問7}}〜{{問9}}. 大問7 remains.'}
]);
assert.equal(questionRefs[0].text,'See 問3, {{問3}} and [[3]]. 問1〜3; {{問1}}〜{{問3}}; {{問1-3}}.');
assert.equal(questionRefs[1].text,'See {{問3}} before the questions.\n問3の説明を参照。\n{{問3}}を参照。\n(3)の説明も参照。\n[[1]]');
assert.equal(questionRefs[2].text,'問1〜3を解きなさい。\n{{問1}}〜{{問3}}を解きなさい。\n{{問1}} First\n{{問2}} Second\n{{問3}} Third\n{{問1}} repeated');
assert.equal(questionRefs[3].text,'問1〜3, 問1から問3, {{問1-3}}, {{問1}}〜{{問3}}. 大問7 remains.');
assert.equal(renumber([{type:'リード文',text:'(66)を見よ。\n(68)を見よ。\n66: 内容'},
  {type:'設問',text:'{{問7}} Choose [[66]].\n{{問8}} Choose [[68]].'}])[0].text,'(1)を見よ。\n(2)を見よ。\n1: 内容');

const compound=renumber([
  {type:'問題',text:'{{56-61}} Group\n[[56]] [[57]] [[61]]\n{{62-68}} Group\n[[62]] [[68]]\n{{69-75}} Group\n[[69]] [[75]]'},
  {type:'解説',text:'{{56-61}} then {{62〜68}} then {{69-75}}. [[56-75]]; [[--56-75--]]; {{56-99}}.'}
]);
assert.equal(compound[0].text,'{{1-3}} Group\n[[1]] [[2]] [[3]]\n{{4-5}} Group\n[[4]] [[5]]\n{{6-7}} Group\n[[6]] [[7]]');
assert.equal(compound[1].text,'{{1-3}} then {{4〜5}} then {{6-7}}. [[1-7]]; [[--1-7--]]; {{1-99}}.');
// No-indent/bold is generic formatting, not proof that the line is a lead.
assert.equal(renumber([{type:'問題',text:'@@**{{問7}} Choose [[66]].**\n@@**問1 Choose [[68]].**'},
  {type:'解説',text:'{{問7-1}}; 問7〜1; [[66]] [[68]]'}])[1].text,'{{問1-2}}; 問1〜2; [[1]] [[2]]');
assert.equal(renumber([{type:'リード文',text:'[[49]]〜[[71]]; 問7〜9; {{56-61}}'}])[0].text,
  '[[49]]〜[[71]]; 問7〜9; {{56-61}}','References never invent definitions');
for(const word of ['がん','におい','へき地','はしか','やけど','からだ']) {
  for(const style of [n=>'{{問'+n+'}}',n=>'問'+n,n=>'('+n+')',n=>n+'.']) {
    const result=renumber([{type:'設問',text:style(7)+' '+word+'について答えよ。\n'+style(8)+' 次の英文について答えよ。'},
      {type:'解答',text:'問7：A\n問8：B'}]);
    assert.equal(result[0].text,style(1)+' '+word+'について答えよ。\n'+style(2)+' 次の英文について答えよ。');
    assert.equal(result[1].text,'問1：A\n問2：B');
  }
}

// Screenshot regression: Kitasato 2022 VI has plain parenthesized lead references.
const kitasatoLead='次の(A)と(B)の日本語の文の意味を表すように、それぞれ①〜⑩の語（句）を各空欄に一つずつ入れて英文を完成させ、(35)〜(42)の空欄に入るものを選びなさい。ただし、選択肢は一度しか使えません。';
const kitasatoBody='[A] Education [[-- --]] previously [[--35--]] [[-- --]] a childhood and adolescent affair.\nHowever, learning [[--36--]] [[-- --]] affair, a case of [[--37--]] [[-- --]] [[--38--]] [[-- --]].\n((1)) considered\n((10)) been\n[B] Hence, [[--39--]] [[-- --]] now entails [[--40--]] not simply [[-- --]] specific knowledge, [[--41--]] by constantly [[--42--]] necessary knowledge.';
const kitasatoQuestion={question_number:6,problem_text:'{{リード文}}\n'+kitasatoLead+'\n{{問題}}\n'+kitasatoBody,answer_text:Array.from({length:8},(_,i)=>'{{'+(35+i)+'}} '+(i+2)).join('\n')};
const kitasatoExam={questions:[kitasatoQuestion]},kitasatoBefore=JSON.stringify(kitasatoExam);
const kitasatoHtml=ctx.testPrint.buildPrintHtml(kitasatoExam,{renumber:true});
const renderedText = html => html.replace(/<[^>]*>/g, '');
assert(renderedText(kitasatoHtml).includes('(1)〜(8)の空欄'));
assert(!renderedText(kitasatoHtml).includes('(35)〜(42)'));
assert(kitasatoHtml.includes('①〜⑩'));
assert(kitasatoHtml.includes('blank-badge blank-badge-wide">８</span>'));
assert(renderedText(ctx.testPrint.buildPrintHtml(kitasatoExam,{renumber:false})).includes('(35)〜(42)'));
assert.equal(ctx.testPrint.buildPrintHtml(kitasatoExam,{renumber:true}),kitasatoHtml);
assert.equal(JSON.stringify(kitasatoExam),kitasatoBefore);
for(const join of ['〜','～','~','-','–','—','から',' to ']) {
  for(const [open,close] of [['(',')'],['（','）']]) {
    const ref=open+'35'+close+join+open+'42'+close;
    const expected=open+'1'+close+join+open+'8'+close;
    for(const explicit of [true,false]) {
      const input=[...(explicit?[{type:'リード文',text:'Choose '+ref+'の空欄。'}]:[]),
        {type:'問題',text:(explicit?'':'@@**Choose '+ref+'の空欄。**\n')+kitasatoBody}];
      assert(renumber(input)[0].text.includes(expected));
    }
    const atStart=renumber([{type:'問題',text:ref+'を解け。\n[[42]] [[35]]'},
      {type:'解説',text:ref+'を確認。'}]);
    assert.equal(atStart[1].text,open+'2'+close+join+open+'1'+close+'を確認。','A range never allocates a question number');
  }
}
const parenProtection=renumber([
  {type:'リード文',text:'(35)〜(42); (42)〜(35); (35)〜(99); ((35))〜((42)); （（35））〜（（42））; ages 35–42; 35〜42; [35]〜[42]; (1935)〜(1942); ##word::(35)〜(42)##; !(35)\n![image (35)〜(42)](https://example.com/image.png)\n!!!!(35)〜(42)!!!!'},
  {type:'問題',text:'[[35]] [[42]]'},
]);
assert.equal(parenProtection[0].text,'(1)〜(2); (2)〜(1); (35)〜(99); ((35))〜((42)); （（35））〜（（42））; ages 35–42; 35〜42; [35]〜[42]; (1935)〜(1942); ##word::(35)〜(42)##; !(35)\n![image (35)〜(42)](https://example.com/image.png)\n!!!!(35)〜(42)!!!!');
assert.equal(renumber([{type:'リード文',text:'(7)〜(1)'},{type:'設問',text:'{{問7}} A\n{{問1}} B'}])[0].text,'(1)〜(2)','No second mapping of the newly assigned 1');
assert.equal(renumber([{type:'問題',text:'(35)〜(42)を解け。'}])[0].text,'(35)〜(42)を解け。','Ranges without definitions stay unchanged');

// Exercise the raw-section → numbering → lead-merge path used by printing.
const rangedQuestion={exam_id:50,question_number:7,problem_text:rangeSections.map(s=>'{{'+s.type+'}}\n'+s.text).join('\n'),answer_text:'Duplicate legacy answer must not appear'};
const rangedExam={questions:[rangedQuestion]},rangedBefore=JSON.stringify(rangedExam);
const rangedHtml=ctx.testPrint.buildPrintHtml(rangedExam,{renumber:true});
assert(/Fill <span class="blank-badge">１<\/span>\s*〜\s*<span class="blank-with-tail"><span class="blank-badge">23<\/span>/.test(rangedHtml));
assert(rangedHtml.includes('question-badge">23</span>'));
assert(!rangedHtml.includes('Duplicate legacy answer'));
assert(ctx.testPrint.buildPrintHtml(rangedExam,{renumber:false}).includes('question-badge">71</span>'));
assert.equal(ctx.testPrint.buildPrintHtml(rangedExam,{renumber:true}),rangedHtml);
ctx.Store.setPrintSection('問題',false);ctx.Store.setPrintSection('リード文',false);
const rangedAnswers=ctx.testPrint.buildPrintHtml(rangedExam,{renumber:true});
assert(!rangedAnswers.includes('print-part-q'));
assert(rangedAnswers.includes('question-badge">23</span>'));
ctx.Store.setPrintSection('問題',true);ctx.Store.setPrintSection('リード文',true);
assert.equal(JSON.stringify(rangedExam),rangedBefore);
const rangedSecond={exam_id:60,question_number:7,problem_text:'{{リード文}}\nFill [[56]]〜[[58]].\n{{問題}}\n[[56]] [[57]] [[58]]',answer_text:'{{56}} A {{57}} B {{58}} C'};
const rangedFolder={kind:'favFolder',questions:[rangedQuestion,rangedSecond],items:[
  {kind:'section',name:'Range group one'},{kind:'question',q:rangedQuestion},
  {kind:'section',name:'Range group two'},{kind:'question',q:rangedSecond}
]};
const rangedFolderBefore=JSON.stringify(rangedFolder),rangedFolderHtml=ctx.testPrint.buildPrintHtml(rangedFolder,{renumber:true});
assert.equal((rangedFolderHtml.match(/print-section-head">Range group one/g)||[]).length,2);
assert.equal((rangedFolderHtml.match(/print-section-head">Range group two/g)||[]).length,2);
assert(/Fill <span class="blank-badge">１<\/span>\s*〜\s*<span class="blank-with-tail"><span class="blank-badge">３<\/span>/.test(rangedFolderHtml));
assert(rangedFolderHtml.includes('question-badge">１</span><span class="qtext">A <span class="question-badge">２</span> B <span class="question-badge">３</span> C'));
assert.equal(JSON.stringify(rangedFolder),rangedFolderBefore);
const trailingLegacy={questions:[{question_number:1,problem_text:'{{本文}}\nBody [[66]].\n{{リード文}}\nTrailing [[66]] instructions.',answer_text:'{{66}} A',commentary_text:'{{66}} Explanation.'}]};
for(const on of [false,true]) {
  const output=ctx.testPrint.buildPrintHtml(trailingLegacy,{renumber:on});
  const [questionSide,answerSide]=output.split('<div class="print-part print-part-a">');
  assert(questionSide.includes('Trailing'),'A trailing stored lead stays on the question side');
  assert(!answerSide.includes('Trailing'),'Legacy answer columns must not absorb a stored trailing lead');
  assert(answerSide.includes('question-badge">'+(on?'１':66)+'</span>'));
}

const ex={kind:'favFolder',questions:[{exam_id:10,question_number:1,problem_text:'{{設問}}\n{{問7}} A\n{{解答}}\n問7：B'},{exam_id:20,question_number:1,problem_text:'{{設問}}\n{{問66}} C\n{{解答}}\n問66：D'}]};
const before=JSON.stringify(ex);let html=ctx.testPrint.buildPrintHtml(ex,{renumber:true});assert.equal((html.match(/question-badge">問１</g)||[]).length,2);assert(html.includes('問1：B'));assert(html.includes('問1：D'));assert.equal(JSON.stringify(ex),before);
html=ctx.testPrint.buildPrintHtml(ex,{renumber:false});assert(html.includes('問7'));assert(html.includes('問66'));
ctx.Store.setPrintSection('設問',false);html=ctx.testPrint.buildPrintHtml(ex,{renumber:true});assert(html.includes('問1：B'));assert(!html.includes('question-badge'));
ctx.Store.setPrintSection('設問',true);
const blankQuestion = {exam_id:30,question_number:1,problem_text:blankSections[0].text,answer_text:blankSections[1].text,commentary_text:blankSections[2].text};
const mixedQuestion = {exam_id:40,question_number:1,problem_text:'{{設問}}\n{{問7}} Choose [[76]].\n{{解答}}\n{{問7}} {{76}}((68))',answer_text:'Legacy duplicate must not appear'};
const folder = {kind:'favFolder',questions:[blankQuestion,mixedQuestion],items:[
  {kind:'section',name:'First group'},{kind:'question',q:blankQuestion},
  {kind:'section',name:'Second group'},{kind:'question',q:mixedQuestion}
]};
const folderBefore = JSON.stringify(folder);
html=ctx.testPrint.buildPrintHtml(folder,{renumber:true});
assert.equal((html.match(/print-section-head">First group/g)||[]).length,2);
assert.equal((html.match(/print-section-head">Second group/g)||[]).length,2);
assert(html.includes('question-badge">１</span><span class="qtext"><span class="choice-inline choice-label-unicode"><span class="choice-label-text">④</span>'));
assert(html.includes('question-badge">２</span><span class="choice-inline choice-label-compact"><span class="choice-label-text">66</span>'));
assert(html.includes('question-badge">問１</span><span class="qtext"><span class="question-badge">１</span><span class="choice-inline choice-label-compact"><span class="choice-label-text">68</span>'));
assert(!html.includes('Legacy duplicate must not appear'));
const enabledHtml = html;
html=ctx.testPrint.buildPrintHtml(folder,{renumber:false});
assert(html.includes('question-badge">66</span>'));
assert(html.includes('question-badge">問７</span>'));
assert.equal(ctx.testPrint.buildPrintHtml(folder,{renumber:true}),enabledHtml,'Repeated OFF/ON must not renumber previous output');
ctx.Store.setPrintSection('問題',false);ctx.Store.setPrintSection('設問',false);
html=ctx.testPrint.buildPrintHtml(folder,{renumber:true});
assert(!html.includes('print-part-q'));
assert(html.includes('question-badge">１</span><span class="qtext"><span class="choice-inline choice-label-unicode"><span class="choice-label-text">④</span>'));
ctx.testPrint.state.printQSel['30:1']=false;
html=ctx.testPrint.buildPrintHtml(folder,{renumber:true});
assert(!html.includes('First group'));
assert(html.includes('Second group'));
assert.equal(JSON.stringify(folder),folderBefore,'Printing must not mutate stored or favorite data');
console.log('PASS: definition-first numbering; explicit/legacy/repeated/trailing leads; range references and compound labels; persisted option; per-question and blank-to-answer numbering; all label styles; choices/numeric answers preserved; overlapping maps; no double remapping; legacy/embedded answers; favorite groups; OFF/ON; answer-only printing; excluded questions; no data mutation');
