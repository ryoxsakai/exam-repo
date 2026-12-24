// Original exam PDF locators and page maps. This is separate from textual passage
// citations ([source]) and from the canonical question, answer and print columns.
// No remote URL is fetched by this module, and no PDF bytes/credentials are stored.
export const SOURCE_PROVIDER_KINDS = ["public_url", "onedrive", "google_drive", "private_r2"] as const;
export const SOURCE_DOCUMENT_ROLES = ["questions", "answers", "commentary", "translation", "combined", "other"] as const;
const DOCUMENT_RANGE_ROLES = ["question", "answer", "commentary", "translation", "other"] as const;

type Provider = typeof SOURCE_PROVIDER_KINDS[number];
type DocumentRole = typeof SOURCE_DOCUMENT_ROLES[number];
type RangeRole = typeof DOCUMENT_RANGE_ROLES[number];
type ExamIdentity = { exam_id: number; university_name: string; year: number; schedule: string };
type PageRange = { question_number: number; role: RangeRole; start_page: number; end_page: number };
type SourceRecord = ExamIdentity & {
  source_id: string; provider: Provider; locator: string; document_role: DocumentRole;
  title: string; page_count: number | null; page_ranges: PageRange[];
  verification_note: string; verified_at: string; revision: number;
  verification_kind: "reviewed_public_pdf" | "caller_confirmed";
};

export const EXAM_SOURCE_SCHEMA = `CREATE TABLE IF NOT EXISTS exam_original_sources (
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  university_name TEXT NOT NULL,
  year INTEGER NOT NULL,
  schedule TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('public_url','onedrive','google_drive','private_r2')),
  locator TEXT NOT NULL,
  document_role TEXT NOT NULL CHECK (document_role IN ('questions','answers','commentary','translation','combined','other')),
  title TEXT NOT NULL,
  page_count INTEGER CHECK (page_count IS NULL OR page_count BETWEEN 1 AND 2000),
  page_ranges TEXT NOT NULL,
  verification_note TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  PRIMARY KEY(exam_id, source_id)
)`;

