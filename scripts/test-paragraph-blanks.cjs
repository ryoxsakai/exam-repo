// Read-only synthetic regression tests. No live Exam data or credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const ctx = {document:{addEventListener(){}}, Difficulty:{BAND_LABEL:{}}, UI:{el:()=>null,escapeHtml:String}, localStorage:{getItem(){return null},setItem(){}}};
ctx.window=ctx; vm.createContext(ctx);
for (const file of ['store','markup']) vm.runInContext(read('assets/js/'+file+'.js'),ctx);
vm.runInContext(read('assets/js/viewer.js').replace('document.addEventListener("DOMContentLoaded", init);','window.blankTest={renumberPrintSections,buildPrintHtml,renderOptimizedAnswers};'),ctx);
const M=ctx.Markup, api=ctx.blankTest;
// Insertion positions are fixed even next to renumbered automatic blanks.
{
  const slot = '[insert-slot mode="parenthesis" label="4" /]';
  const circled = '[insert-slot circled="true" label="3" mode="parenthesis" /]';
  const legacy = '[insert-slot label=“a”/]';
  const text = 'Insert ' + slot + ' or ' + circled + ' here. ' + legacy;
  const warnings = [];
  assert.equal(M.normalizeTags(text, warnings, true).trim(), 'Insert   or   here.');
  assert.equal(warnings.length, 0);
  const check = html => {
    assert.equal((html.match(/insert-slot-parenthesis/g)||[]).length, 2);
    assert.match(html, /<span class="insert-slot">a<\/span>/);
    assert.match(html.replace(/<[^>]+>/g,''), /Insert\s*\(４\)\s*or\s*\(③\)\s*here\./);
    assert.doesNotMatch(html, /\[insert-slot/);
  };
  check(M.render(text).html);
  const q = {question_number:1, category:'長文', problem_text:'{{本文}}\n[[36]] ' + text + '\n{{設問}}\n[choice label="1" /] ' + slot};
  for (const renumber of [false, true]) {
    const sections = api.renumberPrintSections([{type:'本文',text:'[[36]] ' + text}]);
    check(M.render(sections[0].text).html);
    const html = api.buildPrintHtml({university_name:'テスト',year:2025,questions:[q]}, {renumber,optimizeChoices:true});
    assert.equal((html.match(/insert-slot-parenthesis/g)||[]).length, 3);
    assert.match(html, /③/);
  }
  for (const attrs of ['label="12"', 'mode="other" label="4"', 'label="1" circled="true"',
                       'mode="parenthesis" label="a" circled="true"', 'mode="parenthesis" label="2" circled="no"']) {
    const errors = [];
    M.normalizeTags('[insert-slot '+attrs+' /]', errors);
    assert.ok(errors.length > 0, attrs);
  }
}
// Roman numeral insertion points are not answers or first-person pronouns.
{
  const slots = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'ⅳ'].map(n => '[insert-slot label="' + n + '" /]').join(' ');
  const roman = 'I see ' + slots + ' [insert-slot mode="parenthesis" label="ⅰ" /].';
  const q = { question_number: 1, category: '長文', problem_text: '{{本文}}\n' + roman };
  assert.deepEqual(Array.from(M.render(roman).warnings), []);
  for (const html of [M.render(roman).html, ...[false,true].map(renumber => api.buildPrintHtml(
    {university_name:'テスト',year:2026,questions:[q]}, {renumber,optimizeChoices:true}))]) {
    assert.equal((html.match(/class="insert-slot insert-slot-roman"/g)||[]).length, 5);
    assert.match(html, /I see/);
    assert.match(html, /insert-slot-parenthesis/);
    assert.doesNotMatch(html, /\[insert-slot/);
    assert.equal(html.replace(/<[^>]+>/g,'').replace(/[^Ⅰ-ⅿ]/gu, ''), 'ⅠⅡⅢⅣⅳⅰ');
  }
  for (const invalid of ['label="II"', 'label="ⅠⅠ"', 'label="Ⅳ" mode="parenthesis" circled="true"']) {
    assert.ok(M.render('[insert-slot '+invalid+' /]').warnings.length);
  }
}
// A question label immediately followed by its single scan-sheet number.
{
  const mark = '[mark label="39" /]';
  for (const name of ['問9', '問10', '(1)', 'Ⅱ']) {
    const label = '[question badge="plain"]' + name + '[/question]';
    const entry = label + ' ' + mark + '\n対応する根拠。';
    const q = {question_number:1, category:'長文', problem_text:'{{本文}}\nBasic\n{{解説}}\n' + entry};
    for (const html of [M.render(entry,{commentary:true}).html, ...[false,true].map(compactCommentary =>
      api.buildPrintHtml({university_name:'テスト',year:2025,questions:[q]}, {compactCommentary,renumber:true}))]) {
      assert.match(html, /exam-commentary-pair/);
      assert.match(html, /class="exam-commentary-label">[^]*?class="mark-number">39<\/span><\/div><div class="exam-commentary-body">/);
      assert.equal((html.match(/対応する根拠/g)||[]).length, 1);
    }
    assert.doesNotMatch(M.render(entry).html, /exam-commentary-pair/);
    for (const suffix of [' について', '・' + mark, ' [blank mode="bracket" label="A" /]']) {
      assert.doesNotMatch(M.render(label + ' ' + mark + suffix,{commentary:true}).html, /exam-commentary-pair/);
    }
  }
}
// Numeric references before bracketed word sets are not links.
const sub = '[subscript](27)[/subscript]';
for(const text of [sub+'[ one / two ]', 'Use '+sub+'[ one / two ].',
                   '[no-indent /] '+sub+'[ [blank mode="parenthesis" label="X" /] ]']) {
  for(const side of [{}, {paraNum:true}, {commentary:true}]) {
    const html = M.render(text,side).html;
    assert.match(html, /<sub>\(27\)<\/sub>/);
    assert.doesNotMatch(html, /\[\/?subscript\]/);
  }
  const printed = api.renumberPrintSections([{type:'設問',text}])[0].text;
  assert.match(M.render(printed).html, /<sub>\(27\)<\/sub>/);
}
const compound = M.render('H[subscript]2[/subscript](aq)').html;
assert.match(compound, /H<sub>2<\/sub>/);
assert.equal(compound.replace(/<[^>]+>/g, ''), 'H2(aq)');
for(const literal of ['`'+sub+'`', '[subscript](https://example.test/(a))',
                       '[link](foo(bar))','[subscript](27)', '[subscript](a)\n[/subscript]']) {
  assert.doesNotMatch(M.render(literal).html, /<sub>/);
}
assert.match(M.render('[subscript](a & b)[/subscript]').html, /<sub>\(a &amp; b\)<\/sub>/);

for(const [token,label] of [['[[=A=]]','Ａ'],['[[=12=]]','12'],['[[= =]]',' '],['[[==]]',''],['[[=(e)=]]','(e)'],['[[=A&B=]]','A&amp;B']]) {
 const rendered=M.render(token,{paraNum:true}).html;
 assert.equal(rendered,'<span class="blk blank-line"><span class="blank-badge blank-badge-line">'+label+'</span></span>');
 assert.equal(M.render('  @@'+token+' \r').html,rendered);
 assert.equal(M.render(token,{zenyaku:true}).html,rendered);
 assert.equal(M.strip(token).trim(),'');
 assert.equal(M.render('空所 '+token+' に入る段落').html,'<span class="blk">空所 <span class="blank-badge">'+label+'</span> に入る段落</span>');
}
for(const input of ['[13] [[= =]]','@@[13] [[= =]]','[13] @@[[= =]]']) assert.equal(M.render(input,{paraNum:true}).html,'<span class="blk blank-line"><span class="para-badge">13</span><span class="blank-badge blank-badge-line"> </span></span>');
assert.doesNotMatch(M.render('[13] [[----]]').html,/blank-badge-line/);
assert.doesNotMatch(M.render('[ ] [[=A=]]').html,/blank-badge-line/);
// Explicit inner choice labels use the same glyph/fallback rules as choices.
for(const [label,glyph] of [['e','ⓔ'],['E','Ⓔ'],['1','①'],['１２','⑫'],['ア','㋐']]) {
 for(const open of ['((', '（（', '(（', '（(']) for(const close of ['))','））',')）','）)']) {
  const token=open+label+close;
  for(const blank of ['[['+token+']]', '[[--'+token+'--]]', '[[='+token+'=]]']) {
   const html=M.render(blank).html;
   assert.match(html,/choice-inline choice-label-unicode/);
   assert(html.includes('>'+glyph+'</span>'),blank);
   assert.doesNotMatch(html,/class="answer-choice"/);
  }
 }
}
assert.match(M.render('((1)) Choose [[((e))]] here.').html,/class="answer-choice"/);
assert.match(M.render('（（１）） Choose [[（（e））]] here.').html,/class="answer-choice"/);
for(const label of ['あ','51','０１']) assert.match(M.render('[[（（'+label+'））]]').html,/choice-inline choice-label-compact|choice-inline"/);
for(const literal of ['(e)','(((e)))','prefix ((e))','**e**','__e__','((e)) suffix']) assert.equal(M.render('[['+literal+']]').html,'<span class="blk"><span class="blank-badge">'+literal+'</span></span>');
// Explicit circled labels retain their original number, like other choice labels;
// only bare numeric blank identifiers participate in print renumbering.
assert.equal(api.renumberPrintSections([{type:'本文',text:'[[66]] [[((66))]] [[（（６６））]] [[--((66))--]]'}])[0].text,'[[1]] [[((66))]] [[（（６６））]] [[--((66))--]]');
for(const token of ['[[=A]]','[[A=]]','[[==A==]]','[[=A=B=]]']) {
 assert.doesNotMatch(M.render(token).html,/blank-badge-line|blank-line/);
 assert.match(M.render(token).html,/class="blank-badge"/);
}
for(const [token,label,wide] of [['[[A]]','Ａ',false],['[[]]','',false],['[[(e)]]','(e)',false],['[[--A--]]','Ａ',true],['[[---A---]]','Ａ',true],['[[-- --]]',' ',true]]) {
 assert.equal(M.render(token).html,'<span class="blk"><span class="blank-badge'+(wide?' blank-badge-wide':'')+'">'+label+'</span></span>');
}
for(const literal of ['`[[=A=]]`','https://example.test/[[=A=]]','![[[=A=]]](https://example.test/image.png)','[link](https://example.test/[[=A=]])']) assert.doesNotMatch(M.render(literal).html,/blank-badge-line/);
assert.doesNotMatch(M.render('@@**Choose [[=A=]] now.**').html,/blank-badge-line/);
assert.doesNotMatch(M.render('| Blank | Label |\n| --- | --- |\n| [[=A=]] | A |').html,/blank-badge-line/);
assert.match(M.render('==double underline==').html,/double-underline/);

// Explicit underlines never turn adjacent prose or references into subscript labels.
const plainUnderline = [
  ['[question]問2[/question] 下線部[question level="2" badge="outline"]22[/question]の[underlined]文中の[/underlined]意味',
   /の<u>文中の<\/u>意味/],
  ['(2) [underlined]into Japanese[/underlined]', / <u>into Japanese<\/u>/],
  ['c[underlined]o[/underlined]st', /c<u>o<\/u>st/],
  ['a[underlined style="double"]term[/underlined]', /a<span class="double-underline">term<\/span>/],
  ['① [underlined style="wavy"]word[/underlined]', /wavy-underline">word<\/span>/]
];
for (const [input, expected] of plainUnderline) {
  const html = M.render(input).html;
  assert.match(html, expected);
  assert.doesNotMatch(html, /underline-marker|\uE17D/);
}
for (const labeled of ['(1)__word__', '[underlined label="(1)"]word[/underlined]',
  '[underlined label="ア" label-shape="circle" label-font="gothic"]word[/underlined]']) {
  assert.match(M.render(labeled).html, /underline-start.*underline-marker.*<u>word<\/u>/);
}
const mergedUnderline = M.mergeLeadSections([{type:'リード文',text:'語の[underlined]意味[/underlined]'},
  {type:'設問',text:'次の中から選びなさい。'}])[0].text;
assert.match(mergedUnderline, /の\[underlined\]/);
assert.match(M.render(mergedUnderline).html, /の<u>意味<\/u>/);
const prose='First paragraph.\n\n[[=A=]]\n\nNext paragraph.\n[[= =]]\nLast paragraph.\n\n[13] [[= =]]';
const rendered=M.render(prose,{paraNum:true}).html;
assert.equal((rendered.match(/blank-badge-line/g)||[]).length,3);
assert.match(rendered,/class="blk indent">Next paragraph/);
assert.match(rendered,/class="blk indent">Last paragraph/);
assert.match(M.render('{{問7}} Parent\n{{{(4)}}} Child\n[[=A=]]\n{{問8}} Next').html,/blank-badge-line">Ａ<\/span><\/span><\/div><div class="question-block-header/);
// Shape and print path must not change the width or case of a one-character blank label.
{
 const shapes=['boxed','bracket','parenthesis','underline'];
 const ids=[['A','Ａ'],['a','ａ'],['7','７'],['12','12']];
 for(const mode of shapes) for(const [label,want] of ids) {
   const token='[blank mode="'+mode+'" label="'+label+'" /]';
   const testExam={university_name:'テスト',year:2026,questions:[{question_number:1,problem_text:'{{本文}}\n'+token}]};
   for(const html of [M.render(token).html, api.buildPrintHtml(testExam,{renumber:false})]) {
     assert(html.includes('>'+want+'</span>'), mode+' '+label);
   }
 }
 for(const mode of shapes) {
   const html=M.render('[order-slots mode="'+mode+'"][a] [A] [7][/order-slots]').html;
   for(const glyph of ['ａ','Ａ','７']) assert(html.includes('>'+glyph+'</span>'));
 }
 const marker=M.render('[underlined label="(a)"]word[/underlined]').html;
 assert.match(marker,/underline-marker/);
 assert.match(marker,/marker-label">ａ<\/span>/);
 assert.match(M.render('ordinary (a)').html,/marker-label">a<\/span>/);
}

// Fixed-word slots use the same geometry and keep their ordinal during print renumbering.
{
 const grid='[order-slots mode="bracket" columns="6"][1=It] [2] [3] [4] [5] [6] [7] [8=also] [9] [10] [11] [12][/order-slots]';
 const exam={university_name:'テスト',year:2026,questions:[{question_number:1,problem_text:'{{本文}}\nA preceding numbered blank [[55]].\n\n{{設問}}\n'+grid}]};
 const expected=['１','２','３','４','５','６','７','８','９','10','11','12'];
 for(const html of [M.render(grid).html,...[false,true].map(renumber=>api.buildPrintHtml(exam,{renumber}))]) {
   assert.match(html,/order-slots-grid" style="--order-columns:6"/);
   assert.equal((html.match(/class="order-slot(?: |")/g)||[]).length,12);
   assert.equal((html.match(/class="order-slot-word"/g)||[]).length,2);
   for(const glyph of expected) assert(html.includes('>'+glyph+'</span>'),glyph);
 }
 const inline=M.render('[order-slots]Still, [1][=medical][3].[/order-slots]').html;
 assert.match(inline,/class="order-slot-word">medical/);
 assert.doesNotMatch(inline,/order-slot-number|order-slots-grid/);
 assert.equal(M.strip(grid).trim().replace(/\s+/g,' '),'It also');
 for(const bad of [grid.replace('columns="6"','columns="0"'),grid.replace('[2]','text [2]')]) assert(M.render(bad).warnings.length);
}

// A one-word answer box is compact by default, with no count or grid.
{
 const token='[answer-box type="word" /]';
 const q={question_number:1,category:'長文',problem_text:'{{設問}}\nWrite one word.\n\n'+token};
 const exam={university_name:'テスト',year:2026,questions:[q]};
 const print=api.buildPrintHtml(exam,{renumber:true});
 assert.match(print,/data-print-answer-word="print" data-align="right" style="--answer-word-width:33%"/);
 assert.doesNotMatch(print,/print-answer-box-count|print-answer-box-cell|\[answer-box/);
 assert.equal(M.render(token).html,'');
 assert.equal(M.strip(token).trim(),'');
 assert.match(M.render(token,{answerLines:'placeholder'}).html,/data-print-answer-word="placeholder"/);
 assert.match(M.render('[answer-box type="word" align="center" width="45%" /]',{answerLines:'print'}).html,/data-align="center" style="--answer-word-width:45%"/);
 assert.match(M.render('[answer-box min="10" max="20" /]',{answerLines:'print'}).html,/print-answer-box-count/);
 for(const attrs of ['type="word" max="1"','type="word" width="101%"','type="word" align="middle"','max="10" width="33%"']) assert(M.render('[answer-box '+attrs+' /]').warnings.length);
}

const sections=[{type:'リード文',text:'[[=66=]]〜[[=70=]] を選ぶ。'},
 {type:'本文',text:'First [[((e))]] and [[（（１２））]] and [[((あ))]].\n\n[[=66=]]\n\nNext.\n\n[[--68--]]\n\n[[70]]\n\n[13] [[= =]]'},
 {type:'設問',text:'{{問7}} 空所 [[66]] / [[=68=]] / [[=70=]].'},
 {type:'解答',text:'[[=66=]] A\n[[68]] B\n[[=70=]] C'},
 {type:'解説',text:'[[=66-70=]]: [[=A=]], [[=99=]], [[=66]], [[66=]]'}];
const original=JSON.stringify(sections), renumbered=api.renumberPrintSections(sections);
assert.equal(JSON.stringify(sections),original);
assert.equal(renumbered[0].text,'[[=1=]]〜[[=3=]] を選ぶ。');
assert.match(renumbered[1].text,/\[\[=1=\]\]/);
assert.match(renumbered[1].text,/\[\[--2--\]\]/);
assert.match(renumbered[1].text,/\[13\] \[\[= =\]\]/);
assert.equal(renumbered[2].text,'{{問1}} 空所 [[1]] / [[=2=]] / [[=3=]].');
assert.equal(renumbered[3].text,'[[=1=]] A\n[[2]] B\n[[=3=]] C');
assert.equal(renumbered[4].text,'[[=1-3=]]: [[=A=]], [[=99=]], [[=66]], [[66=]]');
// Endpoints of a reference range cannot allocate the second number.
assert.equal(api.renumberPrintSections([{type:'本文',text:'[[=71=]] [[=49=]] [[=50=]]'}, {type:'設問',text:'Fill [[=49=]]〜[[=71=]].'}])[0].text,'[[=1=]] [[=2=]] [[=3=]]');
const stored='{{リード文}}\n'+sections[0].text+'\n{{本文}}\n'+sections[1].text+'\n{{設問}}\n'+sections[2].text;
const exam={questions:[{question_number:1,problem_text:stored,answer_text:sections[3].text,commentary_text:sections[4].text}]};
const before=JSON.stringify(exam), printed=api.buildPrintHtml(exam,{renumber:true,optimizeAnswers:true});
assert.match(printed,/blank-badge-line">１<\/span>/);
assert.equal(JSON.stringify(exam),before);
assert.match(api.buildPrintHtml(exam,{renumber:false}),/blank-badge-line">66<\/span>/);
assert.doesNotMatch(api.renderOptimizedAnswers('[[=A=]] ((1))\n[[=B=]] ((2))',{}),/blank-badge-line/);
assert.equal(api.renderOptimizedAnswers('[[(e)]] ((1))',{}).includes('blank-badge">(e)</span>'),true);
for(const file of ['index.html','setting/index.html']) {
 const html=read(file),asset=html.match(/src="([^"?]*\/markup[^"?]*\.js)/)[1],css=html.match(/href="([^"?]*\/main[^"?]*\.css)/)[1];
 assert.equal(fs.readFileSync(path.resolve(root,path.dirname(file),asset),'utf8'),read('assets/js/markup.js'));
 assert.equal(fs.readFileSync(path.resolve(root,path.dirname(file),css),'utf8'),read('assets/css/main.css'));
}
console.log('PASS: standalone/inline blanks, old notation, malformed/literal collisions, indentation, nesting, print numbering and non-mutating source');

(async()=>{
 const {build}=require('../panel/node_modules/esbuild');
 const bundle=await build({entryPoints:[path.join(root,'worker/mcp.ts')],bundle:true,write:false,platform:'node',format:'esm'});
 const {cleanPassageText}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 assert.equal(cleanPassageText('First. [[=A=]] Second.').replace(/\s+/g,' ').trim(),'First. Second.');
 const panel=read('worker/panel-resource.ts');
 assert(panel.includes('blank-badge-line'),'Built conversation panel includes the new renderer and shared CSS');
 console.log('PASS: Worker corpus cleaning and built conversation panel');
 if(!process.argv.includes('--browser'))return;
 const {chromium}=require('../panel/node_modules/playwright');
 const browser=await chromium.launch({headless:true,...(process.env.PANEL_CHROMIUM?{executablePath:process.env.PANEL_CHROMIUM}:{})});
 const evidence='/tmp/exam-paragraph-blanks';fs.mkdirSync(evidence,{recursive:true});const reports=[];
 try {
  for(const width of [1280,390]) {
   const page=await browser.newPage({viewport:{width,height:1000}});await page.route('**/*',r=>r.abort());
   await page.setContent('<style>'+read('assets/css/main.css')+'\n'+read('assets/css/print-choices.css')+'</style><main style="padding:20px"><section class="exam-doc" id="viewer">'+rendered+M.render('Reference [[=A=]]').html+M.render('[[A]] [[--A--]] [[(e)]] [[((e))]] [[（（１２））]] [[((あ))]] 空所 [[=A=]] を選ぶ。').html+'</section><section id="editor" class="exam-doc" style="max-width:480px">'+M.render('[[=A=]]',{paraNum:true}).html+'</section><section class="exam-doc" id="nested">'+M.render('{{問7}} Parent\n{{{(4)}}} Child\n[[=A=]]').html+'</section></main><div id="print-area" class="print-out fs-md" style="display:block">'+printed+'</div>');
   for(const media of ['screen','print']) {
    await page.emulateMedia({media});
    const geometry=await page.evaluate(()=>({
     blanks:[...document.querySelectorAll('.blank-badge-line')].filter(n=>n.getBoundingClientRect().width).map(n=>{
      const r=n.getBoundingClientRect(),p=n.parentElement.getBoundingClientRect(),s=getComputedStyle(n);const range=document.createRange();range.selectNodeContents(n);const glyph=range.getBoundingClientRect();
      const prefix=n.previousElementSibling,offset=prefix?prefix.getBoundingClientRect().width+parseFloat(getComputedStyle(prefix).marginRight):0;
      return {width:r.width,parent:p.width-offset,left:r.left,parentLeft:p.left+offset,height:r.height,font:parseFloat(s.fontSize),center:r.left+r.width/2,labelCenter:glyph.left+glyph.width/2,label:n.textContent,breakInside:getComputedStyle(n.parentElement).breakInside};}),
     old:[...document.querySelectorAll('#viewer .blank-badge:not(.blank-badge-line)')].map(n=>({label:n.textContent,width:n.getBoundingClientRect().width,font:parseFloat(getComputedStyle(n).fontSize),wide:n.classList.contains('blank-badge-wide')})),
     circles:[...document.querySelectorAll('.blank-badge > .choice-inline')].filter(n=>n.getBoundingClientRect().width).map(n=>{const r=n.getBoundingClientRect(),p=n.parentElement.getBoundingClientRect();return {center:r.left+r.width/2,parentCenter:p.left+p.width/2,top:r.top,bottom:r.bottom,parentTop:p.top,parentBottom:p.bottom,font:getComputedStyle(n).fontFamily,parentFont:getComputedStyle(n.parentElement).fontFamily};}),
     overflow:document.documentElement.scrollWidth>innerWidth
    }));
    assert(geometry.blanks.length>0);
    for(const c of geometry.circles){assert(Math.abs(c.center-c.parentCenter)<.2);assert(c.top>=c.parentTop-.1&&c.bottom<=c.parentBottom+.1);assert.equal(c.font,c.parentFont);}
    for(const b of geometry.blanks){assert(Math.abs(b.width-b.parent)<.1,JSON.stringify(b));assert(Math.abs(b.left-b.parentLeft)<.1);assert(b.height>=b.font*2-.1);assert(b.height<b.font*2+.2);if(b.label.trim())assert(Math.abs(b.center-b.labelCenter)<1.1,JSON.stringify(b));assert.equal(b.breakInside,'avoid');}
    if(media==='screen'){assert(!geometry.overflow,JSON.stringify(geometry));for(const b of geometry.old)assert(Math.abs(b.width-b.font*(b.wide?12:4))<.1,JSON.stringify(b));}
    reports.push({width,media,...geometry});
   }
   await page.emulateMedia({media:'screen'});await page.screenshot({path:path.join(evidence,width+'.png'),fullPage:true});
   await page.emulateMedia({media:'print'});
   await page.pdf({path:path.join(evidence,width+'.pdf'),format:'A4',printBackground:true});await page.close();
  }
  fs.writeFileSync(path.join(evidence,'geometry.json'),JSON.stringify(reports,null,2));
 } finally {await browser.close();}
 console.log('PASS: desktop/mobile viewer/editor/nesting, print geometry, label centering, stable old widths and A4 PDF');
})().catch(e=>{console.error(e);process.exitCode=1});
