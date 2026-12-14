const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function read(name) { return fs.readFileSync(path.join(root, name), 'utf8'); }
const c = {document:{addEventListener(){}}, UI:{el:()=>null,escapeHtml:String}, localStorage:{getItem:()=>null}};
c.window = c;
vm.createContext(c);
for (const f of ['store.js','markup-20261115asterisk.js','difficulty.js','viewer.js']) {
  vm.runInContext(read('assets/js/'+f).replace('document.addEventListener("DOMContentLoaded", init);','window.layout = {renderField, printField, buildPrintHtml};'), c);
}
const content = [
  '番号なしの解説。',
  '[question]問1[/question] 最初の解説の中で[question]問2[/question]を参照します。',
  '次の段落は右列に揃え、長い文の折り返しも同じ場所から始まります。'.repeat(8),
  '[question level="2" style="inverse"]10[/question]',
  '',
  '子の解説。',
  '[choice label="a" /] 語句の説明。',
  '{{{2}}} 旧記法の子。',
  '{{{{a}}}} 孫。',
  '----',
  '{{問2}} 次の親。',
  '[question]Writing Question[/question] 見出しの解説。',
].join('\n');
const actual = process.env.EXAM_COMMENTARY_FIXTURE && JSON.parse(fs.readFileSync(process.env.EXAM_COMMENTARY_FIXTURE, 'utf8')).question;
const render = c.Markup.render(content,{commentary:true});
assert.deepEqual(Array.from(render.html.matchAll(/exam-commentary-level-(\d)/g),x=>+x[1]),[1,2,2,3,1]);
assert.match(render.html, /exam-commentary-body"><span class="blk">子の解説。<\/span><div class="answer-choice">/);
assert.match(render.html, /<\/div><\/div><hr class="exam-hr">/);
assert.match(render.html, /<\/div><\/div><div class="question-block-header">/);
assert.match(render.html, /question-badge-inverse/);
assert.doesNotMatch(c.Markup.render(content,{}).html,/exam-commentary-entry/);
assert.doesNotMatch(c.Markup.render(':::注釈\n{{問1}} note\n:::',{commentary:true}).html,/exam-commentary-entry/);
assert.match(c.Markup.render('{{問1}} {{問2}}', {commentary:true}).html,/exam-commentary-body"><span class="blk"><span class="question-badge">/);
assert.equal(read('assets/css/main.css'),read('assets/css/main-20261118squareimages.css'));
assert.equal(read('assets/js/markup.js'),read('assets/js/markup-20261115asterisk.js'));
const labels = [
  '[heading]読解のポイント[/heading]',
  '[mark label="21" /] 根拠は第2段落にある。',
  '次の文の[mark label="22" /]を参照。',
  '[blank label=“ア” mode=“commentary”/]',
  '[heading]語法[/heading]',
  '[choice label="1" /] 本文と反対。',
  '[choice label="2" /] 文中の[circled label="1" /]と比較。',
  '[blank mode="commentary"]B[/blank] 説明。',
  '----',
  '[heading]全体のまとめ[/heading]'
].join('\n');
const display = c.layout.renderField('解説','fa-book',labels);
for (const out of [display,c.layout.printField('解説',labels,{compactCommentary:true})]) {
  assert.equal((out.match(/class="exam-commentary-entry/g)||[]).length,3);
  assert.equal((out.match(/class="exam-commentary-heading/g)||[]).length,3);
  assert.equal((out.match(/class="answer-choice-text/g)||[]).length,2);
  assert.match(out,/exam-commentary-label"><span class="mark-number">21/);
  assert.match(out,/blank-commentary">ア.*exam-commentary-body"><div class="exam-commentary-heading/s);
  assert.doesNotMatch(out,/blank-answer-separator|\[heading\]|[\uE170-\uE175]/);
}
assert.doesNotMatch(c.layout.printField('解答',labels),/exam-commentary-entry|exam-commentary-heading/);
for (const literal of ['[mark label="7" /] [blank mode="bracket" label="3" /] を参照。','[mark label="7" /]を参照。',
  '[blank mode="commentary" /]','[blank mode="commentary" size="wide" label="1" /]',
  ':::注釈\n'+labels+'\n:::','\x60[heading]例[/heading]\x60']) {
  assert.doesNotMatch(c.Markup.render(literal,{commentary:true}).html,/exam-commentary-entry|exam-commentary-heading/);
}
assert.equal(c.Markup.strip('[heading]語法[/heading]').trim(),'語法');
const numbered = c.layout.buildPrintHtml({questions:[{question_number:1,problem_text:'{{本文}}\n[[35]]',
  commentary_text:'[blank mode="commentary" label="35" /]\n根拠。'}]},{renumber:true});
assert.match(numbered,/blank-commentary">１</);
const pack = actual || {question_number:1,problem_text:'{{設問}}\n[question]問1[/question] サンプル。',commentary_text:content};
const exam = {id:100,year:2026,university_name:'試験',schedule:'前期',questions:[pack]};
const print = c.layout.buildPrintHtml(exam,{optimizeAnswers:true},false);
const screen = c.layout.renderField('解説','fa-book',content);
assert.match(print,/exam-commentary-entry/);
assert.match(screen,/exam-commentary-entry/);
assert.doesNotMatch(c.layout.printField('解答', '{{問1}} 選択肢'),/exam-commentary-entry/);
if (!process.env.PLAYWRIGHT_MODULE) { console.log('Markup, viewer and print entry points passed'); process.exit(0); }
const {chromium} = require(process.env.PLAYWRIGHT_MODULE);
(async () => {
  const browser = await chromium.launch({executablePath:process.env.PANEL_CHROMIUM,args:['--no-sandbox']});
  try {
    const p = await browser.newPage({viewport:{width:960,height:850}});
    const origin = 'https://exam-commentary.test';
    await p.route(origin+'/**', async route => {
      const rel = new URL(route.request().url()).pathname.slice(1);
      if (!rel) return route.fulfill({contentType:'text/html',body:
        '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="assets/css/main.css"><script src="assets/js/print-booklet.js"></script><div id="screen">'+screen+'</div><div id="print-area" class="print-out">'+print+'</div>'});
      const file=path.resolve(root,rel);
      assert(file.startsWith(root+path.sep));
      return fs.existsSync(file) ? route.fulfill({contentType:rel.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(file)}) : route.fulfill({status:404,body:''});
    });
    await p.goto(origin);
    async function check(selector,width) {
      return p.evaluate(({selector,width})=>{
        const root=document.querySelector(selector); root.style.width=width+'px';
        return [...root.querySelectorAll('.exam-commentary-entry')].map(e=>{
          const l=e.querySelector('.exam-commentary-label'),b=e.querySelector('.exam-commentary-body'),r=b.getBoundingClientRect();
          return [l.getBoundingClientRect().x,r.x,l.getBoundingClientRect().right,r.width,Math.abs(l.getBoundingClientRect().y-r.y),b.scrollWidth <= b.clientWidth + 1];
        });
      },{selector,width});
    }
    for(const width of [700,300]) {
      const rows=await check('#screen',width);
      assert.equal(rows.length,5);
      assert(rows.every(x=>x[1]>x[2] && x[3]>100 && x[4]<1 && x[5]));
      assert(rows[1][0]>rows[0][0] && rows[3][0]>rows[1][0]);
      assert.equal(rows[1][1],rows[2][1]);
      assert.equal(rows[0][1],rows[4][1]);
    }
    await p.emulateMedia({media:'print'});
    const printed=await check('#print-area',600);
    assert(printed.length && printed.every(x=>x[1]>x[2] && x[4]<1));
    if(process.env.EXAM_COMMENTARY_PDF) await p.pdf({path:process.env.EXAM_COMMENTARY_PDF,preferCSSPageSize:true,printBackground:true});
    await p.emulateMedia({media:'screen'});
    const book = await p.evaluate(async () => {
      const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{answerLeft:false,pageNumbers:true});
      const doc = frame.contentDocument;
      return [...doc.querySelectorAll('.pagedjs_page .exam-commentary-label')].map(label=>{
        const body=label.nextElementSibling;
        const a=label.getBoundingClientRect(), b=body.getBoundingClientRect();
        return [a.right <= b.left && Math.abs(a.y-b.y)<1, label.textContent];
      });
    });
    assert.equal(book.length,printed.length);
    assert(book.every(x=>x[0]));
    console.log('Exam screen (desktop/mobile), normal print and booklet passed:',printed.length,'entries');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
