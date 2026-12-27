const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const tag=n=>'[choice label="'+n+'" /] ';
const row=(prefix,choices=['first','pronounced','psychological','last'])=>prefix+' '+choices.map((t,i)=>tag(i+1)+t).join('　');
const mark=n=>'[mark label="'+n+'" /]';
const paren=n=>'[mark label="'+n+'" mode="parenthesis" /]';
const examples=[
  row(mark(1)),row(paren(2),['simple','second','found','ignored']),
  row('[question]問3[/question]',['at','off','out','up']),row('[question badge="outline"]ア[/question]'),
  row('[blank label="B" mode="bracket" /]'),row('（C）:'),row('No. 12'),
  row('[label value="ABCD" /]'),row('[ref](ア)[/ref]'),row('[circled label="a" /]'),
  row('((2))'),row('①'),row('[question]問10[/question] '+paren(17)),row('【12-B】')
];
const children=[
  row('[question level="2" badge="plain"](A):[/question]'),
  row('[question level="2" badge="mark"]18[/question]'),
  row('[question level="2" style="inverse"]19[/question]'),
  row('[question level="2" badge="outline"]Ｂ[/question]'),
  row('[question level="3"]（ⅰ）[/question]'),
  row('[question level="3"]（ⅱ）[/question]')
];
const multiline=[
 row(mark(20),['one','two','three','four']),
 mark(21)+' ((1)) a longer option with several words\n((2)) the second option\n((3)) the third option\n((4)) the fourth option',
 '[question]問22[/question]\n((1)) first\n\n((2)) second\n((3)) third\n((4)) fourth',
 '① ((1)) first\n((2)) second\n((3)) third\n((4)) fourth',
 row(paren(23),['one','two','three','four'])
].join('\n');
const separated=examples.join('\n\n')+'\nAn ordinary passage.\n\n'+children.join('\n');
for (const file of ['markup.js','markup-20261115asterisk.js']) {
 const M=require(path.join(root,'assets/js',file));
 const count=(h,regex)=>(h.match(regex)||[]).length;
 const o=M.render(separated,{section:'問題'});
 assert.equal(o.warnings.length,0); assert.equal(count(o.html,/class="exam-blank-choice-row"/g),examples.length+children.length);
 assert.equal(count(o.html,/class="exam-blank-choice-block/g),3);
 assert.match(o.html,/question-subgroup-level-2/);assert.match(o.html,/question-subgroup-level-3/);
 assert.match(o.html,/blank-parentheses[^>]*>\(<span class="mark-number">２/);
 assert.match(o.html,/question-badge-inverse/);assert.match(o.html,/question-badge-mark/);
 for(const s of [
  'A sentence with '+tag(1)+'one '+tag(2)+'two '+tag(3)+'three '+tag(4)+'four',
  row('[question]問5[/question]').replace(tag(3),tag(2)),
  row(mark(3)).replace(tag(4)+'last',''), row(mark(3))+'　'+tag(5)+'another',
  '[question]問5[/question] ((1))__first__ ((2))__second__ ((3))__third__ ((4))__fourth__',
  '((1)) first ((2)) second ((3)) third ((4)) fourth',
  '[[((1))]] ordinary prose ((2)) second ((3)) third ((4)) fourth',
  '`'+row(mark(3))+'`',
  '[question](A):[/question] prose followed by ((1)) first ((2)) second ((3)) third ((4)) fourth'
 ]) assert.equal(count(M.render(s,{section:'問題'}).html,/class="exam-blank-choice-row"/g),0,s);
 for (const section of ['解答','解答例','正答','解説','全訳','和訳','注釈','出典']) assert.equal(count(M.render(examples.join('\n'),{section,commentary:section==='解説',zenyaku:section==='全訳'}).html,/class="exam-blank-choice-row"/g),0);
 assert.equal(count(M.render(examples.join('\n'),{section:'選択肢'}).html,/class="exam-blank-choice-row"/g),examples.length);
 assert.equal(count(M.render(multiline,{section:"問題"}).html,/class="exam-blank-choice-row"/g),5);
 assert.equal(count(M.render(multiline,{section:"問題"}).html,/class="exam-blank-choice-block/g),1);
 for(const s of [mark(1)+" ((1)) one\n((2)) two\n((3)) three\n((4)) four\n((5)) five", mark(1)+" ((1)) one\n((2)) two\nordinary prose\n((3)) three\n((4)) four", row(mark(1))+"\n((5)) five", "[question]問1[/question] a sentence stem\n((1)) one\n((2)) two\n((3)) three\n((4)) four"]) assert.equal(count(M.render(s,{section:"問題"}).html,/class="exam-blank-choice-row"/g),0,s);
 assert.equal(count(M.render('空欄[[1]] ((A)) one ((B)) two ((C)) three ((D)) four\n空欄[[2]] ((a)) one ((b)) two ((c)) three ((d)) four').html,/class="exam-blank-choice-row"/g),2);
 assert.equal(count(M.render('[question]問1[/question] [aligned-choices /] ((ア)) one ((イ)) two ((ウ)) three ((エ)) four').html,/class="exam-blank-choice-row"/g),1);
 assert.equal(count(M.render('[mark label="1" /]① one ② two ③ three ④ four').html,/class="exam-blank-choice-row"/g),1);
 // Error identification prose can begin directly after a question number.
 // It contains four underlined parts, not a list of selectable items.
 const errorProse='{{3}} ((a)) __Walk fast__ along the road ((b)) __makes__ a person ((c)) __feel better__ if they ((d)) __do it daily__.';
 for(const prose of [errorProse,errorProse.replace('{{3}}','[question]問7[/question]'),errorProse.replace(/ \(\(([bcd])\)\)/g,'\n(($1))'),errorProse.replace(/__([^_]+)__/g,'[underlined]$1[/underlined]')]){
   const rendered=M.render(prose,{section:'問題'}).html;
   assert.equal(count(rendered,/class="exam-blank-choice-row"/g),0,prose);
   assert.ok(count(rendered,/<u>/g)>=4,prose);
   assert.deepEqual(Array.from(rendered.matchAll(/choice-label-text">([^<]+)<\/span>/g),m=>m[1]),["ⓐ","ⓑ","ⓒ","ⓓ"],prose);
 }
 // A real option that happens to contain an underlined word remains a choice.
 assert.equal(count(M.render(row(mark(4),['__first__','second','third','fourth']),{section:'問題'}).html,/class="exam-blank-choice-row"/g),1);
 assert.equal(count(M.render('[question]問1[/question] [aligned-choices /] ((a)) __first__ ((b)) __second__ ((c)) __third__ ((d)) __fourth__',{section:'問題'}).html,/class="exam-blank-choice-row"/g),1);

}
if(!process.argv.includes('--browser')){console.log('PASS structural auto-choice tests');process.exit(0);}
const {chromium}=require('../panel/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PANEL_CHROMIUM?{executablePath:process.env.PANEL_CHROMIUM}:{})});
 try {
 const page=await browser.newPage({viewport:{width:1100,height:900}});
 const origin='https://exam-auto-choice.test';
 await page.route(origin+'/**',route=>{
  const rel=new URL(route.request().url()).pathname.slice(1);
  if(!rel)return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="assets/css/main-20261118squareimages.css"><script src="assets/js/markup-20261115asterisk.js"></script><script src="assets/js/print-booklet.js"></script><div id="screen" class="exam-doc"></div><div id="print-area" class="print-out"></div>'});
  const f=path.resolve(root,rel);return fs.existsSync(f)?route.fulfill({contentType:rel.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(f)}):route.fulfill({status:404,body:''});
 });
 await page.goto(origin);
 const actual=process.env.EXAM_AUTO_CHOICE_FIXTURE ? JSON.parse(fs.readFileSync(process.env.EXAM_AUTO_CHOICE_FIXTURE,'utf8')) : multiline;
 const measurements=await page.evaluate(({examples,children,actual})=>{
  const screen=document.querySelector('#screen');
  screen.innerHTML=[examples.join('\n\n'),children.join('\n'),actual].map(t=>'<section>'+Markup.render(t,{section:'問題'}).html+'</section>').join('');
  document.querySelector('#print-area').innerHTML='<div class="print-exam-q exam-doc">'+Markup.render(actual,{section:'問題'}).html+'</div>';
  return [900,390,220].map(width=>{
   screen.style.width=width+'px';
   return [...screen.querySelectorAll('.exam-blank-choice-block')].map(block=>{
    const groups=[...block.querySelectorAll('.exam-blank-choice-options')];
    return {rows:groups.length,long:block.classList.contains('exam-choice-long'),cols:getComputedStyle(groups[0]).gridTemplateColumns.split(' ').length,
     starts:groups.map(g=>[...g.children].map(x=>Math.round(x.getBoundingClientRect().x*100)/100)),
     noClip:groups.every(g=>g.scrollWidth<=g.clientWidth+1&&[...g.children].every(x=>x.scrollWidth<=x.clientWidth+1)),
     gaps:[...block.querySelectorAll('.exam-blank-choice-row')].map(r=>{
       const badge=r.querySelector('.exam-blank-choice-ref'), choice=r.querySelector('.exam-blank-choice-options');
       const range=document.createRange(); range.selectNodeContents(badge);
       const right=Math.max(...[...range.getClientRects()].map(x=>x.right),badge.getBoundingClientRect().left);
       return (choice.getBoundingClientRect().left-right)/parseFloat(getComputedStyle(r).fontSize);
     }),
     markClear:[...block.querySelectorAll('.exam-blank-choice-row')].every(r=>{
       const badge=r.querySelector('.exam-blank-choice-ref'), choice=r.querySelector('.exam-blank-choice-options');
       return Math.max(...[...badge.children].map(x=>x.getBoundingClientRect().right),badge.getBoundingClientRect().left)<=choice.getBoundingClientRect().left+1;
     })};
   });
  });
 },{examples,children,actual});
 for(let i=0;i<3;i++)for(const group of measurements[i]){
  assert.equal(group.cols,(group.long?[2,1,1]:[4,2,1])[i],JSON.stringify(group));
  assert(group.noClip && group.markClear,JSON.stringify(group));
  assert(group.gaps.every(g=>g>=.85 && g<=1.20),JSON.stringify(group));
  assert(group.starts.every(s=>JSON.stringify(s)===JSON.stringify(group.starts[0])),JSON.stringify(group));
 }
 await page.locator('#screen').evaluate(e=>e.style.width='390px');
 if(process.env.EXAM_AUTO_CHOICE_SCREENSHOT) await page.locator('#screen > section').last().screenshot({path:process.env.EXAM_AUTO_CHOICE_SCREENSHOT});
 await page.emulateMedia({media:'print'});
 const ordinary=await page.pdf({format:'A4',printBackground:true});assert(ordinary.subarray(0,4).toString()==='%PDF');
 const expectedRows=process.env.EXAM_AUTO_CHOICE_ROWS ? Number(process.env.EXAM_AUTO_CHOICE_ROWS) : 5;
 assert.equal(await page.locator('#print-area .exam-blank-choice-options').count(),expectedRows);
 await page.emulateMedia({media:'screen'});
 const booklet=await page.evaluate(async()=>{
  const frame=await PrintBooklet.prepare(document.querySelector('#print-area'),{answerLeft:false,pageNumbers:true});
  const rows=[...frame.contentDocument.querySelectorAll('.pagedjs_page .exam-blank-choice-options')];
  return rows.map(g=>({count:g.children.length,cols:frame.contentWindow.getComputedStyle(g).gridTemplateColumns.split(' ').length,
   starts:[...g.children].map(x=>Math.round((x.getBoundingClientRect().x-g.getBoundingClientRect().x)*100)/100),clip:g.scrollWidth>g.clientWidth+1}));
 });
 assert.equal(booklet.length,expectedRows);assert(booklet.every(g=>g.count===4&&g.cols>=2&&!g.clip&&JSON.stringify(g.starts)===JSON.stringify(booklet[0].starts)),JSON.stringify(booklet));
 console.log('PASS auto choice rows: actual width 4/2/1 columns, shared positions, no clipping, screen/ordinary/PagedJS');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
