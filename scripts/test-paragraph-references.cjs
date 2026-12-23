const assert = require('node:assert/strict');
const fs = require('node:fs');
const M = require('../assets/js/markup.js');
const modes = {
  boxed:['para-badge para-ref-inline','2'],
  bracket:['para-label-bracket para-label-bracket-inline','[２]'],
  pcolon:['para-label-colon para-ref-inline','P2:'],
  colon:['para-label-colon para-ref-inline','2:'],
  sec:['sec-paragraph-label para-ref-inline','sec 2'],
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
assert.match(M.render('paragraph '+ref('boxed','4')+'–'+ref('boxed','6')).html,/>4<\/span> <span class="em-dash">——<\/span> <span[^>]+>6<\/span>/);
assert.equal(M.strip('According to paragraph '+ref('pcolon')+'.'),'According to paragraph P2:.');
for (const invalid of ['[ref mode="boxed"]2[/ref]','[ref type="paragraph"]2[/ref]',ref('pcolon','P2'),ref('sec','0'),ref('bracket','2-3')]) assert(M.render(invalid).warnings.length);
assert.match(M.render('See [ref](a)[/ref].').html,/ⅰ|a/);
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
        return {font:s.fontFamily, size:s.fontSize, weight:s.fontWeight,style:s.fontStyle,color:s.color,border:s.borderTopWidth,width:r.width,height:r.height,margin:s.marginInlineEnd,indent:s.textIndent};
      }));
      assert.equal(labels.length,10);
      for(let i=0;i<labels.length;i+=2){
        const start=labels[i], inline=labels[i+1];
        for (const key of ['font','size','weight','style','color','border']) assert.equal(inline[key],start[key],media+' '+i+' '+key);
        assert(Math.abs(start.width-inline.width)<1,JSON.stringify({media,start,inline}));
        assert.equal(inline.margin,'0px');
        assert.equal(inline.indent,'0px',media+' '+i+' '+JSON.stringify(inline));
      }
      if(media==='print') assert((await page.pdf({format:'A4'})).length>1000);
    }
  }finally{await browser.close();}
  console.log('PASS: screen/print computed style matches paragraph labels without label spacing.');
})().catch(error=>{console.error(error);process.exitCode=1;});
