import Markup from "../assets/js/markup.js";

type EditUser = { role: string } | null;
type Row = {
  id: number;
  problem_text: string | null;
  answer_text: string | null;
  commentary_text: string | null;
};
type Range = {type: string; start: number; end: number};
type Mirror = "answer_text" | "commentary_text";
type Part = {id: string; label: string; text: string; revision: string; range?: Range; mirror?: Mirror; blocked?: boolean};
const normalized = (s: string) => s.replace(/\r\n?/g,"\n").trim();
const KNOWN = new Set(["リード文","本文","問題","設問","解答","解説","全訳","編集注"]);

function snapshot(row: Row) {
  const raw = row.problem_text ?? "";
  const ranges: Range[] = Markup.sectionRanges(raw);
  const structure = ranges.map(r => r.type).join("\n");
  const parts: Part[] = ranges.flatMap((r, index) => {
    if (!KNOWN.has(r.type)) return [];
    const text = raw.slice(r.start, r.end).trim();
    const mirror = ranges.filter(x => x.type === r.type).length === 1
      ? r.type === "解答" ? "answer_text" : r.type === "解説" ? "commentary_text" : undefined
      : undefined;
    const separate = mirror ? row[mirror] : null;
    // When the embedded section is empty, the viewer displays the dedicated field.
    const value = normalized(text || separate || "");
    return [{
      id: "section-" + index, label: r.type, text: value, range: r, mirror,
      blocked: Boolean(text && separate?.trim() && normalized(separate) !== normalized(text)),
      revision: JSON.stringify([row.id,structure,index,text,separate]),
    }];
  });
  for (const [label, mirror] of [["解答","answer_text"],["解説","commentary_text"]] as const) {
    if (ranges.some(r => r.type === label)) continue;
    parts.push({id:mirror,label,mirror,text:normalized(row[mirror] ?? ""),revision:JSON.stringify([row.id,structure,mirror,row[mirror]])});
  }
  return {raw,structure,parts};
}
function publicPart({id,label,text,revision,blocked}:Part) { return {id,label,text,revision,blocked}; }
function json(data: unknown, status = 200) {
  return Response.json(data, {status,headers:{"Cache-Control":"private, no-store"}});
}

export async function inlineQuestionEdit(request: Request, db: D1Database,
  user: EditUser, examId: number, questionNumber: number,
  refresh: () => Promise<unknown> = async () => {}) {
  if (!user) return json({error:"ログインが必要です。"},401);
  if (user.role !== "admin") return json({error:"管理者のみ編集できます。"},403);
  if (!Number.isSafeInteger(examId) || examId < 1 || !Number.isSafeInteger(questionNumber) || questionNumber < 1) {
    return json({error:"大問が見つかりません。"},404);
  }
  const load = () => db.prepare(`SELECT id, problem_text, answer_text, commentary_text
    FROM questions WHERE exam_id = ? AND question_number = ?`).bind(examId,questionNumber).first<Row>();
  if (request.method === "GET") {
    const row = await load();
    return row ? json({parts:snapshot(row).parts.map(publicPart)}) : json({error:"大問が見つかりません。"},404);
  }
  if (request.method !== "POST") return json({error:"操作が無効です。"},405);
  if (request.headers.get("Origin") !== new URL(request.url).origin ||
      !/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") ?? "")) {
    return json({error:"同じExam画面から保存してください。"},403);
  }
  if (Number(request.headers.get("Content-Length")) > 300000) return json({error:"入力が長すぎます。"},413);
  let body: {id?:unknown; revision?:unknown; text?:unknown};
  try {
    const raw = await request.text();
    if (raw.length > 300000) return json({error:"入力が長すぎます。"},413);
    body = JSON.parse(raw);
  } catch { return json({error:"入力を読み込めません。"},400); }
  if (!body || typeof body.id !== "string" || body.id.length > 30 || typeof body.revision !== "string" ||
      typeof body.text !== "string" || body.text.length > 100000) return json({error:"入力が無効です。"},400);
  const text = normalized(body.text);
  // Structural section changes stay in the original editor.
  if (Markup.sectionRanges(text).some((r:Range) => r.start !== 0)) {
    return json({error:"新しい欄の見出しは入力できません。欄内の内容だけを編集してください。"},400);
  }
  const warnings: Array<{tag:string; offset:number}> = [];
  Markup.normalizeTags(text,warnings);
  if (warnings.length) {
    const warning = warnings[0];
    const line = text.slice(0,warning.offset).split("\n").length;
    return json({error:line + "行目の [" + warning.tag + "] の属性・位置・閉じタグを確認してください。"},400);
  }
  for (let attempt=0; attempt<4; attempt++) {
    const row = await load();
    if (!row) return json({error:"大問が見つかりません。"},404);
    const state = snapshot(row);
    const part = state.parts.find(p => p.id === body.id);
    if (!part || part.revision !== body.revision) return json({error:"この欄は先に更新されました。入力は下書きに残っています。"},409);
    if (part.blocked) return json({error:"本文内と専用欄に異なる内容があります。従来の編集ページで確認してください。"},409);
    if (part.text === text) return json({part:publicPart(part)});
    const next = {...row};
    if (part.range) {
      const {start,end} = part.range;
      const prior = state.raw.slice(start,end);
      const newline = state.raw.includes("\r\n") ? "\r\n" : "\n";
      const leading = prior.match(/^\s*/)?.[0] ?? "";
      const trailing = prior.trim() ? (prior.match(/\s*$/)?.[0] ?? "") : (end < state.raw.length ? newline : "");
      const prefix = state.raw.slice(0,start);
      const padding = prefix && !prefix.endsWith("\n") && text ? newline : "";
      next.problem_text = prefix + padding + leading + text.replace(/\n/g,newline) + trailing + state.raw.slice(end);
      if (snapshot(next).structure !== state.structure) return json({error:"欄をまたぐタグや見出しは保存できません。"},400);
    }
    if (part.mirror) next[part.mirror] = text;
    // Compare all source columns atomically. A change to another section is safe:
    // reload and splice into the fresh source; the requested section revision stays the same.
    const result = await db.prepare(`UPDATE questions SET problem_text = ?, answer_text = ?,
      commentary_text = ?, updated_at = datetime('now')
      WHERE id = ? AND exam_id = ? AND question_number = ? AND problem_text IS ?
      AND answer_text IS ? AND commentary_text IS ?`).bind(next.problem_text,next.answer_text,next.commentary_text,
        row.id,examId,questionNumber,row.problem_text,row.answer_text,row.commentary_text).run();
    if (result.meta.changes === 1) {
      try { await refresh(); } catch { /* Save succeeded; the derived index can be rebuilt. */ }
      const saved = snapshot(next).parts.find(p => p.id === part.id)!;
      return json({part:publicPart(saved)});
    }
  }
  return json({error:"更新が重なりました。下書きを残したまま再確認してください。"},409);
}
