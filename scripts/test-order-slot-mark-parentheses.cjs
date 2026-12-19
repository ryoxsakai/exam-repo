const assert=require('node:assert/strict');
const M=require('../assets/js/markup-20261115asterisk.js');
const style='mode="parenthesis"';
const render=(s, mode=style)=>M.render('[order-slots '+mode+']'+s+'[/order-slots]').html;
const html=render('Before []([#11])[].');
assert.equal((html.match(/class="order-slot/g)||[]).length,4); // group + three cells
assert.equal((html.match(/class="mark-number">11</g)||[]).length,1);
assert.equal((html.match(/class="blank-edge"/g)||[]).length,6);
assert.match(html,/class="order-slot order-slot-mark"><span class="blank-badge blank-parenthesis" aria-hidden="true"><span class="blank-edge">\(<\/span>.*?<span class="blank-edge">\)<\/span><\/span><span class="mark-number">11<\/span>/);
assert.match(render('（[#12]）.'),/class="blank-edge">（<\/span>.*?class="blank-edge">）<\/span>.*?12<\/span>.*?\./);
assert.doesNotMatch(render('[][#11][]'),/aria-hidden/);
assert.doesNotMatch(render('[]([#11])[]','mode="underline"'),/aria-hidden/);
assert.match(render('[]([#11])[]','mode="underline"'),/class="blank-close">\)<\/span>/);
assert.doesNotMatch(render('[]([#11])[]'),/class="blank-close"/);
console.log('mark wrappers use the ordinary parenthesis slots: OK');

if(process.argv.includes('--browser')) (async()=>{
 const path=require('node:path'),fs=require('node:fs'),{chromium}=require('../panel/node_modules/playwright');
 const css=fs.readFileSync(path.join(__dirname,'../assets/css/main-20261118squareimages.css'),'utf8');
 const b=await chromium.launch();
 try{
  const page=await b.newPage({viewport:{width:1400,height:900}});
  for(const medium of ['screen','print']){
   await page.emulateMedia({media:medium});
   await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+render('Before []([#11])[][]([#12])[][].')+'</div></div>');
   const m=await page.locator('.order-slots').evaluate(root=>{
    const edges=s=>Array.from(s.querySelectorAll('.blank-edge'));
    const style=e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return [c.fontFamily,c.fontSize,c.fontWeight,r.top,r.height];};
    const base=edges(root.querySelector('.order-slot:not(.order-slot-mark)')).map(style);
    return Array.from(root.querySelectorAll('.order-slot-mark')).map(s=>{
     const mark=s.querySelector('.mark-number'), box=mark.getBoundingClientRect(), [l,r]=edges(s);
     return {number:mark.textContent, matches:JSON.stringify(edges(s).map(style))===JSON.stringify(base),
       fits:l.getBoundingClientRect().right<=box.left && box.right<=r.getBoundingClientRect().left, font:base[0][0]};
    });
   });
   assert.deepEqual(m.map(z=>z.number),['11','12']);
   for(const e of m){assert.equal(e.matches,true,medium);assert.equal(e.fits,true,medium);assert.match(e.font,/Kosugi/);}
  }
 }finally{await b.close();}
 console.log('screen and print delimiters align: OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
