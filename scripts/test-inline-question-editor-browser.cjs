const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
const {DatabaseSync}=require('node:sqlite');
const {inlineQuestionEdit}=require('../worker/inline-question-edit.ts');
const root=path.resolve(__dirname,'..');
const origin='https://exam.lrnr.jp', exam={id:5,year:2026,schedule:'前期',university_name:'福岡'};
const problem='{{リード文}}\n次の英文を読みなさい。\n{{本文}}\nTest text.\n{{設問}}\nChoice?\n{{解答}}\nA\n{{解説}}\nExplanation.';
const sql = new DatabaseSync(':memory:');
sql.exec('CREATE TABLE questions(id INTEGER PRIMARY KEY,exam_id INTEGER,question_number INTEGER,problem_text TEXT,answer_text TEXT,commentary_text TEXT,updated_at TEXT,category TEXT,label TEXT)');
sql.prepare("INSERT INTO questions VALUES(7,5,1,?,?,?,NULL,'長文','')").run(problem,'A','Explanation.');
const db={prepare(query){return {bind(...args){return {
  async first(){return sql.prepare(query).get(...args)||null;},
  async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}};}
};}};}};
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.PANEL_CHROMIUM?{executablePath:process.env.PANEL_CHROMIUM}:{})});
  try {
    const configured = async (role,width) => {
      const page=await browser.newPage({viewport:{width,height:750},isMobile:width<500,hasTouch:width<500});
      const user={uid:role,role,email:role+'@example.test'};
      const errors=[]; page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',async route=>{
        const request=route.request(),u=new URL(request.url());
        if (u.origin!==origin) return route.abort();
        const pathname=u.pathname;
        if (pathname==='/api/auth/status') return route.fulfill({json:{mode:'required',user}});
        if (pathname==='/api/exams/5') return route.fulfill({json:{exam:{...exam,questions:sql.prepare('SELECT * FROM questions').all()}}});
        if (pathname.endsWith('/inline-edit')) {
          const args={method:request.method(),headers:request.headers()};
          if(args.method==='POST'){args.body=request.postData();args.headers.origin=origin;}
          const r=await inlineQuestionEdit(new Request(request.url(),args),db,user,5,1);
          return route.fulfill({status:r.status,contentType:'application/json',body:await r.text()});
        }
        if (pathname.startsWith('/api/')) return route.fulfill({json:{universities:[],rows:[],exams:[],favorites:[],sets:[],years:[],schedules:[],categories:[]}});
        const f=path.resolve(root,pathname==='/'?'index.html':pathname.slice(1));
        return fs.existsSync(f) ? route.fulfill({path:f}) : route.fulfill({status:404,body:''});
      });
      await page.goto(origin);
      await page.waitForFunction(()=>typeof Markup==='object' && typeof ExamInlineEditor==='object');
      await page.evaluate(()=>window.dispatchEvent(new CustomEvent('exam:webmcp-open-question',{detail:{examId:5,questionNumber:1}})));
      await page.locator('#exam-modal-body').getByText(/Test text/).waitFor();
      return {page,errors};
    };
    for (const role of ['viewer','editor']) {
      const {page,errors}=await configured(role,1024);
      assert.equal(await page.locator('#exam-inline-open').isVisible(),false);
      assert.equal(await page.locator('#exam-inline-tabs').isVisible(),false);
      assert.deepEqual(errors,[]);await page.close();
    }
    for (const width of [1024,375]) {
      sql.prepare('UPDATE questions SET problem_text=?').run(problem);
      const {page,errors}=await configured('admin',width);
      await page.locator(width===375?'#exam-inline-open':'#exam-inline-tab').click();
      await page.waitForFunction(()=>document.querySelector('#exam-inline-text').value==='Test text.');
      await page.locator('#exam-inline-text').fill('Test [underlined]text[/underlined].');
      await page.locator('#exam-inline-preview').click();
      assert.equal(await page.locator('#exam-inline-render u').textContent(),'text');
      if(width===375) {
        for (const id of ['exam-inline-panel','exam-inline-save']) {
          const box=await page.locator('#'+id).boundingBox();
          assert(box.x>=0 && box.x+box.width<=width+1);
        }
        assert.equal(await page.locator('#exam-inline-text').evaluate(el=>getComputedStyle(el).fontSize),'16px');
      }
      await page.locator('#exam-inline-save').click();
      await page.getByText('保存しました。',{exact:true}).waitFor();
      await page.locator('#exam-inline-read').click();
      await page.locator('#exam-modal-body u').waitFor();
      assert.equal(await page.locator('#exam-modal-body u').textContent(),'text');
      await page.locator('#exam-inline-open').click();
      await page.waitForFunction(()=>document.querySelector('#exam-inline-text').value.includes('[underlined]'));
      await page.locator('#exam-inline-text').fill('My unsaved draft');
      sql.prepare("UPDATE questions SET problem_text=replace(problem_text,'Test [underlined]text[/underlined].','Changed by Dot')").run();
      await page.locator('#exam-inline-save').click();
      await page.getByText(/先に更新されました/).waitFor();
      assert.equal(await page.locator('#exam-inline-text').inputValue(),'My unsaved draft');
      await page.locator('#exam-inline-reload').click();
      await page.getByText('保存されている最新の内容').waitFor();
      assert.match(await page.locator('#exam-inline-latest-text').textContent(),/Changed by Dot/);
      assert.equal(await page.locator('#exam-inline-text').inputValue(),'My unsaved draft');
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('Inline editor browser: actual viewer entry, admin-only controls, preview and save, mobile geometry, and retained conflict drafts passed.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
