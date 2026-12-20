const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const read = path => fs.readFileSync(path, "utf8");
const makeCtx = () => vm.createContext({ window: {}, UI: {}, Store: { getFavCollapsed: () => ({}) }, document: { addEventListener() {} } });
function loadEntry(ctx, page) {
  assert.match(read(page), /exam-schedule-display\.js\?v=exam-stage-labels-20261220/);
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
const qr = makeCtx();
loadEntry(qr, "qr/index.html");
assert.match(read("qr/index.html"), /exam-schedule-display\.js[^]*?qr\.js\?v=exam-stage-labels-20261220/);
vm.runInContext(read("qr/qr.js").split("  ui('retry').addEventListener")[0]
  + 'globalThis.qrTest = { displaySchedule, qrText, parseRows }; })();', qr);
function row(university_name, year, schedule, id = 977) {
  return Object.freeze({ university_name, year, schedule, id });
}
for (const [input, visible] of [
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
console.log("Exam stage labels: viewer/print/QR text, scope, stable IDs and QR codes passed.");
