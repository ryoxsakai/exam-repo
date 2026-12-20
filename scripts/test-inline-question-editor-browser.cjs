const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../panel/node_modules/playwright');
const {DatabaseSync}=require('node:sqlite');
const {inlineQuestionEdit}=require('../worker/inline-question-edit.ts');
const root=path.resolve(__dirname,'..');
const origin='https://exam.lrnr.jp', exam={id:5,year:2026,schedule:'前期',university_name:'福岡'};
const problem='{{リード文}}\n次の英文を読みなさい。\n{{本文}}\nTest text.\n{{設問}}\n'+('Choice?\n\n'.repeat(35))+'{{解答}}\nA\n{{解説}}\nExplanation.';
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
        if (pathname==='/api/upload') {
          assert.equal(role,'admin');
          assert.equal(request.method(),'POST');
          assert.equal(request.headers()['content-type'],'image/png');
          return route.fulfill({status:201,json:{path:'/api/image/img/123-sample.png'}});
        }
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
      const select = (start,end=start)=>page.locator('#exam-inline-text').evaluate((el,range)=>{
        el.focus(); el.setSelectionRange(...range);
      },[start,end]);
      const layout = ()=>page.evaluate(()=>{
        const shell=document.querySelector('#exam-modal>.modal'), close=shell.querySelector('[data-close]');
        const box=el=>Object.fromEntries(['x','y','width','height'].map(k=>[k,el.getBoundingClientRect()[k]]));
        return [shell,close,document.querySelector('#exam-inline-tab')].map(box);
      });
      await page.locator('#exam-modal>.modal').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      const readBox=await layout();
      const priorScroll=await page.locator('#exam-modal-body').evaluate(el=>{el.scrollTop=160;return el.scrollTop;});
      await page.locator(width===375?'#exam-inline-open':'#exam-inline-tab').click();
      await page.waitForFunction(()=>document.querySelector('#exam-inline-text').value==='Test text.');
      assert.deepEqual(await layout(),readBox);
      const toolbar=page.locator('#exam-inline-tools');
      assert(await toolbar.evaluate(el=>el.scrollWidth>el.clientWidth));
      assert.equal(await toolbar.locator('button').count(),await page.evaluate(()=>ExamMarkupToolbar.definitions.length+1));
      assert.equal(await toolbar.getByRole('button',{name:'下線',exact:true}).count(),1);
      await select(5,9);
      const underline=toolbar.getByRole('button',{name:'下線',exact:true});
      if(width===375) await underline.tap(); else await underline.click();
      assert.equal(await page.locator('#exam-inline-text').inputValue(),'Test [underlined]text[/underlined].');
      await page.locator('#exam-inline-preview').click();
      assert.equal(await page.locator('#exam-inline-render u').textContent(),'text');
      assert.deepEqual(await layout(), readBox);
      await page.locator('#exam-inline-preview').click();
      await select(5);
      const mark=toolbar.getByRole('button',{name:'マーク番号',exact:true});
      await mark.focus(); await page.keyboard.press('Enter');
      assert.equal(await page.locator('#exam-inline-text').inputValue(),'Test [mark label="1" /][underlined]text[/underlined].');
      assert.equal(await page.locator('#exam-inline-text').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'1');
      const chooserWaiting=page.waitForEvent('filechooser');
      await toolbar.getByRole('button',{name:'画像を選ぶ',exact:true}).click();
      const chooser=await chooserWaiting;
      await chooser.setFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from([1,2,3])});
      await page.waitForFunction(()=>document.querySelector('#exam-inline-text').value.includes('/api/image/img/123-sample.png'));
      assert(await toolbar.evaluate(el=>el.scrollLeft>0));
      await page.locator('#exam-inline-text').fill('Test [underlined]text[/underlined].');
      await page.locator('#exam-inline-read').click();
      assert.deepEqual(await layout(),readBox);
      assert.equal(await page.locator('#exam-modal-body').evaluate(el=>el.scrollTop),priorScroll);
      await page.locator('#exam-inline-tab').click();
      await page.waitForFunction(()=>document.querySelector('#exam-inline-text').value.includes('[underlined]'));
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
    console.log('Inline editor browser: actual viewer entry, admin-only controls, preview and save, stable dialog bounds, shared scrolling toolbar, selection/touch/keyboard, image insertion, and retained conflict drafts passed.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
