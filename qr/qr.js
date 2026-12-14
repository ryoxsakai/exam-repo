(() => {
  'use strict';
  // Keep these fixed ASCII identifiers in sync with the Mac app's EXAM1 table.
  // Different admission schedules must never alias one another.
  const schools = Object.freeze({
    '久留米':'KURUME', '兵庫医科':'HYOGO', '北里':'KITASATO', '国際医療福祉':'IUHW',
    '埼玉医科':'SAITAMA', '大阪医科薬科':'OMPU', '岩手医科':'IWATE', '川崎医科':'KAWASAKI',
    '帝京':'TEIKYO', '愛知医科':'AICHI', '慶應義塾':'KEIO', '日本':'NIHON',
    '日本医科':'NMS', '昭和医科':'SHOWA', '杏林':'KYORIN', '東京医科':'TOKYO-MED',
    '東京女子医科':'TWMU', '東京慈恵会医科':'JIKEI', '東北医科薬科':'TOHOKU-MPU', '東海':'TOKAI',
    '東邦':'TOHO', '獨協医科':'DOKKYO', '産業医科':'UOEH', '福岡':'FUKUOKA',
    '聖マリアンナ医科':'MARIANNA', '自治医科':'JICHI', '藤田医科':'FUJITA', '近畿':'KINDAI',
    '金沢医科':'KANAZAWA', '関西医科':'KANSAI', '順天堂':'JUNTENDO'
  });
  const schedules = Object.freeze({'1日目':'D1', '2日目':'D2', '前期':'EARLY', '後期':'LATE', '一般':'GENERAL'});
  const dateOrder = ['前期','1日目','2日目','一般','後期'];
  const editions = Object.freeze({Q:'問題冊子', M:'指導用マニュアル'});
  const years = [2026,2025,2024,2023,2022,2021,2020];
  const collator = new Intl.Collator('ja', {numeric:true});
  const ui = id => document.getElementById(id);
  const make = (tag, cls, content) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content != null) el.textContent = content;
    return el;
  };
  const storeKey = 'exam.qr.year.v1';
  const current = {index:0, selectedButton:null, scrollTimer:0};
  const identityOf = (r) => [r.year,schools[r.university_name],schedules[r.schedule]].join(':');
  const qrText = (r, edition) => 'EXAM1:' + identityOf(r) + ':' + edition;

  function parseRows(data) {
    if (!Array.isArray(data.exams)) throw new Error('invalid catalogue');
    const rows = data.exams.filter(r => r && years.includes(r.year) &&
      Object.hasOwn(schools,r.university_name) && Object.hasOwn(schedules,r.schedule));
    const counts = new Map();
    for (const row of rows) counts.set(identityOf(row), (counts.get(identityOf(row)) || 0) + 1);
    return rows.filter(r => counts.get(identityOf(r)) === 1);
  }

  function drawQr(payload) {
    const code = qrcode(0, 'M');
    code.addData(payload, 'Alphanumeric');
    code.make();
    const ns = 'http://www.w3.org/2000/svg', n = code.getModuleCount(), size = n + 8;
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
    svg.setAttribute('width',String(size));
    svg.setAttribute('height',String(size));
    svg.setAttribute('role','img');
    svg.setAttribute('aria-label','読み取り用QRコード');
    svg.setAttribute('shape-rendering','crispEdges');
    svg.dataset.payload = payload;
    const background = document.createElementNS(ns,'rect');
    background.setAttribute('width',String(size));
    background.setAttribute('height',String(size));
    background.setAttribute('fill','#fff');
    const dark = document.createElementNS(ns,'path');
    const path = [];
    for (let y=0; y<n; y++) {
      for (let x=0; x<n; x++) {
        if (code.isDark(y,x)) path.push('M' + (x+4) + ',' + (y+4) + 'h1v1h-1z');
      }
    }
    dark.setAttribute('fill','#000');
    dark.setAttribute('d',path.join(''));
    svg.append(background,dark);
    return svg;
  }

  function showQr(row, trigger) {
    const edition = document.querySelector('input[name=edition]:checked').value;
    ui('code-title').textContent = row.university_name;
    ui('code-detail').textContent = row.year + '年度 ／ ' + row.schedule + ' ／ ' + editions[edition];
    ui('matrix').replaceChildren(drawQr(qrText(row, edition)));
    current.selectedButton = trigger;
    ui('code').showModal();
  }

  function select(index, scroll = true) {
    if (!years[index]) return;
    current.index = index;
    clearTimeout(current.scrollTimer);
    [...ui('years').children].forEach((button,i) => {
      if (i === index) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    });
    [...ui('carousel').children].forEach((panel,i) => {
      panel.inert = i !== index;
      panel.setAttribute('aria-hidden',String(i !== index));
    });
    try { localStorage.setItem(storeKey,String(years[index])); } catch {}
    const tabs = ui('years'), btn = tabs.children[index];
    if (btn.offsetLeft < tabs.scrollLeft || btn.offsetLeft + btn.offsetWidth > tabs.scrollLeft + tabs.clientWidth) {
      tabs.scrollLeft = Math.max(0, btn.offsetLeft - (tabs.clientWidth-btn.offsetWidth)/2);
    }
    const carousel = ui('carousel');
    // Share the current panel height so a shorter year has no trailing empty area.
    carousel.style.height = carousel.children[index].offsetHeight + 'px';
    if (scroll) carousel.scrollLeft = index * carousel.clientWidth;
  }

  function build(rows) {
    const nav = ui('years'), carousel = ui('carousel');
    nav.replaceChildren(); carousel.replaceChildren();
    years.forEach((year,index) => {
      const b = make('button','',year);
      b.type = 'button'; b.setAttribute('aria-label',year + '年度');
      b.addEventListener('click',() => select(index));
      nav.append(b);
      const panel = make('section','year-page');
      panel.setAttribute('aria-label',year + '年度');
      const yearRows = rows.filter(r => r.year === year).sort((a,b) =>
        collator.compare(a.university_name,b.university_name) || dateOrder.indexOf(a.schedule)-dateOrder.indexOf(b.schedule));
      const hasOtherDate = new Set(yearRows.filter((r,j,ys) =>
        ys.some((s,k) => j !== k && s.university_name === r.university_name)).map(r=>r.university_name));
      const grid = make('div','exam-grid');
      for (const row of yearRows) {
        const b = make('button','exam');
        b.type = 'button';
        b.setAttribute('aria-label',row.university_name + ' ' + row.schedule);
        b.append(make('span','exam-name',row.university_name));
        if (hasOtherDate.has(row.university_name) || /^\d日目$/.test(row.schedule)) b.append(make('span','exam-day',row.schedule));
        b.addEventListener('click',() => showQr(row,b));
        grid.append(b);
      }
      if (yearRows.length) panel.append(grid);
      else panel.append(make('p','status','この年度の対応日程はありません。'));
      carousel.append(panel);
    });
    let saved;
    try { saved=Number(localStorage.getItem(storeKey)); } catch {}
    ui('catalog').hidden=false;
    select(Math.max(0,years.indexOf(saved)));
  }

  async function load() {
    ui('catalog').hidden = true;
    ui('recover').hidden = true;
    ui('status').hidden = false;
    ui('status').textContent = '試験一覧を読み込んでいます…';
    try {
      if (typeof qrcode !== 'function') throw new Error('generator unavailable');
      const res = await fetch('/api/exams', {credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(12000)});
      if ([401,403].includes(res.status)) {
        ui('status').textContent='許可されたGoogleアカウントでExamにログインしてください。';
        ui('recover').hidden=false;
        ui('sign-in').hidden=false;
        ui('retry').hidden=true;
        return;
      }
      if (!res.ok) throw new Error('catalogue response ' + res.status);
      const rows = parseRows(await res.json());
      if (!rows.length) throw new Error('no supported schedules');
      build(rows);
      ui('status').hidden=true;
    } catch {
      ui('status').textContent='試験一覧を読み込めませんでした。接続を確認して、もう一度お試しください。';
      ui('recover').hidden=false;
      ui('sign-in').hidden=true;
      ui('retry').hidden=false;
    }
  }

  const carousel = ui('carousel');
  carousel.addEventListener('scroll',() => {
    clearTimeout(current.scrollTimer);
    current.scrollTimer = setTimeout(() => {
      const i = Math.round(carousel.scrollLeft / carousel.clientWidth);
      if (i !== current.index && years[i]) select(i,false);
    },100);
  },{passive:true});
  window.addEventListener('resize',() => {
    if (!ui('catalog').hidden) select(current.index);
  });
  ui('retry').addEventListener('click',load);
  ui('code').addEventListener('close',() => {
    ui('matrix').replaceChildren();
    current.selectedButton?.focus({preventScroll:true});
  });
  ui('code').addEventListener('click',e => {
    if (e.target !== ui('code')) return;
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
  });
  load();
})();
