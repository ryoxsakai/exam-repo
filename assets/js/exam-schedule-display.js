/* Display labels only: keep stored schedules, exam IDs and QR keys unchanged. */
(function () {
  "use strict";
  const ranges = Object.freeze({ "日本": 2017, "自治医科": 2022 });
  function label(university, year, schedule) {
    const firstYear = Object.hasOwn(ranges, university) ? ranges[university] : null;
    const y = Number(year);
    if (firstYear === null || !Number.isInteger(y) || y < firstYear || y > 2026) return schedule;
    if (schedule === "1日目") return "1次";
    if (schedule === "2日目") return "2次";
    return schedule;
  }
  globalThis.ExamScheduleDisplay = Object.freeze({ label });
}());
