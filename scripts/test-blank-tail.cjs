const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = join(__dirname, '..');
const read = file => readFileSync(join(root, file), 'utf8');
const index = read('index.html');
const js = read(index.match(/src="(assets\/js\/markup[^"?]*\.js)/)[1]);
const css = read(index.match(/href="(assets\/css\/main[^"?]*\.css)/)[1]);
assert.equal(js, read('assets/js/markup.js'));
assert.equal(css, read('assets/css/main.css'));
const ctx = {window: {}};
vm.runInNewContext(js, ctx);
const render = text => ctx.window.Markup.render(text).html;
const sample = '次の質問の答え（解答番号[[42]]〜[[47]]）として最も適当なものを選べ。';
assert.match(render(sample), /<span class="blank-with-tail"><span class="blank-badge">47<\/span><span class="blank-close">）<\/span><\/span>/);
for (const source of ['The answer is [[39]].', 'The answer is [[39]] .', '[blank mode="bracket"]6[/blank], next', '[mark label="3" /] [blank mode="bracket"]6[/blank]。','([[12]]).']) {
  assert.match(render(source), /class="blank-with-tail"/, source);
}
assert.doesNotMatch(render('The answer is [[39]] next'), /class="blank-with-tail"/);
assert.doesNotMatch(render('[[=A=]]'), /class="blank-with-tail"/);
console.log('PASS blank tails: legacy and tagged blanks, punctuation, paired marks, dedicated paragraph blanks');
if (process.env.BLANK_TEST_BROWSER_ROOT) (async () => {
  const modules = process.env.BLANK_TEST_BROWSER_ROOT;
  const fromModules = require('node:module').createRequire(join(modules, '..', 'package.json'));
  const puppeteer = fromModules('puppeteer-core');
  const mod = fromModules('@sparticuz/chromium');
  const chromium = mod.default ?? mod;
  const browser = await puppeteer.launch({executablePath:await chromium.executablePath(), args:chromium.args, headless:true});
  try {
    const page = await browser.newPage();
    const english = render('Lead words bring the blank near the end [[39]].');
    const actual = '<div class="sample jp">'+render(sample)+'</div><div class="sample en">'+english+'</div>';
    const markup = '<style>'+css+' .fixture {font-size:18px} .sample { margin:15px 0 } .sample .blk.indent{ text-indent:0 }</style><div id="print-area" class="print-out"><div class="print-part print-part-q"><div class="exam-doc print-doc fixture">'+actual+'</div></div></div>';
    await page.setContent(markup);
    await page.addStyleTag({content:'#print-area{display:block}'});
    function metrics(doc) {
      return [...doc.querySelectorAll('.blank-with-tail')].map(n => {
        const box = n.querySelector('.blank-badge').getBoundingClientRect();
        const sibling = n.querySelector('.blank-close') ?? n.lastChild;
        const range = doc.createRange(); range.selectNode(sibling);
        const tail = range.getBoundingClientRect();
        return {end:box.right, start:tail.left, overlapY:tail.top<box.bottom && box.top<tail.bottom, boxWidth:box.width};
      });
    }
    for (const media of ['screen','print']) {
      await page.emulateMediaType(media);
      for (const width of [500,345,210,120]) {
        await page.evaluate(w=>document.querySelector('.fixture').style.width=w+'px',width);
        const m=await page.evaluate(fn=>(new Function('doc', 'return ('+fn+')(doc)'))(document), metrics.toString());
        assert.ok(m.length===2 && m.every(t=>t.boxWidth>10 && t.overlapY && t.start>=t.end-.1), JSON.stringify({media,width,m}));
        assert.ok(m[0].start>m[0].end+1, JSON.stringify(m));
      }
    }
    await page.evaluate(()=>document.querySelector('.fixture').style.width='345px');
    await page.pdf({path:'/tmp/exam-blank-tail-normal.pdf',format:'A4'});
    const server = require('node:http').createServer((req,res)=>{
      const files = {
        '/': ['text/html',markup.replace('<style>'+css,'<link rel="stylesheet" href="/layout.css"><style>#print-area{display:block}')],
        '/layout.css': ['text/css', css],
        '/assets/js/print-booklet.js': ['text/javascript',read('assets/js/print-booklet.js')],
        '/assets/vendor/pagedjs/paged.min.js': ['text/javascript',read('assets/vendor/pagedjs/paged.min.js')]
      };
      if (!files[req.url]) {res.writeHead(404).end();return;}
      res.writeHead(200,{'Content-Type':files[req.url][0]}).end(files[req.url][1]);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    let pagedMetrics;
    try {
      await page.emulateMediaType('screen');
      await page.goto('http://127.0.0.1:'+server.address().port);
      await page.addScriptTag({url:'/assets/js/print-booklet.js'});
      await page.evaluate(()=>document.querySelector('.fixture').style.width='260px');
      pagedMetrics = await page.evaluate(async fn=>{
        const frame=await PrintBooklet.prepare(document.getElementById('print-area'),{pageNumbers:true});
        if (!frame.contentDocument.querySelector('.pagedjs_page')) throw Error('Expected booklet pages');
        return (new Function('doc','return ('+fn+')(doc)'))(frame.contentDocument);
      },metrics.toString());
    } finally { server.close(); }
    assert.ok(pagedMetrics.length===2 && pagedMetrics.every(t=>t.boxWidth>10 && t.overlapY && t.start>=t.end-.1),JSON.stringify(pagedMetrics));
    console.log('PASS browser screen and print at four widths; Paged.js booklet pagination preserves same-line punctuation');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
