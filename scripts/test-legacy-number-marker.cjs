const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
for (const path of ['assets/js/markup.js', 'assets/js/markup-20261109marker.js']) {
 const ctx = {window:{}}; vm.runInNewContext(fs.readFileSync(path, 'utf8'), ctx);
 const render = s => ctx.window.Markup.render(s).html;
 const modern = path === 'assets/js/markup.js';
 const label = n => modern ? '<span class="gothic-text">'+n.replace(/^1$/,'１')+'</span>' : n;
 for (const input of ['~~1~~__governing__', '~~12~~ __volume__']) {
  const html = render(input);
  const n = input.match(/^~~(\d+)~~/)[1];
  assert.ok(html.includes('<sub class="underline-marker">'+label(n)+'</sub><u>'));
  assert.doesNotMatch(html, /wavy-underline/);
 }
 assert.ok(render('~~1~~==word==').includes('<sub class="underline-marker">'+label('1')+'</sub><span class="double-underline">word'));
 assert.ok(render('~~1~~~~word~~').includes('<sub class="underline-marker">'+label('1')+'</sub><span class="wavy-underline">word'));
 assert.match(render('~~1~~ alone'), /<span class="wavy-underline">1<\/span>/);
 assert.match(render('~~word~~__next__'), /<span class="wavy-underline">word<\/span><u>next/);
 assert.match(render('(1)__word__'), /<sub class="underline-marker">/);
}
console.log('PASS: legacy numeric markers, underline variants, standalone waves and existing markers');
