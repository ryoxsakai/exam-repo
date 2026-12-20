/* Display labels only: keep stored schedules, exam IDs and QR keys unchanged. */
(function () {
  "use strict";
  const ranges = Object.freeze({ "日本": 2017, "自治医科": 2022 });
  // Only years whose general first-stage schedule is verified to have one
  // intake. Absence of a later Exam record is not evidence of this.
  const singleIntake = Object.freeze({
    "久留米": [[2008, 2018]],
    "東北医科薬科": [[2016, 2026]],
    "杏林": [[2020, 2026]],
    "国際医療福祉": [[2017, 2026]],
    "東京医科": [[2020, 2026]],
    "日本医科": [[2000, 2016]],
    "獨協医科": [[2021, 2023]],
    "藤田医科": [[2026, 2026]],
    "聖マリアンナ医科": [[2001, 2020]],
    "東京女子医科": [[2020, 2026]],
    "産業医科": [[2023, 2024]],
    "金沢医科": [[2006, 2017]],
    "関西医科": [[2010, 2013]],
    "東邦": [[2014, 2024]],
    "福岡": [[2020, 2020], [2023, 2026]],
    "昭和医科": [[1998, 2003]],
    "北里": [[2020, 2021], [2023, 2026]],
    "岩手医科": [[2017, 2017], [2020, 2026]],
    "川崎医科": [[2020, 2026]],
    "愛知医科": [[2019, 2026]],
    "慶應義塾": [[2021, 2026]],
    "東京慈恵会医科": [[2020, 2026]],
    "自治医科": [[2020, 2020]],
  });
  function label(university, year, schedule) {
    const firstYear = Object.hasOwn(ranges, university) ? ranges[university] : null;
    const y = Number(year);
    if (schedule === "前期" && Number.isInteger(y) &&
        Object.hasOwn(singleIntake, university) &&
        singleIntake[university].some(([from, through]) => y >= from && y <= through)) return "問題";
    if (firstYear === null || !Number.isInteger(y) || y < firstYear || y > 2026) return schedule;
    if (schedule === "1日目") return "1次";
    if (schedule === "2日目") return "2次";
    return schedule;
  }
  globalThis.ExamScheduleDisplay = Object.freeze({ label });
}());
