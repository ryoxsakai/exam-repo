import { safeRefreshUniversityIndex, type UniversityIndexEnv } from "./university-index";

export const translationChoiceCategory = "英訳選択";
const tohoExamIds = [55, 56, 53, 9, 1018];
const tasks = new WeakMap<object, Promise<void>>();

// One bounded, idempotent correction for the five reviewed Toho questions.
export function migrateTranslationChoices(env: UniversityIndexEnv): Promise<void> {
  const current = tasks.get(env.DB);
  if (current) return current;
  const task = (async () => {
    const ids = tohoExamIds.map(() => "?").join(",");
    const { results } = await env.DB.prepare(`
      SELECT q.id, q.exam_id, q.category, q.problem_text, e.university_id
      FROM questions q JOIN exams e ON e.id = q.exam_id
      JOIN universities u ON u.id = e.university_id
      WHERE q.exam_id IN (${ids}) AND q.question_number = 6
        AND u.name = '東邦' AND e.schedule = '前期' AND q.category IN ('英作文','長文')
    `).bind(...tohoExamIds).all<{id:number; exam_id:number; category:string; problem_text:string; university_id:number}>();
    const reviewed = (results || []).filter(row => {
      if (typeof row.problem_text !== "string") return false;
      const lead = row.problem_text.match(/^\s*\{\{リード文\}\}\s*([\s\S]*?)(?:\n\s*\{\{(?:本文|設問|問題)\}\}|$)/)?.[1] || "";
      return /英訳(?:した場合|する場合)/.test(lead) && /最も適切な英文/.test(lead) && /(?:一つ|1つ)選べ/.test(lead);
    });
    if (!reviewed.length) return;
    const updated = await env.DB.batch(reviewed.map(row => env.DB.prepare(
      "UPDATE questions SET category = ?, updated_at = datetime('now') WHERE id = ? AND exam_id = ? AND question_number = 6 AND category = ? AND problem_text = ?"
    ).bind(translationChoiceCategory, row.id, row.exam_id, row.category, row.problem_text)));
    const schools = new Set(reviewed.filter((_, i) => Number(updated[i]?.meta?.changes) > 0).map(row => row.university_id));
    for (const id of schools) await safeRefreshUniversityIndex(env, id);
  })().catch(error => { tasks.delete(env.DB); throw error; });
  tasks.set(env.DB, task);
  return task;
}

export function isReviewedTranslationChoiceExam(id: unknown): boolean {
  return tohoExamIds.includes(Number(id));
}
