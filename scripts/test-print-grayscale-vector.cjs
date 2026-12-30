// Real Chromium, native browser print and the same Paged.js path used by Print Station.
// No network requests or real exam data; colored graph/photo stand-ins, writing rules,
// manuscript grid and semantic text remain on the PDF with grayscale on or off.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
const root = path.resolve(__dirname, '..'), origin = 'https://monochrome.test';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-vector-mono-'));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const image = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="70"><rect x="0" y="0" width="80" height="70" fill="#f00000"/><rect x="80" y="0" width="80" height="70" fill="#0048ee"/></svg>').toString('base64');
const count = txt => Number(txt.match(/^Pages:\s+(\d+)/m)?.[1]);
function inspectPDF(file, mono) {
  const txt = execFileSync('pdftotext', [file, '-'], {encoding:'utf8'});
  assert.match(txt, /VECTOR QUALITY CHECK/);
  assert.match(txt, /FINAL TEXT/);
  const images = execFileSync('pdfimages', ['-list', file], {encoding:'utf8'}).split('\n').slice(2).filter(s=>s.trim()).map(s=>s.trim().split(/\s+/));
  assert(images.every(row=>Number(row[3])<900 && Number(row[4])<900), 'must not render the whole page as an image');
  let colorPixels=0, longRules=0;
  const ppms=execFileSync('pdftoppm',['-f','1','-l','1','-r','100',file],{maxBuffer:12*1024*1024});
  const header=ppms.subarray(0,64).toString('ascii').match(/^P6\s+(\d+)\s+(\d+)\s+255\s/);
  assert(header); const w=Number(header[1]),h=Number(header[2]),data=ppms.subarray(header[0].length);
  assert.equal(data.length,w*h*3);
  for(let y=0;y<h;y++){let run=0,maxRun=0;for(let x=0;x<w;x++){
    const [r,g,b]=data.subarray((y*w+x)*3,(y*w+x)*3+3);
    if(Math.max(r,g,b)-Math.min(r,g,b)>25) colorPixels++;
    if(Math.max(r,g,b)<120){run++;maxRun=Math.max(run,maxRun)}else run=0;
  }if(maxRun>w*.55)longRules++;}
  assert(mono ? colorPixels<10 : colorPixels>2000, 'color exception or monochrome figure failed: '+colorPixels);
  assert(longRules>=4, 'writing and grid horizontal rules disappeared: '+longRules);
  return {pages:count(execFileSync('pdfinfo',[file],{encoding:'utf8'})),bytes:fs.statSync(file).size,colorPixels,longRules};
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PANEL_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
  try{
    const results={};
    for(const mode of ['native','booklet']){
      for(const mono of [false,true]){
        const page=await browser.newPage({viewport:{width:794,height:1123}});
        await page.route('**/*',route=>{
          const u=new URL(route.request().url()),rel=u.pathname.slice(1);
          if(u.origin!==origin)return route.abort();
          if(!rel)return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"><link rel="stylesheet" href="/assets/css/print-choices.css"><link rel="stylesheet" href="/assets/css/image-layout.css"></head><body><div id="print-area" class="print-out fs-md lh-3"></div></body></html>'});
          const file=path.resolve(root,rel);
          if(!file.startsWith(root+path.sep+'assets'+path.sep)||!fs.existsSync(file))return route.abort();
          return route.fulfill({path:file});
        });
        await page.goto(origin);
        await page.addScriptTag({path:path.join(root,'assets/js/markup.js')});
        await page.addScriptTag({path:path.join(root,'assets/js/print-booklet.js')});
        await page.evaluate(({mono,image})=>{
          const area=document.querySelector('#print-area');
          area.classList.toggle('print-grayscale',mono);
          area.innerHTML='<div class="print-part print-part-q"><div class="print-q"><div class="print-field"><div class="exam-doc no-indent"><p>VECTOR QUALITY CHECK <mark class="hl hl-yellow">highlight</mark></p><img class="exam-img" src="'+image+'" style="width:160px;height:70px;display:block" alt="graph"><img class="exam-img" src="'+image+'" style="width:160px;height:70px;display:block" alt="photo">'+Markup.render('[answer-lines rows="4" /]\n[answer-box max="30" /]',{answerLines:'print'}).html+'<p>FINAL TEXT</p></div></div></div></div>';
        },{mono,image});
        const readStyles = () => {
          const root=document.querySelector('#print-area,.booklet-source'), img=root.querySelector('.exam-img');
          return {root:getComputedStyle(root).filter,image:getComputedStyle(img).filter,lines:root.querySelectorAll('.print-writing-line').length,grid:root.querySelectorAll('.print-answer-box-cell').length};
        };
        if(mode==='native'){await page.emulateMedia({media:'print'});}
        else {
          const html=await page.evaluate(async()=>{
            const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:false});
            const copy=frame.contentDocument.documentElement.cloneNode(true);
            copy.querySelectorAll('script').forEach(n=>n.remove());
            return '<!doctype html>'+copy.outerHTML;
          });
          await page.setContent(html);
        }
        const css=await page.evaluate(readStyles);
        assert.equal(css.root,'none');assert.equal(css.image,mono?'grayscale(1)':'none');
        assert.equal(css.lines,4);assert.equal(css.grid,30);
        await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))});
        const file=path.join(dir,mode+'-'+mono+'.pdf');
        await page.pdf({path:file,preferCSSPageSize:true,format:'A4',printBackground:true});
        results[mode+'-'+mono]=inspectPDF(file,mono);
        await page.close();
      }
      assert.equal(results[mode+'-false'].pages,results[mode+'-true'].pages,'color mode must not alter pagination');
    }
    console.log(JSON.stringify(results));
  }finally{await browser.close();if(!process.env.KEEP_PDF_FIXTURES)fs.rmSync(dir,{recursive:true,force:true});else console.log(dir);}
})().catch(e=>{console.error(e);process.exitCode=1});
