-- 独立した冊子の試験時間。対象を照合し、既存の別値は上書きしない。
WITH targets(id, year, schedule) AS (VALUES
  (64, 2017, '前期'),
  (1069, 2017, '後期'),
  (61, 2018, '前期'),
  (60, 2019, '前期'),
  (1067, 2019, '後期'),
  (59, 2020, '前期')
), checked AS (
  SELECT e.id FROM exams e JOIN targets t
    ON e.id=t.id AND e.year=t.year AND e.schedule=t.schedule
  JOIN universities u ON u.id=e.university_id
  JOIN university_print_durations ud ON ud.university_id=u.id
  LEFT JOIN exam_print_durations ed ON ed.exam_id=e.id
  WHERE u.id=2 AND u.name='埼玉医科' AND ud.minutes=70
    AND (ed.minutes IS NULL OR ed.minutes=80)
)
INSERT INTO exam_print_durations(exam_id,minutes)
SELECT id,80 FROM checked WHERE (SELECT count(*) FROM checked)=6
ON CONFLICT(exam_id) DO NOTHING;
