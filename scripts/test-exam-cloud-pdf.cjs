const assert=require("node:assert/strict"), fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {render,defaultProfile}=require("./render-exam-pdf.cjs");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"exam-pdf-fixture-"));
const mk=(mode)=>({bundle_version:1,mode,exam:{id:999999,year:2099,schedule:"前期",university_name:"仮想大学",questions:[1,2,3].map(n=>({
  question_number:n,label:String(n),category:"長文",
  problem_text:"{{リード文}}\n次の英文を読み、問いに答えなさい。\n{{本文}}\n"+(n===2?"[dialogue]\nResearcher: This is an interview about the new study.\nParticipant: I enjoyed taking part.\n[continue /] We learned how to measure the temperatures.\n[/dialogue]":Array.from({length:n===1?7:2},(_,i)=>'[paragraph label="'+(i+1)+'" /] Paragraph '+(i+1)+' of the study describes how a group of volunteers worked together. They measured the changes in the environment and wrote down their observations. They discussed whether the results supported their original ideas.').join("\n"))+
    "\n{{設問}}\n{{1}} Choose the best answer.\n[circled]1[/circled] Study\n[circled]2[/circled] Weather\n{{全訳}}\n全訳確認用：研究の参加者は観察結果を記録した。",
  answer_text:"{{1}} ((1))",commentary_text:"{{1}} 解説確認用：本文から正しい答えを選べる。 [ipa]ǽn.ses.tə[/ipa]"
}))},print:{duration:{effective_minutes:70,combined:false},assets:{}}});
// Read the actual PDF raster, not just its text/DOM. Paged.js can retain all
// labels while Chromium clips the oversized frame pseudo-element at a break.
function checkSplitMarkFrames(pdf) {
  const bbox=execFileSync("pdftotext",["-bbox",pdf,"-"],{encoding:"utf8"});
  const seen=new Set(), answerPages=new Set();
  let page=0;
  for (const pg of bbox.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)) {
    page++;
    const words=[...pg[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(\d{3})<\/word>/g)]
      .filter(w=>(+w[5]>=101&&+w[5]<=260)||+w[5]===301);
    if(!words.length)continue;
    const pix=execFileSync("pdftoppm",["-f",String(page),"-l",String(page),"-r","144","-singlefile",pdf],{maxBuffer:20*1024*1024});
    const header=pix.subarray(0,80).toString("ascii").match(/^P6\s+(\d+)\s+(\d+)\s+255\n/);
    assert(header,"PPM header missing");
    const width=+header[1],height=+header[2],offset=header[0].length,sx=width/+pg[1],sy=height/+pg[2];
    const black=(x,y)=>{if(x<0||x>=width||y<0||y>=height)return false;const i=offset+3*(y*width+x);return pix[i]<128&&pix[i+1]<128&&pix[i+2]<128};
    const some=(a,b,f)=>{for(let i=Math.ceil(a);i<=Math.floor(b);i++)if(f(i))return true;return false};
    const fraction=(a,b,f)=>{let n=0,t=0;for(let i=Math.ceil(a);i<=Math.floor(b);i++){t++;if(f(i))n++}return n/t};
    for(const w of words){
      const label=+w[5];assert(!seen.has(label),"duplicate mark "+label);seen.add(label);
      if(label!==301)answerPages.add(page);
      const x=(+w[1]+ +w[3])/2*sx,y=(+w[2]+ +w[4])/2*sy;
      const horizontal=(a,b)=>some(y+a*sy,y+b*sy,i=>fraction(x-12*sx,x+12*sx,j=>black(j,i))>.8);
      const vertical=(a,b)=>some(x+a*sx,x+b*sx,i=>fraction(y-4*sy,y+4*sy,j=>black(i,j))>.75);
      // 181 is an angular-bracket mark; it must NOT gain a rectangular frame.
      if(label===181){assert(!horizontal(-10,-5)&&!horizontal(5,10),"bracket mark gained a frame");assert(vertical(-18,-13)&&vertical(13,18),"bracket delimiters missing");}
      else assert(horizontal(-10,-5)&&horizontal(5,10)&&vertical(-18,-13)&&vertical(13,18),`missing frame edge(s) for mark ${label} on page ${page}`);
    }
  }
  assert.equal(seen.size,161,"missing mark labels");assert(answerPages.size>1,"fixture must split across pages");
}
// Verify the narrow CSS scope in Chromium print media. This is a synthetic
// DOM only and is separate from the actual paginated-PDF pixel test above.
async function checkFrameScope(){
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||(()=>{try{return require.resolve("playwright")}catch{return "../panel/node_modules/playwright"}})());
  const browser=await chromium.launch({executablePath:process.env.PANEL_CHROMIUM||process.env.CHROMIUM_PATH||undefined,args:["--disable-dev-shm-usage"]});
  try{
    const page=await browser.newPage();await page.emulateMedia({media:"print"});
    const css=fs.readFileSync(path.join(__dirname,"../assets/css/main-20261118squareimages.css"),"utf8");
    await page.setContent(`<style>${css}</style><div id="print-area"><div class="print-answer-group" data-split-to="x"><span id="normal" class="mark-number">101</span></div></div><div class="booklet-source"><div class="print-answer-group"><span id="unsplit" class="mark-number">102</span></div><div class="print-answer-group" data-split-to="a"><span id="first" data-booklet-split-frame="true" class="mark-number">103</span></div><div class="print-answer-group" data-split-from="b"><span id="second" data-booklet-split-frame="true" class="mark-number">104</span><span id="child" data-booklet-split-frame="true" class="question-badge-mark">105</span><span id="bracket" class="mark-number mark-number-bracket">106</span></div></div>`);
    const styles=await page.evaluate(()=>Object.fromEntries(["normal","unsplit","first","second","child","bracket"].map(id=>{const s=getComputedStyle(document.getElementById(id),"::before");return [id,{border:s.borderTopWidth,shadow:s.boxShadow,content:s.content}]})));
    for(const id of ["normal","unsplit"]){assert.equal(styles[id].border,"6px");assert.equal(styles[id].shadow,"none")}
    for(const id of ["first","second","child"]){assert.equal(styles[id].content,"none",id+" must hide the old pseudo-frame only after the foreground SVG was added");assert.equal(styles[id].shadow,"none")}
    assert.equal(styles.bracket.content,"none");assert.equal(styles.bracket.shadow,"none");
  }finally{await browser.close()}
}
const splitFixture=(mode)=>({bundle_version:1,mode,exam:{id:999999,year:2099,schedule:"前期",university_name:"仮想大学",questions:[
  {question_number:1,label:"1",category:"語彙",problem_text:"{{リード文}}\n選択肢から答えよ。\n{{問題}}\nChoose a natural phrase.",
    answer_text:Array.from({length:160},(_,i)=>`[mark label="${i+101}"${i+101===181?' mode="bracket"':''} /] [circled label="1" /]`).join("\n"),
    commentary_text:'[question badge="plain"]a[/question]\n確認用の解説。\n[question badge="plain"]b[/question]\n確認用の解説。'},
  {question_number:2,label:"2",category:"語彙",problem_text:"{{問題}}\nChoose an appropriate word.",answer_text:'[mark label="301" /] [circled label="2" /]',commentary_text:"短い解説。"}
]},print:{duration:{effective_minutes:60,combined:false},assets:{}}});
(async()=>{
  try{
    for(const mode of ["booklet","instructor"]){
      const out=path.join(dir,mode+".pdf"),r=await render(mk(mode),out,defaultProfile,{offlineFonts:true});
      assert.deepEqual(r.hard_errors,[],JSON.stringify(r));assert(r.pdf_page_count>0&&r.pdf_a4&&r.normalized_text_equal);
      const text=execFileSync("pdftotext",[out,"-"],{encoding:"utf8"});
      if(mode==="booklet"){assert(r.pdf_page_count>=3);assert(text.includes("Choose the best answer."));assert(!text.includes("全訳確認用")&&!text.includes("解説確認用"));assert(r.pages.find(p=>p.has_answer_start).page%2===0)}
      else {assert(text.includes("全訳確認用")&&text.includes("解説確認用"));assert(!text.includes("Choose the best answer."));assert(text.includes("仮想大学"))}
      assert(r.pages.every(p=>p.overflow_count===0&&p.isolated_heading_count===0));
    }
    for(const mode of ["booklet","instructor"]){
      for(const printBackground of [true,false]){
        const out=path.join(dir,"split-"+mode+"-"+printBackground+".pdf");
        const r=await render(splitFixture(mode),out,defaultProfile,{offlineFonts:true,staticFonts:true,printBackground});
        assert.deepEqual(r.hard_errors,[],JSON.stringify(r));assert(r.pdf_a4&&r.normalized_text_equal);
        checkSplitMarkFrames(out);
        assert.equal(execFileSync("pdfimages",["-list",out],{encoding:"utf8"}).trim().split("\n").length,2,"synthetic split frames must remain vector, with no embedded raster images");
      }
    }
    await checkFrameScope();
    const broken=mk("booklet");broken.exam.questions[0].problem_text=broken.exam.questions[0].problem_text.replace("{{1}} Choose",'[question label="1" /] Choose');
    const neg=await render(broken,path.join(dir,"negative.pdf"),defaultProfile,{offlineFonts:true});assert(neg.hard_errors.includes("tag_leakage"));
    console.log("PASS: actual Chromium A4 booklet/instructor PDFs, mode isolation, folios/parity, shared dialogue/paragraph/IPA output, overflow and invalid-tag detection.");
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});

