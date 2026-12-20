const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const read = path => fs.readFileSync(path, "utf8");
const makeCtx = () => vm.createContext({ window: {}, UI: {}, Store: { getFavCollapsed: () => ({}) }, document: { addEventListener() {} } });
function loadEntry(ctx, page) {
  assert.match(read(page), /exam-schedule-display\.js\?v=single-intake-labels-r2-20261220/);
  vm.runInContext(read("assets/js/exam-schedule-display.js"), ctx);
}
const viewer = makeCtx();
loadEntry(viewer, "index.html");
assert.match(read("index.html"), /exam-schedule-display\.js[^]*?viewer\.js\?v=exam-stage-labels-20261220/);
const viewerSource = read("assets/js/viewer.js");
function viewerFunction(name) {
  const fn = viewerSource.match(new RegExp("^  function " + name + "\\([^]*?^  }", "m"));
  assert.ok(fn, "viewer function " + name);
  return fn[0];
}
vm.runInContext(["displaySchedule", "displayExamSchedule", "printExamLabel"].map(viewerFunction).join("\n")
  + "\nglobalThis.examViewerTest = { displayExamSchedule, printExamLabel };", viewer);
function fakeNode() {
  return {
    children: [], attrs: {}, events: {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute(key, value) { this.attrs[key] = value; },
    addEventListener(key, fn) { this.events[key] = fn; },
    querySelector() { return { value: "Q" }; },
    showModal() { this.open = true; },
  };
}
const qr = makeCtx();
const ids = new Map();
qr.document = {
  getElementById(id) {
    if (!ids.has(id)) ids.set(id, fakeNode());
    return ids.get(id);
  },
  createElement: fakeNode,
  querySelector() { return { value: "Q" }; },
};
loadEntry(qr, "qr/index.html");
assert.match(read("qr/index.html"), /exam-schedule-display\.js[^]*?qr\.js\?v=single-intake-labels-20261220/);
vm.runInContext(read("qr/qr.js").split("  ui('retry').addEventListener")[0]
  + 'globalThis.qrTest = { displaySchedule, qrText, parseRows, renderYear }; drawQr = value => value; })();', qr);
function row(university_name, year, schedule, id = 977) {
  return Object.freeze({ university_name, year, schedule, id });
}
for (const [input, visible] of [
  [row("久留米", 2007, "前期"), "前期"],
  [row("久留米", 2008, "前期"), "問題"],
  [row("久留米", 2017, "前期"), "問題"],
  [row("久留米", 2018, "前期"), "問題"],
  [row("久留米", 2019, "前期"), "前期"],
  [row("久留米", 2024, "前期"), "前期"],
  [row("東北医科薬科", 2015, "前期"), "前期"],
  [row("東北医科薬科", 2016, "前期"), "問題"],
  [row("東北医科薬科", 2020, "前期"), "問題"],
  [row("杏林", 2019, "前期"), "前期"],
  [row("杏林", 2020, "前期"), "問題"],
  [row("杏林", 2026, "前期"), "問題"],
  [row("東北医科薬科", 2021, "前期"), "問題"],
  [row("東北医科薬科", "2026", "前期"), "問題"],
  [row("東北医科薬科", 2026, "後期"), "後期"],
  [row("東北医科薬科", 2027, "前期"), "前期"],
  [row("国際医療福祉", 2017, "前期"), "問題"],
  [row("国際医療福祉", 2026, "前期"), "問題"],
  [row("獨協医科", 2021, "前期"), "問題"],
  [row("獨協医科", 2023, "前期"), "問題"],
  [row("獨協医科", 2024, "前期"), "前期"],
  [row("獨協医科", 2024, "後期"), "後期"],
  [row("国際医療福祉", 2026, "一般"), "一般"],
  [row("東京医科", 2019, "前期"), "前期"],
  [row("東京医科", 2020, "前期"), "問題"],
  [row("東京医科", 2020, "推薦"), "推薦"],
  [row("日本医科", 2000, "前期"), "問題"],
  [row("日本医科", 2016, "前期"), "問題"],
  [row("日本医科", 2017, "前期"), "前期"],
  [row("日本医科", 2017, "後期"), "後期"],
  [row("藤田医科", 2025, "前期"), "前期"],
  [row("藤田医科", 2026, "前期"), "問題"],
  [row("藤田医科", 2027, "前期"), "前期"],
  [row("聖マリアンナ医科", 2001, "前期"), "問題"],
  [row("聖マリアンナ医科", 2020, "前期"), "問題"],
  [row("聖マリアンナ医科", 2021, "前期"), "前期"],
  [row("聖マリアンナ医科", 2022, "前期"), "前期"],
  [row("東京女子医科", 2019, "前期"), "前期"],
  [row("東京女子医科", 2020, "前期"), "問題"],
  [row("東京女子医科", 2021, "前期"), "問題"],
  [row("東京女子医科", 2026, "前期"), "問題"],
  [row("産業医科", 2022, "前期"), "前期"],
  [row("産業医科", 2023, "前期"), "問題"],
  [row("産業医科", 2024, "前期"), "問題"],
  [row("産業医科", 2025, "前期"), "前期"],
  [row("関西医科", 2010, "前期"), "問題"],
  [row("関西医科", 2013, "前期"), "問題"],
  [row("関西医科", 2014, "前期"), "前期"],
  [row("東邦", 2013, "前期"), "前期"],
  [row("東邦", 2014, "前期"), "問題"],
  [row("東邦", 2015, "前期"), "問題"],
  [row("東邦", 2024, "前期"), "問題"],
  [row("東邦", 2025, "前期"), "前期"],
  [row("東邦", 2026, "前期"), "前期"],
  [row("順天堂", 2026, "前期"), "前期"],
  [row("金沢医科", 2005, "前期"), "前期"],
  [row("金沢医科", 2006, "前期"), "問題"],
  [row("金沢医科", 2017, "前期"), "問題"],
  [row("金沢医科", 2018, "前期"), "前期"],
  [row("福岡", 2019, "前期"), "前期"],
  [row("福岡", 2020, "前期"), "問題"],
  [row("福岡", 2021, "前期"), "前期"],
  [row("福岡", 2022, "前期"), "前期"],
  [row("福岡", 2023, "前期"), "問題"],
  [row("福岡", 2026, "前期"), "問題"],
  [row("昭和医科", 1997, "前期"), "前期"],
  [row("昭和医科", 1998, "前期"), "問題"],
  [row("昭和医科", 2003, "前期"), "問題"],
  [row("昭和医科", 2004, "前期"), "前期"],
  [row("昭和医科", 2026, "後期"), "後期"],
  [row("北里", 2020, "前期"), "問題"],
  [row("北里", 2021, "前期"), "問題"],
  [row("北里", 2022, "前期"), "前期"],
  [row("北里", 2023, "前期"), "問題"],
  [row("北里", 2024, "前期"), "問題"],
  [row("北里", 2025, "前期"), "問題"],
  [row("北里", 2026, "前期"), "問題"],
  [row("岩手医科", 2017, "前期"), "問題"],
  [row("岩手医科", 2018, "前期"), "前期"],
  [row("岩手医科", 2019, "前期"), "前期"],
  [row("岩手医科", 2020, "前期"), "問題"],
  [row("岩手医科", 2026, "前期"), "問題"],
  [row("川崎医科", 2019, "前期"), "前期"],
  [row("川崎医科", 2020, "前期"), "問題"],
  [row("川崎医科", 2026, "前期"), "問題"],
  [row("愛知医科", 2018, "前期"), "前期"],
  [row("愛知医科", 2019, "前期"), "問題"],
  [row("愛知医科", 2020, "一般"), "一般"],
  [row("愛知医科", 2026, "前期"), "問題"],
  [row("慶應義塾", 2020, "前期"), "前期"],
  [row("慶應義塾", 2021, "前期"), "問題"],
  [row("慶應義塾", 2026, "前期"), "問題"],
  [row("東京慈恵会医科", 2019, "前期"), "前期"],
  [row("東京慈恵会医科", 2020, "前期"), "問題"],
  [row("東京慈恵会医科", 2026, "前期"), "問題"],
  [row("自治医科", 2019, "前期"), "前期"],
  [row("自治医科", 2020, "前期"), "問題"],
  [row("自治医科", 2021, "前期"), "前期"],
  [row("日本", 2017, "1日目"), "1次"],
  [row("日本", 2021, "2日目"), "2次"],
  [row("日本", 2026, "1日目"), "1次"],
  [row("日本", "2026", "2日目"), "2次"],
  [row("日本", 2016, "前期"), "前期"],
  [row("日本", 2027, "1日目"), "1日目"],
  [row("自治医科", 2022, "1日目"), "1次"],
  [row("自治医科", 2026, "2日目"), "2次"],
  [row("自治医科", 2021, "前期"), "前期"],
  [row("自治医科", 2021, "1日目"), "1日目"],
  [row("日本医科", 2026, "1日目"), "1日目"],
  [row("帝京", 2026, "2日目"), "2日目"],
]) {
  assert.equal(viewer.examViewerTest.displayExamSchedule(input), visible);
  assert.equal(viewer.examViewerTest.printExamLabel(input), [input.year, input.university_name, visible].join(" "));
  assert.equal(qr.qrTest.displaySchedule(input), visible);
}
const exams = [
  row("日本", 2026, "1日目", 977), row("日本", 2026, "2日目", 978),
  row("自治医科", 2026, "1日目", 979), row("自治医科", 2026, "2日目", 980),
  row("自治医科", 2021, "前期", 658),
];
assert.deepEqual(qr.qrTest.parseRows({ exams }).map(exam => exam.id), exams.map(exam => exam.id));
assert.deepEqual(exams.map(exam => qr.qrTest.qrText(exam, "Q")), [
  "EXAM1:2026:NIHON:D1:Q", "EXAM1:2026:NIHON:D2:Q",
  "EXAM1:2026:JICHI:D1:Q", "EXAM1:2026:JICHI:D2:Q",
  "EXAM1:2021:JICHI:EARLY:Q",
]);
assert.equal(qr.qrTest.qrText(exams[3], "M"), "EXAM1:2026:JICHI:D2:M");
const front = row("東北医科薬科", 2026, "前期", 1091);
qr.qrTest.renderYear([front]);
const button = ids.get("school-list").children[0].children[1].children[0];
assert.equal(button.attrs["aria-label"], "東北医科薬科 問題");
assert.equal(button.children[1].textContent, "問題");
button.events.click();
assert.equal(ids.get("code-detail").textContent, "2026年度 ／ 問題 ／ 問題冊子");
assert.equal(ids.get("matrix").children[0], "EXAM1:2026:TOHOKU-MPU:EARLY:Q");
assert.equal(qr.qrTest.qrText(front, "M"), "EXAM1:2026:TOHOKU-MPU:EARLY:M");
console.log("Exam stage labels: viewer/print/QR text, scope, stable IDs and QR codes passed.");
