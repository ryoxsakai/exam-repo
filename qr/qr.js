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
  const readings = Object.freeze({
    '久留米':'くるめ', '兵庫医科':'ひょうごいか', '北里':'きたさと', '国際医療福祉':'こくさいいりょうふくし',
    '埼玉医科':'さいたまいか', '大阪医科薬科':'おおさかいかやっか', '岩手医科':'いわていか', '川崎医科':'かわさきいか',
    '帝京':'ていきょう', '愛知医科':'あいちいか', '慶應義塾':'けいおうぎじゅく', '日本':'にほん',
    '日本医科':'にほんいか', '昭和医科':'しょうわいか', '杏林':'きょうりん', '東京医科':'とうきょういか',
    '東京女子医科':'とうきょうじょしいか', '東京慈恵会医科':'とうきょうじけいかいいか',
    '東北医科薬科':'とうほくいかやっか', '東海':'とうかい',
    '東邦':'とうほう', '獨協医科':'どっきょういか', '産業医科':'さんぎょういか', '福岡':'ふくおか',
    '聖マリアンナ医科':'せいまりあんないか', '自治医科':'じちいか', '藤田医科':'ふじたいか', '近畿':'きんき',
    '金沢医科':'かなざわいか', '関西医科':'かんさいいか', '順天堂':'じゅんてんどう'
  });
  const kanaRows = [
    ['あ','あいうえお'],['か','かきくけこがぎぐげご'],['さ','さしすせそざじずぜぞ'],
    ['た','たちつてとだぢづでど'],['な','なにぬねの'],['は','はひふへほばびぶべぼぱぴぷぺぽ'],
    ['ま','まみむめも'],['や','やゆよ'],['ら','らりるれろ'],['わ','わをん']
  ];
  const kanaFor = name => kanaRows.find(([,letters]) => letters.includes(readings[name]?.[0]))?.[0];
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
  const current = {index:0, rows:[], selectedButton:null, qrRow:null, qrEdition:null};
  const identityOf = (r) => [r.year,schools[r.university_name],schedules[r.schedule]].join(':');
  const displaySchedule = r => globalThis.ExamScheduleDisplay?.label(r.university_name, r.year, r.schedule) ?? r.schedule;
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

  function updateQr() {
    const {qrRow: row, qrEdition: edition} = current;
    if (!row || !edition) return;
    const two = edition === 'M' && ui('guide-layout').querySelector('input:checked').value === 'M2';
    ui('code-detail').textContent = row.year + '年度 ／ ' + displaySchedule(row) + ' ／ ' +
      editions[edition] + (two ? '（2面）' : '');
    ui('matrix').replaceChildren(drawQr(qrText(row, two ? 'M2' : edition)));
    ui('code-hint').textContent = two ? 'Macの「印刷ステーション」0.13.6以降で読み取ってください。' :
      'Macの「印刷ステーション」で読み取ってください。';
  }

  function showQr(row, trigger) {
    const edition = document.querySelector('input[name=edition]:checked').value;
    current.qrRow = row;
    current.qrEdition = edition;
    current.selectedButton = trigger;
    ui('guide-layout').hidden = edition !== 'M';
    ui('guide-layout').querySelector('input[value="M"]').checked = true;
    ui('code-title').textContent = row.university_name;
    updateQr();
    ui('code').showModal();
  }

  function select(index, userAction = false) {
    if (!years[index]) return;
    if (userAction && current.index === index) return;
    current.index = index;
    [...ui('years').children].forEach((button,i) => {
      if (i === index) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    });
    try { localStorage.setItem(storeKey,String(years[index])); } catch {}
    const yearRows = current.rows.filter(r => r.year === years[index]).sort((a,b) =>
      collator.compare(readings[a.university_name] || a.university_name,readings[b.university_name] || b.university_name) ||
      dateOrder.indexOf(a.schedule)-dateOrder.indexOf(b.schedule));
    renderYear(yearRows);
    if (userAction) window.scrollTo({top:0,behavior:'instant'});
  }

  function renderYear(rows) {
    const toc=ui('kana'), list=ui('school-list');
    toc.replaceChildren(); list.replaceChildren();
    toc.hidden = !rows.length;
    if (!rows.length) {
      list.append(make('p','status','この年度の対応日程はありません。'));
      return;
    }
    const groups = [...kanaRows.map(([key])=>key),'他'];
    const byGroup = new Map();
    const dateCount = new Map();
    for (const row of rows) {
      const key = kanaFor(row.university_name) || '他';
      if (!byGroup.has(key)) byGroup.set(key,[]);
      byGroup.get(key).push(row);
      dateCount.set(row.university_name,(dateCount.get(row.university_name)||0)+1);
    }
    for (const key of groups) {
      const items = byGroup.get(key);
      if (!items) continue;
      const group=make('section','kana-group'); group.id='kana-group-'+key;
      const heading=make('h2','kana-title',key); heading.id='kana-title-'+key;
      group.setAttribute('aria-labelledby',heading.id);
      const grid=make('div','exam-grid');
      for (const row of items) {
        const b=make('button','exam'); b.type='button';
        const visibleSchedule = displaySchedule(row);
        b.setAttribute('aria-label',row.university_name+' '+visibleSchedule);
        b.append(make('span','exam-name',row.university_name));
        if (visibleSchedule !== row.schedule || dateCount.get(row.university_name)>1 || /^\d日目$/.test(row.schedule)) b.append(make('span','exam-day',visibleSchedule));
        b.addEventListener('click',()=>showQr(row,b));
        grid.append(b);
      }
      group.append(heading,grid); list.append(group);
      const button=make('button','',key);
      button.type='button';
      button.setAttribute('aria-label',key==='他' ? 'その他の大学へ' : key+'行へ');
      button.setAttribute('aria-controls',group.id);
      button.addEventListener('click',()=>{
        toc.querySelector('[aria-current]')?.removeAttribute('aria-current');
        button.setAttribute('aria-current','location');
        group.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      });
      toc.append(button);
    }
  }

  function build(rows) {
    current.rows=rows;
    const nav=ui('years'); nav.replaceChildren();
    years.forEach((year,index)=>{
      const b=make('button','',year);
      b.type='button'; b.setAttribute('aria-label',year+'年度');
      b.addEventListener('click',()=>select(index,true));
      nav.append(b);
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

  ui('retry').addEventListener('click',load);
  ui('guide-layout').addEventListener('change', updateQr);
  ui('code').addEventListener('close',() => {
    current.qrRow = current.qrEdition = null;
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
