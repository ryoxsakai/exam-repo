const assert=require('node:assert/strict');
const M=require('../assets/js/markup-20261115asterisk.js');
const render=s=>M.render(s).html;
const fixtures=[["[underlined label=\"1\"]First[/underlined]","１"],["[underlined label=\"(a)\"]First[/underlined]","ａ"],["[underlined label=\"(A)\"]First[/underlined]","Ａ"],["[underlined label=\"(10)\"]First[/underlined]","10"],["[underlined label=\"ア\" label-font=\"gothic\"]First[/underlined]","ア"],["[underlined label=\"A\" label-shape=\"circle\"]First[/underlined]","Ⓐ"],["(1)__First__","１"],["~~7~~__First__","７"],["〈5〉__First__","５"],["~~(A)~~__First__","Ａ"],["[underlined label=\"3\" label-shape=\"circle\"]First[/underlined]","③"]];
for(const [src,expected] of fixtures){
 const html=render(src);
 const marker=html.match(/<sub class="underline-marker"><span class="gothic-text">([\s\S]*?)<\/sub>/);
 assert.ok(marker,src+' creates one Gothic underline label');
 assert.ok(marker[1].replace(/<[^>]*>/g,'').includes(expected),src+' → '+expected);
 assert.match(html,/<u>First<\/u>/);
}
assert.match(render('H[subscript]2[/subscript]O'),/<sub>2<\/sub>/);
assert.doesNotMatch(render('see (A) and 〈5〉'),/<sub|Ａ|５/);
assert.doesNotMatch(render('の[underlined]語句[/underlined]'),/<sub/);
assert.match(render('[underlined label="19"]First[/underlined]'),/>19</);
assert.match(render('[underlined label="a"]First[/underlined]'),/>ａ</);
assert.doesNotMatch(render('[underlined label="a"]First[/underlined]'),/>Ａ</);
console.log('Underline-only Kosugi and fullwidth rules: OK');

if(process.argv.includes('--browser'))(async()=>{
 const fs=require('node:fs'),path=require('node:path'),{chromium}=require('../panel/node_modules/playwright');
 const css=fs.readFileSync(path.join(__dirname,'../assets/css/main-20261118squareimages.css'),'utf8');
 const b=await chromium.launch();
 try{
  const page=await b.newPage({viewport:{width:640,height:900}});
  for(const medium of ['screen','print']){
   await page.emulateMedia({media:medium});
   await page.setContent('<style>'+css+'</style><div id="'+(medium==='print'?'print-area':'view')+'"><div class="exam-doc">'+render('[underlined label="(a)"]First word[/underlined]')+'</div></div>');
   const got=await page.locator('.underline-start').evaluate(e=>{
    const label=e.querySelector('.marker-label'), phrase=e.querySelector('u');
    return [label.textContent,getComputedStyle(label).fontFamily,getComputedStyle(phrase).fontFamily];
   });
   assert.equal(got[0],'ａ');assert.match(got[1],/Kosugi/);assert.doesNotMatch(got[2],/Kosugi/);
  }
 }finally{await b.close();}
 console.log('Kosugi underline labels in screen and print: OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
