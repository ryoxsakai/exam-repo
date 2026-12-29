const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright'), fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), seen=[];let delayed=false, invalid=false;
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://127.0.0.1').pathname; seen.push(pathname);
 if(pathname==='/'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<!doctype html><html><head><link rel="stylesheet" href="/assets/css/main-20261118squareimages.css"></head><body><main id="print-area" class="exam-doc" style="display:block"><p>A printed sentence. 日本語の印刷テスト。</p></main><script src="/assets/js/print-fonts.js"></script><script src="/assets/js/print-booklet.js"></script></body></html>');return;}
 const absolute=path.resolve(root,'.'+pathname);if(!absolute.startsWith(root+path.sep)||!fs.existsSync(absolute)) {res.writeHead(404);res.end();return;}
 const type=pathname.endsWith('.woff2')?'font/woff2':pathname.endsWith('.css')?'text/css':'application/javascript';
 function send(){if(res.destroyed)return;if(invalid&&pathname.endsWith('.woff2')){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('invalid font');return;}res.writeHead(200,{'Content-Type':type,'Cache-Control':'public,max-age=31536000,immutable'});res.end(fs.readFileSync(absolute));}
 if(delayed&&pathname.endsWith('.woff2'))setTimeout(send,250);else send();
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||process.env.CHROMIUM_PATH||undefined,args:['--disable-dev-shm-usage']});
 try{
 let early=await browser.newPage();delayed=true;await early.goto(url);
 await early.waitForFunction(()=>window.ExamStaticPrintFonts);
 assert.equal(await early.evaluate(()=>ExamStaticPrintFonts.beforePrepare()),false);
 assert.equal(await early.locator('link[href*="print-static-fonts"]').count(),0);
 assert.equal(await early.locator('html').getAttribute('data-exam-static-print-fonts'),null);
 await early.close();
 let mid=await browser.newPage();await mid.goto(url);await mid.waitForTimeout(2200);
 await mid.waitForFunction(()=>window.ExamStaticPrintFonts);
 assert.equal(await mid.evaluate(()=>ExamStaticPrintFonts.beforePrepare()),false);
 await mid.waitForTimeout(400);assert.equal(await mid.locator('link[href*="print-static-fonts"]').count(),0);
 await mid.close();
 delayed=false;invalid=true;
 let fail=await browser.newPage();await fail.goto(url);await fail.waitForTimeout(3000);assert.equal(await fail.locator('link[href*="print-static-fonts"]').count(),0);assert.equal(await fail.evaluate(()=>ExamStaticPrintFonts.beforePrepare()),false);await fail.close();invalid=false;
 let page=await browser.newPage();
 const before=seen.length;
 await page.goto(url);
 await page.waitForFunction(()=>window.ExamStaticPrintFonts?.isReady(),{},{timeout:30000});
 assert.equal(await page.locator('html').getAttribute('data-exam-static-print-fonts'),'ready');
 assert.equal(await page.evaluate(()=>ExamStaticPrintFonts.beforePrepare()),true);
 const warmCount=seen.slice(before).filter(p=>p.endsWith('.woff2')).length;
 assert.equal(warmCount,15);
 await page.emulateMedia({media:'screen'});
 const actual=await page.locator('#print-area').evaluate(el=>getComputedStyle(el).getPropertyValue('--serif'));assert.match(actual,/Exam Print Latin Serif/);
 const screen=await page.locator('body').evaluate(el=>getComputedStyle(el).getPropertyValue('--serif'));assert.doesNotMatch(screen,/Exam Print Latin Serif/);
 const countBefore=seen.filter(p=>p.endsWith('.woff2')).length;
 await page.evaluate(async()=>{await document.fonts.ready; const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{pageNumbers:true});frame.dataset.qa='1';});
 const frame=page.frameLocator('iframe[data-qa="1"]');
 assert.equal(await frame.locator('html').getAttribute('data-exam-static-print-fonts'),'ready');
 assert.equal(await frame.locator('.pagedjs_page').count(),1);
 const after=seen.filter(p=>p.endsWith('.woff2')).length;
 assert.equal(after,countBefore,'warmed fonts must not hit the HTTP server again');
 console.log({warmCount, printRequests:after-countBefore, earlyPrintFallback:true, invalidFontFallback:true, staticOnlyOnPrint:true, bookletReady:true});
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exit(1)});