function positiveInt(value: unknown, name: string, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer from 1 to ${max}`);
  }
  return value;
}
function stringValue(value: unknown, name: string, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error(`${name} must be a nonempty string of at most ${max} characters without control characters`);
  }
  return value.trim();
}
function isIdentity(a: ExamIdentity, b: ExamIdentity) {
  return a.exam_id === b.exam_id && a.university_name === b.university_name && a.year === b.year && a.schedule === b.schedule;
}
async function exactExam(db: D1Database, args: Record<string, unknown>, requireTuple = false): Promise<ExamIdentity> {
  const hasId = args.exam_id !== undefined;
  const hasTuple = ["university_name", "year", "schedule"].some(k => args[k] !== undefined);
  if (!hasId && !hasTuple) throw new Error("Provide exam_id or exact university_name, year and schedule");
  if (requireTuple && (!hasId || !hasTuple)) throw new Error("Registration requires exam_id, university_name, year and schedule");
  const identity = hasTuple ? {
    university_name: stringValue(args.university_name, "university_name", 200),
    year: positiveInt(args.year, "year", 3000),
    schedule: stringValue(args.schedule, "schedule", 200)
  } : null;
  const row = hasId ? await db.prepare(`SELECT e.id AS exam_id, u.name AS university_name, e.year, e.schedule
    FROM exams e JOIN universities u ON u.id=e.university_id WHERE e.id=? AND u.hidden=0`)
    .bind(positiveInt(args.exam_id, "exam_id")).first<ExamIdentity>() :
    await db.prepare(`SELECT e.id AS exam_id, u.name AS university_name, e.year, e.schedule
    FROM exams e JOIN universities u ON u.id=e.university_id WHERE u.name=? AND e.year=? AND e.schedule=? AND u.hidden=0`)
    .bind(identity!.university_name, identity!.year, identity!.schedule).first<ExamIdentity>();
  if (!row) throw new Error("Exact exam not found; use list_exams to verify year and schedule");
  if (identity && (row.university_name !== identity.university_name || row.year !== identity.year || row.schedule !== identity.schedule)) {
    throw new Error("exam_id and exact university_name/year/schedule do not match");
  }
  return row;
}

function provider(value: unknown): Provider {
  if (!SOURCE_PROVIDER_KINDS.includes(value as Provider)) throw new Error("Unsupported source provider");
  return value as Provider;
}

export function validateSourceLocator(kind: Provider, value: unknown) {
  const s = stringValue(value, "locator", 2048);
  if (kind === "public_url") {
    let url: URL;
    try { url = new URL(s); } catch { throw new Error("Public source must be a valid HTTPS URL"); }
    // Return only known public URLs, not share links, temporary download tokens,
    // credentialed URLs, or private hosts. No server-side fetching occurs.
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) || /^\d+(?:\.\d+)+$/.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example|onion)$/i.test(url.hostname) ||
      /(?:^|\.)(?:onedrive\.live\.com|1drv\.ms|sharepoint\.com|drive\.google\.com|docs\.google\.com|googleusercontent\.com|r2\.dev|r2\.cloudflarestorage\.com)$/i.test(url.hostname) ||
      /[\s\\]/.test(s) || [...url.searchParams.keys()].some(k => /token|auth|secret|credential|signature|key|shared|signed|access|session|^sig$|^x-amz-/i.test(k))) {
      throw new Error("Public source must be an unauthenticated HTTPS link without credentials, private cloud share links, fragments or signed query parameters");
    }
    return url.href;
  }
  // Private locators are opaque provider identifiers, never web/shared URLs.
  if (kind === "onedrive" && /^[A-Za-z0-9_.!~-]{1,200}:[A-Za-z0-9_.!~-]{1,200}$/.test(s)) return s;
  if (kind === "google_drive" && /^[A-Za-z0-9_-]{10,256}$/.test(s)) return s;
  if (kind === "private_r2" && /^originals\/[A-Za-z0-9][A-Za-z0-9._/-]{0,500}$/.test(s) &&
      s.split("/").every(part => part && part !== "." && part !== "..")) return s;
  throw new Error("Private source requires an opaque OneDrive driveId:itemId, Google Drive fileId, or private R2 originals/ object key; URLs and file-system paths are not accepted");
}

function documentRole(value: unknown): DocumentRole {
  if (!SOURCE_DOCUMENT_ROLES.includes(value as DocumentRole)) throw new Error("Invalid document_role");
  return value as DocumentRole;
}

function validatePageRanges(value: unknown, pageCount: number | null, validQuestions: Set<number>, docRole: DocumentRole): PageRange[] {
  if (!Array.isArray(value) || value.length > 300) throw new Error("page_ranges must be an array of at most 300 verified ranges");
  if (value.length && pageCount === null) throw new Error("Verified page_count is required for page_ranges");
  const seen = new Set<string>();
  const docToRange: Partial<Record<DocumentRole, RangeRole>> = { questions: "question", answers: "answer", commentary: "commentary", translation: "translation" };
  return value.map((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`Invalid page_ranges[${i}]`);
    const q = raw as Record<string, unknown>;
    if (Object.keys(q).some(k => !["question_number", "role", "start_page", "end_page"].includes(k))) throw new Error("Unknown page range property");
    const question_number = positiveInt(q.question_number, "question_number");
    if (!validQuestions.has(question_number)) throw new Error("Page range question_number is not registered for the exact exam");
    if (!DOCUMENT_RANGE_ROLES.includes(q.role as RangeRole)) throw new Error("Invalid page range role");
    const role = q.role as RangeRole;
    if (docToRange[docRole] && role !== docToRange[docRole]) throw new Error("Page range role conflicts with document_role");
    const start_page = positiveInt(q.start_page, "start_page", pageCount ?? 2000);
    const end_page = positiveInt(q.end_page, "end_page", pageCount ?? 2000);
    if (end_page < start_page) throw new Error("end_page must not be before start_page");
    const key = `${question_number}/${role}/${start_page}/${end_page}`;
    if (seen.has(key)) throw new Error("Duplicate page range");
    seen.add(key);
    return { question_number, role, start_page, end_page };
  }).sort((a, b) => a.question_number - b.question_number || a.start_page - b.start_page || a.end_page - b.end_page || a.role.localeCompare(b.role));
}

// Public initial records verified during the 2026-12-24 Exam audit. Do not
// treat different IDs, years or sittings as interchangeable. A registered D1
// revision may supersede the built-in record with the same source_id.
const kitasato = { exam_id: 251, university_name: "北里", year: 2024, schedule: "前期" } as const;
const PUBLIC_CATALOG: SourceRecord[] = [
  { ...kitasato, source_id: "akahon-kitasato-2024-0126-questions", provider: "public_url",
    locator: "https://akahon.net/public/uploads/Document/QuestionAnswer/kitasato-u/kit_2024_0126_eng_q.pdf",
    document_role: "questions", title: "2024年度 北里大学医学部 一般選抜英語 問題（1月26日）", page_count: 17,
    page_ranges: [{ question_number: 1, role: "question", start_page: 2, end_page: 7 }],
    verified_at: "2026-12-24", verification_kind: "reviewed_public_pdf",
    verification_note: "北里大学の過去問題ページが案内する教学社の赤本オンライン2024年度医学部一般選抜英語。PDF表紙後のページ2〜7（冊子1〜6頁）で大問Ⅰの本文・注・設問を画像確認。大問Ⅱ以降のページ位置は未検証。",
    revision: 0 },
  { ...kitasato, source_id: "akahon-kitasato-2024-0126-answers", provider: "public_url",
    locator: "https://akahon.net/public/uploads/Document/QuestionAnswer/kitasato-u/kit_2024_0126_eng_a.pdf",
    document_role: "answers", title: "2024年度 北里大学医学部 一般選抜英語 解答（1月26日）", page_count: 1,
    page_ranges: [1, 2, 3, 4, 5, 6, 7].map(question_number => ({ question_number, role: "answer", start_page: 1, end_page: 1 })),
    verified_at: "2026-12-24", verification_kind: "reviewed_public_pdf",
    verification_note: "同じ教学社掲載版の解答PDF1頁に大問Ⅰ〜Ⅶの解答欄を画像確認（大学公式解答表そのものとは区別）。",
    revision: 0 }
];

type StoredSource = Omit<SourceRecord, "verification_kind" | "page_ranges"> & { page_ranges: string };

async function questionNumbers(db: D1Database, examId: number) {
  const rows = await db.prepare("SELECT question_number FROM questions WHERE exam_id=?").bind(examId).all<{ question_number: number }>();
  return new Set(rows.results.map(x => x.question_number));
}

function storedSource(row: StoredSource, exam: ExamIdentity, validQuestions: Set<number>): SourceRecord | null {
  if (!isIdentity(row, exam)) return null;
  try {
    const page_count = row.page_count === null ? null : positiveInt(row.page_count, "page_count", 2000);
    const kind = provider(row.provider), docRole = documentRole(row.document_role);
    // Ignore any old spans whose questions have subsequently been deleted.
    // Never return a page map targeting a different exam or a deleted major.
    const raw = JSON.parse(row.page_ranges);
    const page_ranges = validatePageRanges(raw.filter((x: PageRange) => validQuestions.has(x.question_number)), page_count, validQuestions, docRole);
    return { ...row, locator: validateSourceLocator(kind, row.locator), page_count, page_ranges, verification_kind: "caller_confirmed" };
  } catch { return null; }
}

function presentSource(source: SourceRecord, question?: number) {
  const page_ranges = source.page_ranges.filter(p => question === undefined || p.question_number === question);
  const open = source.provider === "public_url"
    ? { status: "public_link", url: source.locator, page_urls: page_ranges.map(p => ({ ...p, url: source.locator + "#page=" + p.start_page })) }
    : { status: source.provider === "private_r2" ? "provider_not_configured" : "requires_authorized_connector", provider: source.provider,
        locator: source.locator,
        detail: source.provider === "private_r2"
          ? "Private originals bucket retrieval is not configured. Do not use the public image bucket or expose this key."
          : "Use the owner's connected provider to retrieve only this exact file. Access has not been verified by Exam; do not infer public sharing." };
  const { locator: _locator, ...metadata } = source;
  return { ...metadata, page_ranges, page_mapping_status: page_ranges.length ? "verified_ranges" : "not_mapped",
    open, link_access_checked_at_read: false };
}

// MCP dispatcher additionally requires exams:write on both registry tools,
// including this read, so source metadata is never shown to read-only clients.
export async function getExamSource(db: D1Database, args: Record<string, unknown>) {
  const exam = await exactExam(db, args);
  const question = args.question_number === undefined ? undefined : positiveInt(args.question_number, "question_number");
  const validQuestions = await questionNumbers(db, exam.exam_id);
  if (question !== undefined && !validQuestions.has(question)) throw new Error("Question not found in the exact exam");
  await db.prepare(EXAM_SOURCE_SCHEMA).run();
  const rows = await db.prepare("SELECT * FROM exam_original_sources WHERE exam_id=? ORDER BY source_id").bind(exam.exam_id).all<StoredSource>();
  const validRows = rows.results.map(row => storedSource(row, exam, validQuestions)).filter((row): row is SourceRecord => row !== null);
  const knownIds = new Set(validRows.map(row => row.source_id));
  const seeds = PUBLIC_CATALOG.filter(row => isIdentity(row, exam) && !knownIds.has(row.source_id)).map(row => ({
    ...row, page_ranges: row.page_ranges.filter(p => validQuestions.has(p.question_number))
  }));
  const sources = [...validRows, ...seeds].map(s => presentSource(s, question));
  return {
    exam, question_number: question ?? null, sources,
    status: sources.length ? (question !== undefined && !sources.some(s => s.page_ranges.length) ? "source_known_pages_unmapped" : "registered_sources") : "no_registered_source",
    stale_or_invalid_records: rows.results.length - validRows.length,
    page_numbering: "1-based physical PDF page number, including cover pages; not printed booklet page",
    note: "Source locators and page ranges record established mappings, not a live check or proof of current provider access; never infer missing pages."
  };
}

export async function registerExamSource(db: D1Database, args: Record<string, unknown>) {
  if (args.confirm !== true) throw new Error("confirm=true is required after verifying the exact source and page mappings");
  const exam = await exactExam(db, args, true);
  const source_id = stringValue(args.source_id, "source_id", 120);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(source_id)) throw new Error("source_id must use only letters, numbers, hyphens or underscores");
  const kind = provider(args.provider), locator = validateSourceLocator(kind, args.locator), docRole = documentRole(args.document_role);
  const title = stringValue(args.title, "title", 250);
  const verification_note = stringValue(args.verification_note, "verification_note", 500);
  const page_count = args.page_count === null || args.page_count === undefined ? null : positiveInt(args.page_count, "page_count", 2000);
  const page_ranges = validatePageRanges(args.page_ranges ?? [], page_count, await questionNumbers(db, exam.exam_id), docRole);
  const expectedRevision = args.expected_revision;
  if (typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("expected_revision must be 0 for new or the exact current revision for updates");
  await db.prepare(EXAM_SOURCE_SCHEMA).run();
  const now = new Date().toISOString();
  const columns = [exam.university_name, exam.year, exam.schedule, kind, locator, docRole, title, page_count,
    JSON.stringify(page_ranges), verification_note, now];
  // Guard row updates by revision AND exact identity. Do not allow a stale row
  // from a renamed/reassigned exam to be silently superseded by its old ID.
  const write = expectedRevision === 0 ?
    db.prepare(`INSERT INTO exam_original_sources
      (exam_id, source_id, university_name, year, schedule, provider, locator, document_role, title, page_count, page_ranges, verification_note, verified_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM exams e JOIN universities u ON u.id=e.university_id WHERE e.id=? AND u.name=? AND e.year=? AND e.schedule=? AND u.hidden=0)
      ON CONFLICT(exam_id, source_id) DO NOTHING`)
      .bind(exam.exam_id, source_id, ...columns, exam.exam_id, exam.university_name, exam.year, exam.schedule) :
    db.prepare(`UPDATE exam_original_sources SET university_name=?,year=?,schedule=?,provider=?,locator=?,document_role=?,title=?,page_count=?,page_ranges=?,verification_note=?,verified_at=?,revision=revision+1
      WHERE exam_id=? AND source_id=? AND revision=? AND university_name=? AND year=? AND schedule=?
      AND EXISTS (SELECT 1 FROM exams e JOIN universities u ON u.id=e.university_id WHERE e.id=? AND u.name=? AND e.year=? AND e.schedule=? AND u.hidden=0)`)
      .bind(...columns, exam.exam_id, source_id, expectedRevision, exam.university_name, exam.year, exam.schedule, exam.exam_id, exam.university_name, exam.year, exam.schedule);
  const result = await write.run();
  if (result.meta.changes !== 1) throw new Error("Source registry changed or identity changed; re-read the exact source before editing");
  return { success: true, exam, source_id, revision: expectedRevision + 1, source: presentSource({
    ...exam, source_id, provider: kind, locator, document_role: docRole, title, page_count, page_ranges, verification_note,
    verified_at: now, revision: expectedRevision + 1, verification_kind: "caller_confirmed"
  }), note: "Stored only source metadata; no PDF moved or downloaded, and no question fields changed." };
}

const optionalExam = {
  exam_id: { type: "integer", minimum: 1 },
  university_name: { type: "string", description: "Exact registered university name; must agree with exam_id when both supplied" },
  year: { type: "integer", minimum: 1, maximum: 3000 },
  schedule: { type: "string", description: "Exact registered sitting, not a guess from filename" },
};
export const EXAM_SOURCE_TOOLS = [
  { name: "get_exam_source", title: "入試原本PDF・ページ特定", description: "管理者のみ。exam_idまたは完全一致の大学名・年度・方式で、登録確認済みの原本PDFと大問別のPDF物理ページ範囲を取得します。公開PDFはページ指定リンク、非公開PDFは認可済み接続用のファイル識別子を返します。未登録・未確認ページは推測しません。PDFの移動・公開・本文変更・アクセス確認は行いません。",
    inputSchema: { type: "object", properties: { ...optionalExam, question_number: { type: "integer", minimum: 1 } }, additionalProperties: false } },
  { name: "register_exam_source", title: "入試原本PDFの対応付け登録", description: "管理者のみ。確認済みの原本の識別子と大問ごとのPDF物理ページ範囲を保存します。原本ファイル自体や問題本文は変更しません。公開URLは認証不要な公開資料だけ。非公開資料は共有URLや認証情報ではなくProviderのファイルIDを使います。重複・競合を避けるためのexpected_revisionとconfirm=trueが必要です。",
    inputSchema: { type: "object", properties: {
      ...optionalExam, source_id: { type: "string", maxLength: 120 }, provider: { type: "string", enum: [...SOURCE_PROVIDER_KINDS] },
      locator: { type: "string", maxLength: 2048, description: "Public HTTPS URL, OneDrive driveId:itemId, Google Drive fileId, or private R2 originals/ object key (no signed links or credentials)" },
      document_role: { type: "string", enum: [...SOURCE_DOCUMENT_ROLES] }, title: { type: "string", maxLength: 250 },
      page_count: { type: "integer", minimum: 1, maximum: 2000, description: "Verified total physical PDF page count, including cover (required when specifying ranges)" },
      page_ranges: { type: "array", maxItems: 300, items: { type: "object", properties: {
        question_number: { type: "integer", minimum: 1 }, role: { type: "string", enum: [...DOCUMENT_RANGE_ROLES] },
        start_page: { type: "integer", minimum: 1 }, end_page: { type: "integer", minimum: 1 }
      }, required: ["question_number", "role", "start_page", "end_page"], additionalProperties: false } },
      verification_note: { type: "string", maxLength: 500, description: "Actual evidence of identity and checked pages; no credentials or signed links" },
      expected_revision: { type: "integer", minimum: 0, description: "0 for new source (or initial public catalog), otherwise current revision from get_exam_source" },
      confirm: { type: "boolean", description: "True only after source, exact exam identity and mapped pages are verified and registration is authorized" },
    }, required: ["exam_id", "university_name", "year", "schedule", "source_id", "provider", "locator", "document_role", "title", "verification_note", "expected_revision", "confirm"], additionalProperties: false } },
];
