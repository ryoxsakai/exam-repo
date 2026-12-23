const fs = require('node:fs');
const assert = require('node:assert/strict');
global.window = {};
require('../assets/js/markup.js');
const M = window.Markup;
const copy = 'Alpha beta gamma delta epsilon eta theta kappa lambda. '.repeat(7).trim();
const lines = [
  '[paragraph label="Ⅳ" /] ',
  '[paragraph label="Ⅳ" indent="true" /] ',
  '[paragraph label=“Ⅳ” indent=“false” /] ',
  '[paragraph indent="true" /] ',
  '[paragraph indent="false" /] ',
  '[paragraph type="sec" label="7" indent="false" /] ',
  '[paragraph type="sec" label="7" indent="true" /] ',
].map(prefix => prefix + copy);
const bodyOpts = {bodyTitles:true, paraNum:true};
const markerStart = [
  '[underlined label="(2)"]Alpha beta[/underlined]',
  '[underlined label="ア" label-shape="circle"]Alpha beta[/underlined]',
  '[underlined label="Ⓐ" style="double"][bold]Alpha[/bold] beta[/underlined]',
  '[underlined label="(a)" style="wavy"]alpha beta[/underlined]',
  '(あ)__Alpha beta__',
  '((1))__Alpha beta__',
];
const markerRows = markerStart.map(start => M.render(start + ' ' + copy, bodyOpts).html);
for (const html of markerRows) assert.match(html,/^<span class="blk indent"><span class="underline-start"><sub class="underline-marker">/);
const marker = markerStart[0] + ' ' + copy;
assert.match(M.render(markerStart[4],bodyOpts).html,/^<span class="blk indent">/);
assert.match(M.render('@@ ' + marker,bodyOpts).html,/^<span class="blk">/);
assert.match(M.render('[paragraph /] ' + marker,bodyOpts).html,/^<span class="blk">/);
assert.match(M.render('[paragraph indent="true" /] ' + marker,bodyOpts).html,/^<span class="blk paragraph-first-indent">/);
assert.match(M.render('Previous line.\n' + marker,bodyOpts).html,/<\/span><span class="blk"><span class="underline-start">/);
assert.match(M.render('Previous paragraph.\n\n' + marker,bodyOpts).html,/<\/div><span class="blk indent"><span class="underline-start">/);
assert.match(M.render('[underlined label="(2)"]日本語[/underlined]です。',bodyOpts).html,/^<span class="blk">/);
const arrangement = '(These/words/should/remain/individually/readable/while/a/long/sequence/wraps)';
const underlined = M.render('[underlined]' + arrangement + '[/underlined]').html;
assert.equal(underlined.match(/<wbr>/g).length, arrangement.split("/").length - 1);
assert(underlined.replace(/<wbr>/g, '').includes(arrangement));
assert(!M.render('[underlined]https://example.org/alpha/beta[/underlined]').html.includes('<wbr>'));
assert.equal(M.render(lines[0]).html, M.render(lines[2]).html);
assert.equal(M.render('[paragraph /] ' + copy).html, M.render(lines[4]).html);
assert.equal(M.render('[paragraph type="sec" label="7" /] ' + copy).html, M.render(lines[5]).html);
assert.equal(M.render('[paragraph type="sec"]7[/paragraph] ' + copy).html, M.render(lines[5]).html);
assert.match(M.render(copy).html,/class="blk indent"/);
for (const label of ["Ⅰ","Ⅳ","Ⅻ","Ⅿ","ⅰ","ⅳ","ⅻ","ⅿ"]) {
  const normal = M.render('[paragraph label="' + label + '" /] ' + copy);
  const hanging = M.render('[paragraph label=“' + label + '” indent=“true” /] ' + copy);
  assert.deepEqual(normal.warnings, []);
  assert.deepEqual(hanging.warnings, []);
  assert(normal.html.includes('labelled-paragraph paragraph-no-hang'));
  assert(hanging.html.includes('class="blk labelled-paragraph"'));
  assert(normal.html.includes('class="para-badge">' + label + '</span>'));
  assert.equal(M.strip('[paragraph label="' + label + '" /] ' + copy).trim(),copy);
}
const colonDefault = '[paragraph label="1" mode="pcolon" /] ';
const colonHang = '[paragraph label="10" mode="pcolon" indent="true" /] ';
for (const opts of [bodyOpts, {zenyaku:true}, {answerLines:"print"}]) {
  const legacy = M.render('[no-indent /][bold]P１:[/bold] '+copy, opts);
  const modern = M.render(colonDefault+copy, opts);
  assert.deepEqual(modern.warnings, []);
  assert.equal(modern.html.replace(' class="para-label-colon"', ''), legacy.html);
  assert.match(M.render(colonHang+copy, opts).html, /class="blk labelled-paragraph"><span class="paragraph-label-column"><strong class="para-label-colon">P10:<\/strong>/);
}
assert.equal(M.render('[paragraph label=“1” mode=“pcolon” /] '+copy).html, M.render(colonDefault+copy).html);
assert.equal(M.strip(colonDefault+copy).trim(),copy);
assert(M.render('Before '+colonDefault+copy).warnings.length);
assert(M.render('[paragraph label="1" mode="pcolon" inline="true" /] '+copy).warnings.length);
assert(M.render('[paragraph type="sec" label="1" mode="pcolon" /] '+copy).warnings.length);
assert.match(M.render('In paragraph 1 (P1), what happens?').html.replace(/<[^>]+>/g,''), /\(P1\)/);
for (const label of ['A','1','Ⅳ']) {
  const generic = M.render('[paragraph label="'+label+'" mode="colon" /] '+copy);
  assert.deepEqual(generic.warnings, []);
  assert.match(generic.html, new RegExp('class="para-label-colon">'+(/^[A-Za-z0-9]$/.test(label)?String.fromCharCode(label.charCodeAt(0)+0xFEE0):label)+':</strong> '));
}
assert.match(M.render('[paragraph label="A" mode="colon" indent="true" /] '+copy).html, /class="blk labelled-paragraph".*Ａ:<\/strong>/);
assert(M.render('[paragraph label="A" mode="colon" inline="true" /] '+copy).warnings.length);
assert(M.render('[paragraph label="P1" mode="pcolon" /] '+copy).warnings.length);
assert(M.render('[paragraph label="0" mode="pcolon" /] '+copy).warnings.length);
assert.match(M.render('[paragraph label="999" mode="pcolon" /] '+copy).html, /P999:/);
assert(M.render('[paragraph type="sec" label="Ⅳ" /] Not valid.').warnings.length);
assert(M.render('[paragraph label="ⅣⅢ" /] Not valid.').warnings.length);

