const assert = require('node:assert/strict');
const fs = require('node:fs');
const M = require('../assets/js/markup.js');
const modes = {
  boxed:['para-badge para-ref-inline','２'],
  bracket:['para-label-bracket para-label-bracket-inline','[２]'],
  pcolon:['para-label-colon para-ref-inline','P２:'],
  colon:['para-label-colon para-ref-inline','２:'],
  sec:['sec-paragraph-label para-ref-inline','sec ２'],
};
const ref = (mode, label='2') => '[ref type="paragraph" mode="'+mode+'"]'+label+'[/ref]';
for (const section of ['リード文','本文','問題','解答','解説','全訳']) {
  for (const answerLines of [null,'print','placeholder']) {
    for (const [mode,[cls,visual]] of Object.entries(modes)) {
      const content = '第'+ref(mode)+'段、paragraph '+ref(mode)+'(text).';
      const out=M.render(content,{section,answerLines,paraNum:section==='本文',commentary:section==='解説'});
      assert.deepEqual(out.warnings,[]);
      assert(out.html.includes('class="'+cls+'">'+visual));
      assert(!out.html.includes('[ref') && !out.html.includes('[/ref]'));
      assert(!out.html.includes('paragraph-label-column'));
      assert.equal(M.normalizeTags(content),content);
    }
  }
}
assert.match(M.render('paragraph '+ref('bracket','10')).html,/\[10\]/);
assert.match(M.render('paragraph '+ref('boxed','4')+'–'+ref('boxed','6')).html,/>４<\/span> <span class="em-dash">——<\/span> <span[^>]+>６<\/span>/);
assert.equal(M.strip('According to paragraph '+ref('pcolon')+'.'),'According to paragraph P2:.');
for (const invalid of ['[ref mode="boxed"]2[/ref]','[ref type="paragraph"]2[/ref]',ref('pcolon','P2'),ref('sec','0'),ref('bracket','2-3')]) assert(M.render(invalid).warnings.length);
const text = html=>html.replace(/<[^>]*>/g,'');
for(const [label,display] of [['A','Ａ'],['a','ａ'],['1','１'],['10','10'],['(1)','(１)'],['(a)','(ａ)'],['[A]','[Ａ]'],['[10]','[10]'],['(i)','(ⅰ)'],['(IV)','(Ⅳ)'],['問1','問１'],['第2段第1文','第２段第１文'],['第10段','第10段'],['ordinary prose 1','ordinary prose 1']]) {
  const src='[ref]'+label+'[/ref]';
  assert.equal(text(M.render(src).html),display);
  assert.equal(M.strip(src),M.strip(label));
}
for(const label of ['2','A','a','10','Ⅳ']) {
  const shown = /^[A-Za-z0-9]$/.test(label) ? String.fromCharCode(label.charCodeAt(0)+0xFEE0) : label;
  const tag='[paragraph label="'+label+'" /] Body.';
  assert.match(M.render(tag,{paraNum:true}).html,new RegExp('class="para-badge">'+shown+'</span>'));
  assert.match(M.render('See '+ref('boxed',label)+'.').html,new RegExp('class="para-badge para-ref-inline">'+shown+'</span>'));
}
assert.match(M.render('[2] Body.',{paraNum:true}).html,/class="para-badge">２<\/span>/);
assert.match(M.render('[10] Body.',{paraNum:true}).html,/class="para-badge">10<\/span>/);
assert.equal(text(M.render('An ordinary (a) or 1.',{section:'問題'}).html),'An ordinary (a) or 1.');
assert.equal(fs.readFileSync('assets/js/markup.js','utf8'),fs.readFileSync('assets/js/markup-20261115asterisk.js','utf8'));
assert.equal(fs.readFileSync('assets/css/main.css','utf8'),fs.readFileSync('assets/css/main-20261118squareimages.css','utf8'));
console.log('PASS: paragraph references in all sections and print modes, validation and legacy aliases.');
if (process.argv.includes('--browser')) (async()=>{
  const {chromium}=require('../panel/node_modules/playwright');
  const browser=await chromium.launch();
  const selector='.para-badge,.para-label-bracket,.para-label-colon,.sec-paragraph-label';
  try{
    const page=await browser.newPage({viewport:{width:390,height:850}});
    for(const media of ['screen','print']) {
      await page.emulateMedia({media});
      const pairs=Object.keys(modes).map(mode=>{
        const tag=mode==='sec'?'[paragraph type="sec" label="2" /]':'[paragraph label="2" mode="'+mode+'" /]';
        return M.render(tag+' Body.',{paraNum:true}).html+M.render('See '+ref(mode)+' text.').html;
      });
      const css=fs.readFileSync('assets/css/main.css','utf8');
      await page.setContent('<style>'+css+'</style><div id="print-area" style="display:block!important"><div class="exam-doc" style="font-size:16px;width:300px">'+pairs.join('')+'</div></div>');
      const labels=await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>{
        const s=getComputedStyle(n), r=n.getBoundingClientRect();
        return {font:s.fontFamily, size:s.fontSize, weight:s.fontWeight,style:s.fontStyle,color:s.color,border:s.borderTopWidth,borderColor:s.borderTopColor,radius:s.borderTopLeftRadius,fill:s.backgroundColor,width:r.width,height:r.height,margin:s.marginInlineEnd,indent:s.textIndent};
      }));
      assert.equal(labels.length,10);
      for(const b of labels.slice(0,2)) {
        assert.equal(b.borderColor,'rgb(0, 0, 0)');
        assert.equal(b.color,'rgb(0, 0, 0)');
        assert.equal(b.radius,'0px');
        assert(media==='print' ? ['rgb(255, 255, 255)','rgba(0, 0, 0, 0)'].includes(b.fill) : b.fill==='rgb(255, 255, 255)');
        assert(b.font.includes('Kosugi'));
      }
      for(let i=0;i<labels.length;i+=2){
        const start=labels[i], inline=labels[i+1];
        for (const key of ['font','size','weight','style','color','border']) assert.equal(inline[key],start[key],media+' '+i+' '+key);
        assert(Math.abs(start.width-inline.width)<1,JSON.stringify({media,start,inline}));
        assert.equal(inline.margin,'0px');
        assert.equal(inline.indent,'0px',media+' '+i+' '+JSON.stringify(inline));
      }
      if(media==='print') assert((await page.pdf({format:'A4'})).length>1000);
      await page.setContent('<style>'+css+'</style><div id="print-area" style="display:block!important"><div class="exam-doc">'+M.render('[2] Body.',{paraNum:true}).html+'</div></div>');
      const legacy=await page.locator('.para-badge').evaluate(n=>{const s=getComputedStyle(n);return [n.textContent,s.borderTopColor,s.borderTopLeftRadius,s.color,s.fontFamily];});
      assert.deepEqual(legacy.slice(0,4),['２','rgb(0, 0, 0)','0px','rgb(0, 0, 0)']);
      assert(legacy[4].includes('Kosugi'));
    }
  }finally{await browser.close();}
  console.log('PASS: screen/print computed style matches paragraph labels without label spacing.');
})().catch(error=>{console.error(error);process.exitCode=1;});
