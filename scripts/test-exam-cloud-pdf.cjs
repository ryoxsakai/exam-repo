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
    const broken=mk("booklet");broken.exam.questions[0].problem_text=broken.exam.questions[0].problem_text.replace("{{1}} Choose",'[question label="1" /] Choose');
    const neg=await render(broken,path.join(dir,"negative.pdf"),defaultProfile,{offlineFonts:true});assert(neg.hard_errors.includes("tag_leakage"));
    console.log("PASS: actual Chromium A4 booklet/instructor PDFs, mode isolation, folios/parity, shared dialogue/paragraph/IPA output, overflow and invalid-tag detection.");
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