for (const line of lines) assert.deepEqual(M.render(line).warnings, []);
assert(M.render('[paragraph indent="no" /] Body').warnings.length);
assert(M.render('Before [paragraph indent="false" /] Body').warnings.length);
assert.equal(M.strip(lines[2]).trim(), copy);
assert.equal(fs.readFileSync('assets/js/markup.js','utf8'),fs.readFileSync('assets/js/markup-20261115asterisk.js','utf8'));
assert.equal(fs.readFileSync('assets/css/main.css','utf8'),fs.readFileSync('assets/css/main-20261118squareimages.css','utf8'));
console.log('PASS: valid/invalid attributes, canonical/legacy equivalence, safe slash break opportunities');
const viewerSource = fs.readFileSync('assets/js/viewer.js','utf8');
const renderBoxedChildren = new Function('Markup', viewerSource.slice(viewerSource.indexOf('  function renderAnswerWithInlineBoxedChildren'),viewerSource.indexOf('  function renderOptimizedAnswers')) + '\nreturn renderAnswerWithInlineBoxedChildren;')(M);
const answerPair = (n, a) => '[question level="2" badge="mark"]'+n+'[/question] (('+a+'))';
const answerGrid = renderBoxedChildren(M.normalizeTags('[question badge="plain"]b[/question]\n'+[31,32,33,34,35,36,37].map(n=>answerPair(n,1)).join('　')),{},false);
assert.equal((answerGrid.match(/exam-inline-child-answer"/g)||[]).length,7);
assert(answerGrid.includes('exam-mark-answer-grid'));
assert(!renderBoxedChildren(M.normalizeTags(answerPair(30,4)+' ((7))　'+answerPair(31,1)),{},false).includes('exam-mark-answer-grid'));
if (!process.argv.includes('--browser')) process.exit();
(async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
  const browser = await chromium.launch(process.env.PANEL_CHROMIUM ? {executablePath:process.env.PANEL_CHROMIUM} : {});
  try {
    const page = await browser.newPage({viewport:{width:390,height:850}});
    for (const media of ['screen','print']) for (const width of [240, 330, 610]) {
      await page.emulateMedia({media});
      const real = process.env.EXAM_WRAP_CHECK ? M.render(process.env.EXAM_WRAP_CHECK).html : '';
      await page.setContent('<style>' + fs.readFileSync('assets/css/main.css','utf8') +
        '</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:'+width+'px;font:16px/2 Georgia;">'+
        lines.concat([colonDefault+copy,colonHang+copy]).map(l=>M.render(l).html).join('')+underlined+real+
        M.render('[underlined]'+'w'.repeat(120)+'[/underlined]').html+'</div></div>');
      const geometry = await page.locator('.exam-doc .blk').evaluateAll(rows=>rows.map(row=>{
        const box=row.getBoundingClientRect();
        const range=document.createRange(); range.selectNodeContents(row.lastChild);
        return Array.from(range.getClientRects(), r=>({x:r.left-box.left,right:r.right-box.right,y:r.top}));
      }));
      const near=(a,b)=>Math.abs(a-b)<1;
      assert(geometry.every(g=>g.every(r=>r.x>=-1 && r.right<1)),JSON.stringify({width,media,geometry}));
      const [def,yes,no,bare,flush,secNo,secYes,colonPlain,colonIndented]=geometry;
      assert(colonPlain[0].x>16 && near(colonPlain[1].x,0));
      assert(colonIndented[0].x>35 && near(colonIndented[0].x,colonIndented[1].x));
      for (const row of [yes,secYes]) assert(row[0].x>35 && near(row[0].x,row[1].x));
      for (const row of [def,no,bare,secNo]) assert(row[0].x>10 && near(row[1].x,0),JSON.stringify({media,width,row}));
      assert(near(flush[0].x,0) && near(flush[1].x,0));
      const spans = await page.locator('u').evaluateAll(nodes=>nodes.map(n=>({
        lines:new Set(Array.from(n.getClientRects(), r=>r.top)).size,
        underline:getComputedStyle(n).textDecorationLine
      })));
      assert(spans.every(s=>s.underline==='underline'));
      if (width <= 330) assert(spans.every(s=>s.lines>1), JSON.stringify(spans));
      assert(spans.at(-1).lines>1);
      await page.setContent('<style>' + fs.readFileSync('assets/css/main.css','utf8') +
        '</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:'+width+'px;font:16px/2 Georgia;">'+
        markerRows.join('') + M.render('[paragraph /] ' + marker,bodyOpts).html +
        M.render('[paragraph indent="true" /] ' + marker,bodyOpts).html + '</div></div>');
      const boxedOrder = M.render('A [order-slots mode="boxed" size="mark"][][#9][][#10][] then [][/order-slots].').html;
      assert.equal((boxedOrder.match(/order-slot-mark-sized/g)||[]).length, 6);
      for (const mode of ['underline', 'parenthesis', 'bracket']) {
        assert(!M.render('[order-slots mode="' + mode + '"][][#9][][/order-slots]').html.includes('order-slot-mark-sized'));
      }
      const orderPage = await browser.newPage({viewport:{width:390,height:850}});
      try {
        await orderPage.emulateMedia({media});
        await orderPage.setContent('<style>'+fs.readFileSync('assets/css/main.css','utf8')+
          '</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:'+width+'px;font:16px/2 Georgia;">'+boxedOrder+M.render('[mark label="10" /]').html+'</div></div>');
        const commentary = M.render('[question badge="plain"]a[/question]\n[question level="2" badge="mark"]19[/question] ((2)) ' + copy + '\n[question level="2" badge="plain"]A[/question] ((1)) ' + copy, {commentary:true}).html;
        const bounds = await orderPage.locator('.order-slot-mark-sized').evaluateAll(nodes=>nodes.map(node=>{
          const slot=node.getBoundingClientRect(), frame=node.firstElementChild.getBoundingClientRect();
          return [slot.width,slot.height,frame.width,frame.height,slot.bottom-frame.bottom,slot.left-frame.left];
        }));
        assert.equal(bounds.length, 6);
        const framePaint = await orderPage.locator('.order-slot-mark-sized > .blank-badge, .exam-doc .mark-number').evaluateAll(nodes=>nodes.map(node=>{
          const base=getComputedStyle(node), outline=getComputedStyle(node,'::before');
          const scale=new DOMMatrix(outline.transform).a;
          return [parseFloat(base.borderTopWidth), parseFloat(outline.borderTopWidth)*scale, outline.borderTopStyle, outline.borderTopColor];
        }));
        const regularPaint = framePaint.at(-1);
        assert.equal(framePaint.length, 7);
        assert(regularPaint[1]>0 && regularPaint[2]==='solid', JSON.stringify(regularPaint));
        assert(framePaint.every(([direct,stroke,style,color])=>direct===0 && near(stroke,regularPaint[1]) && style===regularPaint[2] && color===regularPaint[3]),JSON.stringify({media,framePaint}));

        const regular=await orderPage.locator('.mark-number').last().boundingBox();
        assert(regular && near(bounds[0][0],regular.width) && near(bounds[0][1],regular.height),JSON.stringify({media,width,bounds,regular}));
        assert(bounds.every(([sw,sh,fw,fh,dy,dx])=>sw>0 && sh>0 && near(sw,fw) && near(sh,fh) && near(dy,0) && near(dx,0)),JSON.stringify({media,width,bounds}));
        await orderPage.setContent('<style>'+fs.readFileSync('assets/css/main.css','utf8')+
          '</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:'+width+'px;font:16px/2 Georgia;">'+commentary+'</div></div>');
        const gap = await orderPage.locator('.exam-commentary-level-2').evaluateAll(rows=>rows.map(row=>{
          const body=row.querySelector('.exam-commentary-body').getBoundingClientRect();
          const label=row.querySelector('.exam-commentary-label').getBoundingClientRect();
          return {left:body.left, clearance:body.left-label.right};
        }));
        assert.equal(gap.length,2);
        assert(gap[0].clearance >= 15 && near(gap[0].left,gap[1].left),JSON.stringify({media,width,gap}));
        await orderPage.setContent('<style>'+fs.readFileSync('assets/css/main.css','utf8')+fs.readFileSync('assets/css/print-choices.css','utf8')+
          '</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:380px;font:16px/2 Georgia;">'+answerGrid+'</div></div>');
        const answerBounds=await orderPage.locator('.exam-mark-answer-grid .question-badge-mark').evaluateAll(nodes=>nodes.map(node=>{
          const r=node.getBoundingClientRect(), c=node.nextElementSibling.getBoundingClientRect();
          return {x:r.left,y:r.top,choiceY:c.top,choiceBottom:c.bottom,markBottom:r.bottom};
        }));
        assert.equal(answerBounds.length,7);
        assert(near(answerBounds[0].x,answerBounds[4].x) && answerBounds[4].y>answerBounds[0].y,JSON.stringify({media,answerBounds}));
        assert(answerBounds.every(r=>r.choiceY<r.markBottom && r.y<r.choiceBottom));
      } finally { await orderPage.close(); }
      const markerOffsets = await page.locator('.exam-doc .blk').evaluateAll(rows=>rows.map(row=>{
        const start=row.querySelector('.underline-start');
        const marker=start.querySelector('.underline-marker').getBoundingClientRect();
        return {x:start.getBoundingClientRect().left-row.getBoundingClientRect().left,
          y:marker.top, textY:start.lastElementChild.getBoundingClientRect().top};
      }));
      assert(markerOffsets.every(o=>o.y>o.textY)); // subscript remains with the first word
      assert(markerOffsets.slice(0,markerRows.length).every(o=>near(o.x,24)),JSON.stringify({width,media,markerOffsets}));
      assert(near(markerOffsets.at(-2).x,0)); // explicit paragraph default
      assert(near(markerOffsets.at(-1).x,24)); // explicit first-line indent
      const gapFixtures = [
        '[paragraph label="1" /]', '[paragraph label="10" mode="boxed" indent="true" /]',
        '[paragraph label="1" mode="bracket" /]', '[paragraph label="10" mode="bracket" indent="true" /]',
        '[paragraph type="sec" label="1" /]', '[paragraph type="sec" label="10" indent="true" /]',
        '[1]', '[mark label="1" /]'
      ].map(label=>M.render(label+' '+copy,{paraNum:true,alignLeadingMarks:true}).html).join('');
      await page.setContent('<style>' + fs.readFileSync('assets/css/main.css','utf8') +
        '</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="width:'+width+'px;font:16px/2 Georgia;">'+gapFixtures+'</div></div>');
      const gaps = await page.locator('.exam-doc .blk').evaluateAll(rows=>rows.map(row=>{
        const label=row.querySelector('.para-badge,.para-label-bracket,.sec-paragraph-label,.mark-led-column');
        const text=document.createRange();text.selectNodeContents(row.lastChild);
        const [line,wrap]=text.getClientRects();
        return {gap:line.left-label.getBoundingClientRect().right, first:line.left-row.getBoundingClientRect().left,
          next:wrap.left-row.getBoundingClientRect().left, left:parseFloat(getComputedStyle(row).paddingLeft)};
      }));
      const [square,squareHang,bracket,bracketHang,sec,secHang,legacy,mark]=gaps;
      assert(near(square.gap,10.4) && near(bracket.gap,20.8) && near(sec.gap,20.8),JSON.stringify({media,width,gaps}));
      assert(near(squareHang.gap,17.76) && near(bracketHang.left,52.8) && near(secHang.left,80.8),JSON.stringify({media,width,gaps}));
      assert(near(legacy.gap,19.2) && mark.first>55,JSON.stringify({media,width,gaps}));
      for (const row of [squareHang,bracketHang,secHang,mark]) assert(near(row.first,row.next),JSON.stringify({width,media,gaps}));
      for (const row of [square,bracket,sec,legacy]) assert(near(row.next,0),JSON.stringify({width,media,gaps}));
      if (media==='print') assert((await page.pdf({format:'A4'})).length>1000);
    }
  } finally { await browser.close(); }
  console.log('PASS: narrow mobile, wide desktop, print PDF, original sample (when supplied), and emergency wrap');
})().catch(err=>{console.error(err);process.exitCode=1;});
