#!/usr/bin/env node
// Render a private JSON bundle with Exam's actual viewer/PrintBooklet code.
// No printer, upload, or authentication changes. Chromium is local/cloud.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||(()=>{try{return require.resolve("playwright")}catch{return "../panel/node_modules/playwright"}})());
const root=path.resolve(__dirname,".."), origin="https://exam-print.invalid";
const styles=["main-20261118squareimages.css","print-choices.css","image-layout.css","exam-font.css","inline-question-edit.css"];
const staticFonts=(()=>{try{const dir=path.join(root,"assets/fonts/exam-static-v1");const manifest=JSON.parse(fs.readFileSync(path.join(dir,"manifest.json"),"utf8"));return fs.existsSync(path.join(root,"assets/css/print-static-fonts.css")) && manifest.length===15 && manifest.every(f=>/^[a-z0-9-]+\.woff2$/.test(f.name) && fs.statSync(path.join(dir,f.name)).size===f.bytes)}catch{return false}})();

const scripts=["store.js","ui.js","markup-20261115asterisk.js","exam-schedule-display.js","print-settings.js","print-booklet.js","difficulty.js","viewer.js"];
const defaultProfile={version:1,controls:{"fontsize":"md","lineheight":"3","page-numbers":true,"answer-left":true,"duration":true,"optimize-choices":true,"optimize-answers":true,"optimize-footnotes":true,"compact-commentary":true,"hide-labels":true,"linenum":true},sections:{}};
const secureWrite=(file,bytes)=>{fs.writeFileSync(file,bytes,{mode:0o600,flag:"wx"});};
const assert=(condition,msg)=>{if(!condition)throw Error(msg)};
function parseBundle(raw){
  const b=raw.structuredContent||raw.result?.structuredContent||raw;
  assert(b&&b.exam&&Array.isArray(b.exam.questions)&&b.exam.questions.length&&b.print&&["booklet","instructor"].includes(b.mode),"Expected get_exam_print_bundle structuredContent");
  assert(b.exam.questions.length<=100,"Too many majors");
  return b;
}
function assetKey(url){
  const m=url.pathname.match(/^\/api\/image\/(img\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|gif|svg))$/i);
  return m&&!m[1].includes("..")?m[1]:null;
}
async function render(bundle,out,profile=defaultProfile,options={}){
  const b=parseBundle(bundle);assert(!fs.existsSync(out),"Output already exists; choose a new file");
  const useStaticFonts=staticFonts && (options.staticFonts===true || (!options.offlineFonts && options.staticFonts!==false));
  const printStyles=useStaticFonts?styles.concat("print-static-fonts.css"):styles;
  const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||process.env.CHROMIUM_PATH||undefined,args:["--disable-dev-shm-usage"]});
  const context=await browser.newContext({viewport:{width:794,height:1123},serviceWorkers:"block",acceptDownloads:false});
  const page=await context.newPage();
  let blockedImages=0,blockedFonts=0,blockedRequests=0;
  // Playwright request interception disables the browser HTTP cache. Reuse
  // the identical successful font bytes across source, booklet and final PDF.
  const fontResponses=new Map();
  try{
    await page.route("**/*",async route=>{
      const url=new URL(route.request().url()), type=route.request().resourceType();
      if(url.origin===origin && url.pathname==="/"){
        return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="ja" data-exam-headless'+(useStaticFonts?' data-exam-static-print-fonts="ready"':'')+'><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">'+
          (options.offlineFonts?'':'<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Kosugi&family=Lora:ital,wght@0,400..700;1,400..700&family=Noto+Sans+JP:wght@400..800&family=Noto+Serif+JP:wght@400..700&display=swap">')+
          printStyles.map(s=>'<link rel="stylesheet" href="/assets/css/'+s+'">').join("")+"</head><body></body></html>"});
      }
      if(url.origin===origin && url.pathname.startsWith("/assets/")){
        const file=path.resolve(root,"."+url.pathname);
        if(file.startsWith(root+path.sep+"assets"+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()){
          return route.fulfill({path:file});
        }
      }
      const k=assetKey(url);
      if(k&&[origin,"https://exam.lrnr.jp","https://medical-exam-worker.ryoxsakai.workers.dev"].includes(url.origin)){
        let grant=b.print.assets?.["/api/image/"+k];
        try{
          const g=new URL(grant);
          assert(g.origin==="https://exam.lrnr.jp"&&g.pathname==="/api/print-asset/"+k&&/^[A-Za-z0-9_-]{43}$/.test(g.searchParams.get("sig")||"")&&Number(g.searchParams.get("exp"))>Date.now()/1000,"Invalid or expired image grant");
          const response=await context.request.get(g.href,{maxRedirects:0,timeout:20000});
          if(response.ok()&&/^image\//i.test(response.headers()["content-type"]||""))return route.fulfill({status:200,contentType:response.headers()["content-type"],body:await response.body()});
        }catch{}
        blockedImages++;return route.abort();
      }
      if(!options.offlineFonts&&["https://fonts.googleapis.com","https://fonts.gstatic.com"].includes(url.origin)&&["stylesheet","font"].includes(type)){
        if(!fontResponses.has(url.href)) fontResponses.set(url.href,(async()=>{
          try{
            const r=await context.request.get(url.href,{maxRedirects:0,timeout:10000});
            if(r.ok())return {status:200,contentType:r.headers()["content-type"],body:await r.body(),headers:{"Access-Control-Allow-Origin":"*"}};
          }catch{}
          return null;
        })());
        const cached=await fontResponses.get(url.href);
        if(cached)return route.fulfill(cached);
        blockedFonts++;return route.abort();
      }
      if(type==="image")blockedImages++; else if(type==="font"||type==="stylesheet")blockedFonts++; else blockedRequests++;
      return route.abort();
    });
    await page.goto(origin,{waitUntil:"load",timeout:60000});
    // Inject after DOMContentLoaded: never initialize the interactive app,
    // OAuth, account settings, or API calls.
    for(const name of scripts)await page.addScriptTag({path:path.join(root,"assets/js",name)});
    const prepared=await page.evaluate(({b,profile})=>window.ExamHeadlessPrint.prepare(b,profile),{b,profile});
    const report=prepared.report;
    report.blocked_images=blockedImages;report.blocked_fonts=blockedFonts;report.blocked_other_requests=blockedRequests;
    report.offline_fonts=!!options.offlineFonts; report.static_print_fonts=useStaticFonts;
    // The same fully paginated iframe is serialized without scripts into the
    // top-level Chromium printing document, avoiding device window.print().
    await page.setContent(prepared.html,{waitUntil:"load",timeout:60000});
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:options.printBackground!==false,displayHeaderFooter:false});
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"exam-private-pdf-"));
    try {
      const tmp=path.join(temp,"render.pdf");secureWrite(tmp,pdf);
      const info=execFileSync("pdfinfo",[tmp],{encoding:"utf8"});
      const actualPages=Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
      const dimensions=info.match(/^Page size:\s+([0-9.]+) x ([0-9.]+) pts/m);
      const a4=!!dimensions&&Math.abs(Number(dimensions[1])-595.28)<2&&Math.abs(Number(dimensions[2])-841.89)<2;
      const extracted=execFileSync("pdftotext",["-layout",tmp,"-"],{encoding:"utf8"});
      const textPages=extracted.split("\f");if(!textPages.at(-1).trim())textPages.pop();
      report.pdf_page_count=actualPages;report.pdf_a4=a4;
      report.extracted_page_count=textPages.length;
      report.blank_page_mismatches=report.pages.filter(p=>p.blank&&textPages[p.page-1]?.trim()).length;
      report.pdf_literal_tag_count=(extracted.match(/\[\/?(?:chat|message|dialogue|continue|question|label|ref|ipa|blank|order-slot|answer-box|paragraph)\b[^\]]*\]|\{\{(?:本文|設問|全訳|解答|解説)\}\}/g)||[]).length;
      report.pdf_text_pages_missing=report.pages.filter(p=>!p.blank && p.majors.length && !textPages[p.page-1]?.trim()).length;
      const bbox=execFileSync("pdftotext",["-bbox",tmp,"-"],{encoding:"utf8"});
      let clippedWords=0, wrongPageSizes=0;
      for(const pg of bbox.matchAll(/<page width="([0-9.]+)" height="([0-9.]+)">([\s\S]*?)<\/page>/g)){
        const w=Number(pg[1]),h=Number(pg[2]);
        if(Math.abs(w-595.28)>2||Math.abs(h-841.89)>2)wrongPageSizes++;
        for(const word of pg[3].matchAll(/<word xMin="([-0-9.]+)" yMin="([-0-9.]+)" xMax="([-0-9.]+)" yMax="([-0-9.]+)"/g)){
          if(Number(word[1])< -1||Number(word[2])< -1||Number(word[3])>w+1||Number(word[4])>h+1)clippedWords++;
        }
      }
      report.pdf_outside_page_word_count=clippedWords;report.pdf_wrong_page_size_count=wrongPageSizes;
      report.pdf_written=false;
      const hardErrors=[];
      if(actualPages!==report.pages.length||textPages.length!==actualPages||!a4)hardErrors.push("page_count_or_size");
      if(report.failed_images||blockedImages)hardErrors.push("missing_images");
      if(report.dropped_major_count||report.absent_fields.length||report.absent_majors.length)hardErrors.push("missing_rendered_sections");
      if(report.pages.some(p=>p.raw_tag_count)||report.pdf_literal_tag_count)hardErrors.push("tag_leakage");
      if(report.pages.some(p=>p.overflow_count)||clippedWords||wrongPageSizes)hardErrors.push("layout_overflow_or_pdf_bounds");
      if(!report.normalized_text_equal&&!report.has_page_references&&report.paged_text_length<report.source_text_length)hardErrors.push("paginated_text_loss");
      if(report.pages.some(p=>p.isolated_heading_count))hardErrors.push("isolated_heading");
      if(report.blank_page_mismatches||report.pdf_text_pages_missing)hardErrors.push("pdf_page_content");
      if(b.mode==="booklet"&&profile.controls["answer-left"]!==false){const start=report.pages.find(p=>p.has_answer_start);if(start&&start.page%2!==0)hardErrors.push("answer_parity");}
      if(b.mode==="booklet"&&report.pages.some(p=>p.fields.some(f=>/全訳|和訳|解説|講評/.test(f))))hardErrors.push("booklet_answer_only_contract");
      if(b.mode==="instructor"&&report.pages.some(p=>p.fields.some(f=>/^(本文|問題|設問|リード文)$/.test(f))))hardErrors.push("instructor_answer_only_contract");
      report.hard_errors=hardErrors;
      report.needs_review=!!(hardErrors.length||report.warnings.length||report.line_reference_warning_count||blockedFonts||options.offlineFonts||!report.normalized_text_equal);
      // Return an inspectable private PDF even with warnings; caller must not
      // mark it verified or print/distribute if the layout check failed.
      secureWrite(out,pdf);report.pdf_written=true;
      secureWrite(out+".validation.json",JSON.stringify(report,null,2));
      return report;
    } finally{fs.rmSync(temp,{recursive:true,force:true})}
  }finally{await browser.close()}
}
module.exports={render,defaultProfile};
if(require.main===module){
  const [source,out,profileFile]=process.argv.slice(2);
  if(!source||!out){console.error("Usage: node scripts/render-exam-pdf.cjs private-bundle.json output.pdf [print-profile.json]");process.exitCode=2}
  else render(JSON.parse(fs.readFileSync(source,"utf8")),path.resolve(out),profileFile?JSON.parse(fs.readFileSync(profileFile,"utf8")):defaultProfile,{offlineFonts:process.env.EXAM_PRINT_OFFLINE_FONTS==="1",staticFonts:process.env.EXAM_PRINT_STATIC_FONTS==="1"?true:process.env.EXAM_PRINT_STATIC_FONTS==="0"?false:undefined}).then(r=>{console.log(JSON.stringify({pdf_written:r.pdf_written,page_count:r.pdf_page_count,hard_errors:r.hard_errors,needs_review:r.needs_review}));if(r.hard_errors.length)process.exitCode=2}).catch(e=>{console.error(e.message);process.exitCode=1});
}
