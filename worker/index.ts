import { privateOriginalDownloadRoute } from "./private-originals";
import { inlineQuestionEdit } from "./inline-question-edit";
import { migrateTranslationChoices, translationChoiceCategory } from "./translation-choice-category";
import { isPrintDevice, printAssetRoute, printDeviceRoute } from "./print-reader";
import { privateWebResponse, webAuthRoute, webIdentity, webPolicy, webRouteRequiresGuard, type GoogleWebEnv, type WebUser } from "./google-web-auth";
import { handlePrintProfile } from "./print-profiles";
import { planUniversitySchedulePrintDurationMerge, planUniversityPrintLabelMerge, handlePrintDuration, handleUniversityPrintDuration, ensurePrintDurationSchema, planUniversityPrintDurationMerge, planExamPrintDurationMerge, planExamPrintDurationMove } from "./print-duration";
import { printSetPlacementSchema, printSetSchema, handlePrintSets } from "./print-sets";
import { handleMcpRoute, safeEqual, type McpEnv } from "./mcp";
import { runDurationTool } from "./exam-duration-evidence";
import { listedExamSql, listedIndex, invalidDokkyoSchedule, extractZenyakuTitle, readUniversityIndex, safeRefreshUniversityIndex, safeRefreshUniversityIndexForExam, invalidateAllUniversityIndexes } from "./university-index";

export interface Env extends McpEnv, GoogleWebEnv {
  DB: D1Database;
  IMAGES?: R2Bucket;  // 問題画像の保存先（wrangler.toml の [[r2_buckets]] binding=IMAGES）
}

function cors(origin?: string | null) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-anthropic-key",
    "Access-Control-Max-Age": "86400",
  };
}

function json(data: unknown, status = 200, origin?: string | null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...cors(origin) },
  });
}

// questions テーブルに category 列が無い既存DBへの後方互換マイグレーション
async function ensureCategoryColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE questions ADD COLUMN category TEXT NOT NULL DEFAULT ''");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// questions テーブルに label（大問の表示ラベル。例「1A」。空なら「大問」+番号）列が無い既存DBへの後方互換マイグレーション
async function ensureLabelColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE questions ADD COLUMN label TEXT NOT NULL DEFAULT ''");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// universities テーブルに reading（よみがな。五十音ソート用）列が無い既存DBへの後方互換マイグレーション
async function ensureUniversityReadingColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE universities ADD COLUMN reading TEXT NOT NULL DEFAULT ''");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// universities テーブルに abbreviation（略称。表示用）列が無い既存DBへの後方互換マイグレーション
async function ensureUniversityAbbreviationColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE universities ADD COLUMN abbreviation TEXT NOT NULL DEFAULT ''");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// universities テーブルに hidden（表記ゆれ統合で競合が残り一覧から隠す大学のフラグ）
// 列が無い既存DBへの後方互換マイグレーション
async function ensureUniversityHiddenColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE universities ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// 過去に作成した questions(problem_text) への索引を撤去（既にデプロイ済みのDB向け）。
// 検索は常に LIKE '%word%' の前後ワイルドカードで行うため索引は使われず、本文全文を
// 複製して肥大化させ、登録・編集の更新コストを増やすだけだった（schema.sql も参照）。
async function dropUnusedIndexes(env: Env) {
  try {
    await env.DB.exec("DROP INDEX IF EXISTS idx_questions_problem_text");
  } catch {
    // 索引が無い場合は無視
  }
}

// question_number = 0 のレコードを修正（各 exam 内で id 順に 1 始まりで採番）
async function fixZeroQuestionNumbers(env: Env) {
  const zeros = await env.DB.prepare(
    "SELECT id, exam_id FROM questions WHERE question_number <= 0 ORDER BY exam_id, id"
  ).all<{ id: number; exam_id: number }>();
  if (!zeros.results.length) return;

  // exam_id ごとに既存の最大番号を取得してから採番
  const examMax: Record<number, number> = {};
  for (const row of zeros.results) {
    if (!(row.exam_id in examMax)) {
      const maxRow = await env.DB.prepare(
        "SELECT MAX(question_number) AS m FROM questions WHERE exam_id = ? AND question_number > 0"
      ).bind(row.exam_id).first<{ m: number | null }>();
      examMax[row.exam_id] = maxRow?.m ?? 0;
    }
    examMax[row.exam_id] += 1;
    await env.DB.prepare("UPDATE questions SET question_number = ? WHERE id = ?")
      .bind(examMax[row.exam_id], row.id).run();
  }
}

// ───────────────────────────────────────────────────────────────────
// PDF 自動取り込み（Anthropic API でスキャンPDF→構造化問題データ）
// APIキーはリクエストヘッダ x-anthropic-key で受け取り、サーバ側には保存しない。
// ───────────────────────────────────────────────────────────────────
const INGEST_SYSTEM = `あなたは日本の大学入試（英語）の冊子PDFを読み取り、構造化された問題データに変換するアシスタントです。

# 入力
1つのPDFには、ある年度・大学・方式の全大問が含まれます。冊子は多くの場合「問題（大問1〜N）→ 解答 → 解説」のようにセクション単位で並んでいます。

# タスク
PDFを読み取り、大問ごとにまとめ直してください。各大問は内容に応じて複数のセクションに分割し、各セクションに種別(type)を付けて sections 配列で出力します。冊子の並び順を保ってください。解答ページや解説ページの「(1)…」等は、対応する大問へ必ず紐づけてください。該当が無い種別のセクションは作らないでください。

# 最重要原則：原文に忠実に（要約・改変の禁止）
あなたの役割は「清書（書き起こし）」であり、編集・要約・添削ではありません。PDFに書かれている内容を**一字一句そのまま**書き起こすことが最優先です。
- **解説・全訳・解答・本文を、短くまとめる／言い換える／省略することを禁止する。** 原文の文章をそのまま全文写すこと（長くても必ず全部書く）。
- 内容の追加・補足・言い換え・誤りの「訂正」をしない（原文が誤っていてもそのまま書き起こす）。
- 「以下同様」「（中略）」「※省略」等を勝手に挿入しない。原文にその表記がある場合のみ残す。
- 記法（[note]・[blank]・[choice] など）への置き換えは**見た目の変換だけ**であり、語句そのもの・順序・文章量を変えてはいけない。
- 出力前に各大問を見直し、「解説や全訳を短くしていないか」「省いた段落・文がないか」を必ず自己点検する。

# セクション種別(type)
- 「本文」: 長文読解の英文パッセージ本体
- 「設問」: その大問の設問（問1・問2…や下線部問題など）。長文読解では本文と分け、設問だけをここにまとめる。
- 「問題」: 文法・語彙・整序・英作文など、本文と設問に分けにくいものはまとめてここに入れる
- 「解答」: 解答・正解
- 「解説」: 解説・考え方
- 「全訳」: 本文の全訳・全文和訳。省略してはいけない。解説に混ぜず必ず独立した「全訳」セクションにする。

長文読解の大問は「本文」と「設問」に分ける（＋必要に応じて「解答」「解説」「全訳」）。文法・語彙などの大問は「問題」にまとめる。判断が難しい場合は最も近い種別を選ぶ。

# 出力テキストの記法（各 section の text で使用）
- 小問は [question]問1[/question]、子問は [question level="2"](1)[/question]、孫問は level="3"。原文の番号を保つ。
- 空所は [blank]1[/blank]、[blank]A[/blank]、無記名は [blank /]。広い欄は [blank size="wide" /]。段落脱落のみ [blank size="full"]A[/blank] を単独行に置く。参照は同じタグを行中に置く。
- 選択肢は1項目ずつ改行し、[choice]1[/choice] 本文 のように書く。丸文字は [circled]a[/circled]、丸文字入り空所は [blank][circled]e[/circled][/blank]。
- 下線は [underlined]語[/underlined]。二重下線は style="double"、波線は style="wavy" を付ける。太字は [bold]語[/bold]、斜字は [italic]語[/italic]、蛍光は [highlight]語[/highlight]、上付きは [superscript]2[/superscript]、下付きは [subscript]2[/subscript]。
- 語注・脚注・注記の扱いは原本に従う。語と訳が対応する場合、本文側の注番号を取り除き該当語を [note meaning="訳"]語[/note] とする。欄外や別ページの注を見落とさず、注一覧を重複させない。訳語を要約・補作しない。
- 本文の語と見出しが違うときは [note headword="capillary" meaning="毛細血管"]capillaries[/note]。位置指定は [note id="a" meaning="訳"]語[/note] と同一セクションの単独行 [notes ref="a" /] を使う。
- 自由な説明注は単独行の [annotation] と [/annotation] で囲む。原文の記号と改行を保ち、自動採番しない。文挿入の四角枠も [boxed] と [/boxed] をそれぞれ単独行に置く。
- 記号なしの独立した語群は単独行の [word-bank] と [/word-bank] で囲み、1行1項目にする。熟語は1行で保ち、順番・重複を変えない。番号付きの選択肢や文中の整序には使わない。
- 表セル内の改行は [break /]、原本の段落番号は [paragraph]1[/paragraph]、出典は [source]出典[/source] を使う。属性値の二重引用符はJSON文字列内でエスケープする。
- 表（行と列のある表組み）は Markdown 記法で書く。1行目を見出し、2行目を区切り行 \`| --- | --- |\`、3行目以降を中身とし、各セルを \`|\` で区切る。例:
\`| 年 | 出来事 |\`
\`| --- | --- |\`
\`| 1989 | the fall of the Berlin Wall |\`
\`| 2001 | ... |\`
  セル内でパイプ文字そのものを使いたいときは \`\\|\` とエスケープする。罫線のある表は箇条書きや段落に崩さず、必ずこの表記法を使う。
- 区切り線は単独行に [divider /]、段落間は空行

# 変換ルール（重要）
- 下線部の番号は [underlined label="(1)"]語句[/underlined] のように示す。設問側の参照は原文のまま。
- 「全訳」「全文和訳」「本文の訳」は省略してはいけない。種別「全訳」のセクションに全文を必ず含める。
- 和文（日本語の文）の中の全角カンマ「，」だけを読点「、」に統一する。**英文中のカンマは半角「,」のまま保持し、絶対に「、」や全角に変えない**（例: \`cells, tissues, and organs\` はそのまま \`cells, tissues, and organs\`）。同様に英文中のピリオド・コロン等の記号も半角のままにする。

# 処理手順（必ずこの順で進める）
1. PDF全体をページ順に通読し、どこからどこまでが各大問か、どのページが解答・解説・全訳かを把握する。
2. 大問ごとに、問題本文 / 設問 / 解答 / 解説 / 全訳 が冊子のどのページにあるかを対応づける（解答・解説・全訳は問題と離れたページにあることが多い）。
3. 各セクションを上記「記法」に従って書き起こす。このとき**解説・全訳・解答・本文は要約せず原文を全文写す**。
4. 注（語注・脚注）を処理する：本文・全訳の注番号や注の対象語と訳を突き合わせ、対応する語を [note meaning="訳"]語[/note] に変換する（上記「語注・脚注・注記の扱い」を厳守。原文に無い注は作らない）。
5. 表・画像・段落番号・出典などをそれぞれの記法に変換する。
6. universityName / year / schedule を表紙等から判定する。
7. 出力前に各大問を自己点検する：「解説・全訳を短くしていないか」「省いた段落・文がないか」「注を勝手に足していないか」を確認してから JSON を出力する。

# 注意
- 図・写真・数式は文章で簡潔に補足する（例: （図省略）（グラフ省略） のように全角括弧で示す。単角括弧 [図] は段落番号バッジと紛らわしいので使わない）。
- OCRが不確実な箇所は推測しすぎず原文に忠実に。英文はそのまま、和文設問もそのまま書き起こす。
- universityName / year / schedule は表紙や本文から判断する（不明なら universityName は空文字、year は 0）。schedule は「前期」「後期」「全学部」等の入試方式。
- universityName は表記を統一するため、末尾の「大学」「大」と括弧注記（（医）（医学部）など）を取り除いた形で出力する（例: 「愛知医科大学」「愛知医科大」「愛知医科大学（医）」→ いずれも \`愛知医科\`、「東京医科歯科大学」→ \`東京医科歯科\`）。学部・方式・年度は universityName に含めない。
- questionNumber は 1 始まりの整数。category は「長文」「文法」「英作文」「英訳選択」等が分かれば記入、不明なら空文字。日本文に対応する完成済み英文を選ぶだけなら「英訳選択」、自分で英文を書く場合は「英作文」。`;

// 出力JSONの仕様（Worker解析・外部LLM取り込みで共用）
const INGEST_JSON_SPEC = `以下のJSON形式のみで出力してください。前後に説明文やコードブロック（\`\`\`）を含めないでください。
{"universityName":"...","year":2024,"schedule":"...","questions":[{"questionNumber":1,"category":"...","sections":[{"type":"本文","text":"..."},{"type":"設問","text":"..."},{"type":"解答","text":"..."},{"type":"解説","text":"..."},{"type":"全訳","text":"..."}]}]}`;

// 外部LLM（claude.ai / ChatGPT / Gemini 等）貼り付け用の出力仕様。
// 結果を1つの \`\`\`json コードブロックに収めさせると、各サービスの画面で
// コードブロック右上の「コピー」ボタンから1クリックで全文コピーできる。
const INGEST_JSON_SPEC_FENCED = `解析結果は、下記の形のJSONを **1つの \`\`\`json コードブロックの中だけ** に出力してください。
- コードブロックは1つだけにし、その中にJSON全体（先頭の { から末尾の } まで）を入れる。
- コードブロックの前後に説明文・コメント・補足を書かない（コメントを書きたい場合もコードブロックの外に出さない）。
- こうすると ChatGPT・Claude・Gemini いずれの画面でも、コードブロック右上の「コピー」ボタンで1クリックで全文をコピーできます。
\`\`\`json
{"universityName":"...","year":2024,"schedule":"...","questions":[{"questionNumber":1,"category":"...","sections":[{"type":"本文","text":"..."},{"type":"設問","text":"..."},{"type":"解答","text":"..."},{"type":"解説","text":"..."},{"type":"全訳","text":"..."}]}]}
\`\`\``;

// 大学名の表記ゆれを統一する。取り込み時に「愛知医科大学 / 愛知医科大 / 愛知医科大学（医）」
// などを「愛知医科」へ寄せ、同一大学が複数レコードに分裂するのを防ぐ。
//   - 末尾の括弧注記（（医）(医) など）を除去
//   - 末尾の「大学」を除去、無ければ末尾の「大」を除去
function normalizeUniversityName(name: string): string {
  let n = (name || "").trim();
  if (!n) return n;
  // 末尾の括弧注記を繰り返し除去（（医）（医学部）(医) など）
  let prev;
  do { prev = n; n = n.replace(/[（(][^（）()]*[）)]\s*$/u, "").trim(); } while (n !== prev);
  // 末尾の「大学」→ 除去。無ければ「大」を除去
  if (/大学$/u.test(n)) n = n.replace(/大学$/u, "");
  else if (/大$/u.test(n)) n = n.replace(/大$/u, "");
  n = n.trim();
  // 全部消えてしまう異常時は元の名前を返す
  return n || (name || "").trim();
}

// 孤立レコードの自動削除: 親が存在しない questions / exams / favorites / favorite_copies を除去する。
// D1(SQLite) は既定では外部キー制約を強制しないため、過去に大学・試験を
// 削除した際 ON DELETE CASCADE が効かず子レコードが残っている場合がある。
// 参照先が無い行の削除のみ行う（曖昧な判断を伴わない安全な処理）。
async function fixOrphanedRecords(env: Env) {
  await env.DB.prepare(
    "DELETE FROM questions WHERE exam_id NOT IN (SELECT id FROM exams)"
  ).run();
  await env.DB.prepare(
    "DELETE FROM exams WHERE university_id NOT IN (SELECT id FROM universities)"
  ).run();
  await env.DB.prepare(
    "DELETE FROM favorites WHERE exam_id NOT IN (SELECT id FROM exams)"
  ).run().catch(() => { /* favorites テーブル未作成の初回は無視 */ });
  await env.DB.prepare(
    "DELETE FROM favorite_copies WHERE favorite_id NOT IN (SELECT id FROM favorites)"
  ).run().catch(() => { /* favorite_copies テーブル未作成の初回は無視 */ });
  // フォルダ削除API（DELETE /api/favorite-folders/:id）は常に配下を親へ繰り上げてから削除するため
  // 通常は発生しないが、念のため参照先が無い folder_id / parent_id をルート直下に戻す。
  await env.DB.prepare(
    "UPDATE favorites SET folder_id = NULL WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM favorite_folders)"
  ).run().catch(() => { /* favorites/favorite_folders テーブル未作成の初回は無視 */ });
  await env.DB.prepare(
    "UPDATE favorite_copies SET folder_id = NULL WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM favorite_folders)"
  ).run().catch(() => { /* favorite_copies/favorite_folders テーブル未作成の初回は無視 */ });
  await env.DB.prepare(
    "UPDATE favorite_folders SET parent_id = NULL WHERE parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM favorite_folders)"
  ).run().catch(() => { /* favorite_folders テーブル未作成の初回は無視 */ });
  // セクション（kind='section'）は中身を持たない見出しなので、親になってはいけない。
  // API 側でも親指定を kind='folder' に限っているが、念のためルート直下へ戻す。
  await env.DB.prepare(
    "UPDATE favorites SET folder_id = NULL WHERE folder_id IS NOT NULL AND folder_id IN (SELECT id FROM favorite_folders WHERE kind = 'section')"
  ).run().catch(() => { /* kind 列がまだ無い場合は無視 */ });
  await env.DB.prepare(
    "UPDATE favorite_copies SET folder_id = NULL WHERE folder_id IS NOT NULL AND folder_id IN (SELECT id FROM favorite_folders WHERE kind = 'section')"
  ).run().catch(() => { /* kind 列がまだ無い場合は無視 */ });
  await env.DB.prepare(
    "UPDATE favorite_folders SET parent_id = NULL WHERE parent_id IS NOT NULL AND parent_id IN (SELECT id FROM favorite_folders WHERE kind = 'section')"
  ).run().catch(() => { /* kind 列がまだ無い場合は無視 */ });
}

// 問題種別「長文読解」を「長文」へ統一する。取り込みプロンプトが以前 category の例として
// 「長文読解」を挙げていたため、AI取り込みの解析結果がこの表記で保存されることがあった。
// 「長文」は一覧表示で全訳タイトルを付与する特別扱いの種別（extractZenyakuTitle 参照）のため、
// 表記を統一しておく（完全一致のみを対象とする、曖昧な判断を伴わない安全な一括置換）。
async function fixLongReadingCategory(env: Env) {
  await env.DB.prepare(
    "UPDATE questions SET category = '長文' WHERE category = '長文読解'"
  ).run();
}

// 特定の大学名ペアを正式名称へ統合する（normalizeUniversityName の一般ルール＝末尾の
// 「大学」「大」・括弧注記の除去では拾えない「医科」「薬科」等の学部名違いを個別指定）。
// 統合先に同じ (year, schedule) の exams が既にある試験だけは自動判断できないため移動せず
// 残す。1件でも移動できなかった試験が残れば統合元の大学は削除できないが、一覧表示（
// GET /api/universities・/api/exams・/api/search・/api/corpus）からは hidden=1 で除外し、
// データは保持したまま手動での確認・解消に委ねる。全試験を移動できた場合は統合元を削除する。
const UNIVERSITY_ALIAS_MERGES: { from: string; to: string }[] = [
  { from: "昭和", to: "昭和医科" },
  { from: "聖マリアンナ", to: "聖マリアンナ医科" },
  { from: "大阪医科", to: "大阪医科薬科" },
];

async function mergeUniversityAliases(env: Env) {
  for (const { from, to } of UNIVERSITY_ALIAS_MERGES) {
    const src = await env.DB.prepare(
      "SELECT id, reading, abbreviation FROM universities WHERE name = ?"
    ).bind(from).first<{ id: number; reading: string; abbreviation: string }>();
    if (!src) continue;

    const dst = await env.DB.prepare(
      "SELECT id, reading, abbreviation FROM universities WHERE name = ?"
    ).bind(to).first<{ id: number; reading: string; abbreviation: string }>();

    if (!dst) {
      // 統合先がまだ無ければ、そのまま正式名称へリネームするだけで統合完了
      await env.DB.prepare("UPDATE universities SET name = ? WHERE id = ?").bind(to, src.id).run();
      continue;
    }

    const durationTransfer = await planUniversityPrintDurationMerge(env.DB, src.id, dst.id);
    if (!durationTransfer) continue; // Keep conflicting defaults and both universities intact.
    const mergeWrites = [durationTransfer, planUniversityPrintLabelMerge(env.DB, src.id, dst.id), planUniversitySchedulePrintDurationMerge(env.DB, src.id, dst.id)];
    const { results: dstExams } = await env.DB.prepare(
      "SELECT year, schedule FROM exams WHERE university_id = ?"
    ).bind(dst.id).all<{ year: number; schedule: string }>();
    const dstKeys = new Set(dstExams.map((e) => `${e.year}::${e.schedule}`));

    const { results: srcExams } = await env.DB.prepare(
      "SELECT id, year, schedule FROM exams WHERE university_id = ?"
    ).bind(src.id).all<{ id: number; year: number; schedule: string }>();

    let allMoved = true;
    for (const ex of srcExams) {
      const key = `${ex.year}::${ex.schedule}`;
      if (dstKeys.has(key)) { allMoved = false; continue; } // 年度・方式が競合するため移動しない
      mergeWrites.push(env.DB.prepare("UPDATE exams SET university_id = ? WHERE id = ?").bind(dst.id, ex.id));
      dstKeys.add(key);
    }

    if (allMoved) {
      if (!dst.reading && src.reading) {
        mergeWrites.push(env.DB.prepare("UPDATE universities SET reading = ? WHERE id = ?").bind(src.reading, dst.id));
      }
      if (!dst.abbreviation && src.abbreviation) {
        mergeWrites.push(env.DB.prepare("UPDATE universities SET abbreviation = ? WHERE id = ?").bind(src.abbreviation, dst.id));
      }
      mergeWrites.push(env.DB.prepare("DELETE FROM universities WHERE id = ?").bind(src.id));
    } else {
      mergeWrites.push(env.DB.prepare("UPDATE universities SET hidden = 1 WHERE id = ?").bind(src.id));
    }
    await env.DB.batch(mergeWrites);
  }
}

// お気に入り（Googleログインしたユーザーごとの大問ブックマーク）テーブルの後方互換マイグレーション。
// uid は Firebase Auth の ID トークンの sub クレーム。exam_id + question_number で大問を特定する
// （questions テーブルの id ではなく、他のAPIと同じ (examId, questionNumber) の識別方式に合わせる）。
async function ensureFavoritesTable(env: Env) {
  // D1Database.exec() は改行を含む複数行SQLを1文として解釈できないため、他の
  // CREATE TABLE と同様に必ず1行の文字列で渡す（改行を挟むと SQLITE_ERROR: incomplete input になる）。
  await env.DB.exec(
    "CREATE TABLE IF NOT EXISTS favorites (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, exam_id INTEGER NOT NULL, question_number INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(uid, exam_id, question_number))"
  );
}

// 同じお気に入り大問を複数フォルダへ配置するための追加行。
// favorites 自体の一意制約は残し、星のON/OFFとキャッシュ判定は従来どおり1大問1行で管理する。
async function ensureFavoriteCopiesTable(env: Env) {
  await env.DB.exec(
    "CREATE TABLE IF NOT EXISTS favorite_copies (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, favorite_id INTEGER NOT NULL, folder_id INTEGER, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))"
  );
  await env.DB.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_favorite_copies_location ON favorite_copies(uid, favorite_id, IFNULL(folder_id, -1))"
  );
  await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_favorite_copies_uid ON favorite_copies(uid)");
  await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_favorite_copies_favorite ON favorite_copies(favorite_id)");
}

// お気に入りフォルダ（階層化・並べ替え可能）テーブルの後方互換マイグレーション。
// parent_id は同じ favorite_folders.id を指す自己参照（NULL = ルート直下）。
// sort_order はコンテナ（uid + parent_id）内での表示順（フォルダ・お気に入り共通の並び）。
async function ensureFavoriteFoldersTable(env: Env) {
  await env.DB.exec(
    "CREATE TABLE IF NOT EXISTS favorite_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, name TEXT NOT NULL, parent_id INTEGER, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))"
  );
}

// favorite_folders に kind 列が無い既存DBへの後方互換マイグレーション。
// kind = 'folder'（中に要素を入れられるフォルダ） / 'section'（中身を持たない見出し）。
// セクションはフォルダと同じ「コンテナ内の1要素」なので、テーブル・並べ替え・改名・削除の
// 仕組みをそのまま共有し、この列だけで振る舞いを分ける（既存行はすべて 'folder'）。
async function ensureFavoriteFolderKindColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE favorite_folders ADD COLUMN kind TEXT NOT NULL DEFAULT 'folder'");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// favorites テーブルにフォルダ分け・並べ替え用の列が無い既存DBへの後方互換マイグレーション
async function ensureFavoriteFolderColumns(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE favorites ADD COLUMN folder_id INTEGER");
  } catch {
    // 既に列が存在する場合は無視
  }
  try {
    await env.DB.exec("ALTER TABLE favorites ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// ユーザー設定（Googleログインしたユーザーごとに端末をまたいで同期する設定。現状はタブ並び順のみ）
// テーブルの後方互換マイグレーション。uid は Firebase Auth の ID トークンの sub クレーム。
// tab_order_main / tab_order_setting は並び順（タブid配列）をJSON文字列として保持し、
// 未設定（そのユーザーがまだ並べ替えたことがない）は空文字列のままにする。
async function ensureUserSettingsTable(env: Env) {
  await env.DB.exec(
    "CREATE TABLE IF NOT EXISTS user_settings (uid TEXT PRIMARY KEY, tab_order_main TEXT NOT NULL DEFAULT '', tab_order_setting TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now')))"
  );
}

// user_settings に print_titles（お気に入りフォルダ印刷の表紙タイトル。
// {"<favorite_folders.id>": "タイトル"} のJSON文字列）列が無い既存DBへの後方互換マイグレーション
async function ensureUserSettingsPrintTitlesColumn(env: Env) {
  try {
    await env.DB.exec("ALTER TABLE user_settings ADD COLUMN print_titles TEXT NOT NULL DEFAULT ''");
  } catch {
    // 既に列が存在する場合は無視
  }
}

// ───────────────────────────────────────────────────────────────────
// 後方互換マイグレーションは isolate ごとに一度だけ実行する。
// 全件走査を伴う修復は通常アクセスから分離し、認証済みの管理APIからのみ実行する。
// ───────────────────────────────────────────────────────────────────
// Share initialization across simultaneous requests in the same Worker isolate.
const migrationTasks = new WeakMap<object, Promise<void>>();
function ensureMigrations(env: Env): Promise<void> {
  let task = migrationTasks.get(env.DB);
  if (!task) {
    task = (async () => {
      await ensureCategoryColumn(env);
      await ensureLabelColumn(env);
      await ensureUniversityReadingColumn(env);
      await ensureUniversityAbbreviationColumn(env);
      await ensureUniversityHiddenColumn(env);
      await ensureFavoritesTable(env);
      await ensureFavoriteCopiesTable(env);
      await ensureFavoriteFoldersTable(env);
      await ensureFavoriteFolderKindColumn(env);
      await ensureFavoriteFolderColumns(env);
      await env.DB.prepare(printSetSchema).run();
      await env.DB.prepare(printSetPlacementSchema).run();
      await ensureUserSettingsTable(env);
      await ensureUserSettingsPrintTitlesColumn(env);
      await dropUnusedIndexes(env);
      await migrateTranslationChoices(env);
    })().catch(err => {
      migrationTasks.delete(env.DB);
      throw err;
    });
    migrationTasks.set(env.DB, task);
  }
  return task;
}

async function runRepairs(env: Env) {
  await fixZeroQuestionNumbers(env);
  await fixOrphanedRecords(env);
  await fixLongReadingCategory(env);
  await mergeUniversityAliases(env);
  await mergeDuplicateUniversities(env);
}

// 指定 id が「そのユーザーの、中に要素を入れられるフォルダ」か。
// セクション（kind='section'）は見出しなので親になれず、ここでは false を返す。
async function isFavoriteFolder(env: Env, uid: string, id: number): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT id FROM favorite_folders WHERE id = ? AND uid = ? AND kind != 'section'"
  ).bind(id, uid).first();
  return !!row;
}

// 指定コンテナ（uid + parentId）内の末尾に新規追加する際の sort_order（フォルダ・お気に入り・コピー件数の合計）
// （セクションは favorite_folders の行なのでフォルダ側の件数に含まれる）
async function nextFavoriteSortOrder(env: Env, uid: string, parentId: number | null): Promise<number> {
  const folderCount = await env.DB.prepare(
    parentId == null
      ? "SELECT COUNT(*) AS n FROM favorite_folders WHERE uid = ? AND parent_id IS NULL"
      : "SELECT COUNT(*) AS n FROM favorite_folders WHERE uid = ? AND parent_id = ?"
  ).bind(...(parentId == null ? [uid] : [uid, parentId])).first<{ n: number }>();
  const favCount = await env.DB.prepare(
    parentId == null
      ? "SELECT COUNT(*) AS n FROM favorites WHERE uid = ? AND folder_id IS NULL"
      : "SELECT COUNT(*) AS n FROM favorites WHERE uid = ? AND folder_id = ?"
  ).bind(...(parentId == null ? [uid] : [uid, parentId])).first<{ n: number }>();
  const copyCount = await env.DB.prepare(
    parentId == null
      ? "SELECT COUNT(*) AS n FROM favorite_copies WHERE uid = ? AND folder_id IS NULL"
      : "SELECT COUNT(*) AS n FROM favorite_copies WHERE uid = ? AND folder_id = ?"
  ).bind(...(parentId == null ? [uid] : [uid, parentId])).first<{ n: number }>();
  return (folderCount?.n || 0) + (favCount?.n || 0) + (copyCount?.n || 0);
}

type ResolvedFavoriteEntry = { kind: "base" | "copy"; id: number; favoriteId: number };

// 新クライアントは entryId（base:<id> / copy:<id>）で配置行を一意に指定する。
// 旧クライアントの examId + questionNumber も、元のお気に入り行として引き続き受け付ける。
async function resolveFavoriteEntry(
  env: Env,
  uid: string,
  item: { entryId?: string; examId?: number; questionNumber?: number }
): Promise<ResolvedFavoriteEntry | null> {
  const match = String(item.entryId || "").match(/^(base|copy):(\d+)$/);
  if (match) {
    const id = Number(match[2]);
    if (match[1] === "base") {
      const row = await env.DB.prepare("SELECT id FROM favorites WHERE id = ? AND uid = ?")
        .bind(id, uid).first<{ id: number }>();
      return row ? { kind: "base", id: row.id, favoriteId: row.id } : null;
    }
    const row = await env.DB.prepare(
      "SELECT c.id, c.favorite_id FROM favorite_copies c JOIN favorites f ON f.id = c.favorite_id AND f.uid = c.uid WHERE c.id = ? AND c.uid = ?"
    ).bind(id, uid).first<{ id: number; favorite_id: number }>();
    return row ? { kind: "copy", id: row.id, favoriteId: row.favorite_id } : null;
  }
  const examId = Number(item.examId);
  const questionNumber = Number(item.questionNumber);
  if (!Number.isInteger(examId) || examId <= 0 || !Number.isInteger(questionNumber) || questionNumber <= 0) return null;
  const row = await env.DB.prepare(
    "SELECT id FROM favorites WHERE uid = ? AND exam_id = ? AND question_number = ?"
  ).bind(uid, examId, questionNumber).first<{ id: number }>();
  return row ? { kind: "base", id: row.id, favoriteId: row.id } : null;
}

// ───────────────────────────────────────────────────────────────────
// Firebase Authentication（Googleログイン）の ID トークン検証。
// npm 依存を増やさないため、Web Crypto API のみで RS256 署名を検証する
// （Cloudflare Workers は crypto.subtle をネイティブにサポートする）。
// ───────────────────────────────────────────────────────────────────
const FIREBASE_PROJECT_ID = "todo-tracker-25501";
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function base64UrlDecodeJson(b64url: string): any {
  return JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(b64url)));
}

// Google の JWKS（Firebase ID トークン署名鍵）を取得。Workers の Cache API でエッジキャッシュする。
async function fetchFirebaseJwks(): Promise<{ keys: any[] }> {
  const cache = (globalThis as any).caches?.default;
  const cacheKey = new Request(FIREBASE_JWKS_URL);
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached.json();
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (cache && res.ok) {
    await cache.put(cacheKey, res.clone());
  }
  return res.json();
}

// Firebase ID トークン（JWT）を検証し、成功すれば uid（sub クレーム）を返す。失敗時は null。
async function verifyFirebaseIdToken(idToken: string): Promise<string | null> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  let header: any, payload: any;
  try {
    header = base64UrlDecodeJson(headerB64);
    payload = base64UrlDecodeJson(payloadB64);
  } catch { return null; }

  if (header.alg !== "RS256") return null;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < now) return null;
  if (typeof payload.iat !== "number" || payload.iat > now + 60) return null;
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (!payload.sub || typeof payload.sub !== "string") return null;

  let jwks: { keys: any[] };
  try { jwks = await fetchFirebaseJwks(); } catch { return null; }
  const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) return null;

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
    );
  } catch { return null; }

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, signingInput);
  return valid ? payload.sub : null;
}

// リクエストの Authorization: Bearer <idToken> から uid を取り出す。無い/不正なら null。
async function getAuthUid(request: Request): Promise<string | null> {
  const auth = request.headers.get("Authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  return verifyFirebaseIdToken(m[1]);
}

// 大学名の表記ゆれによる重複統合。normalizeUniversityName（取り込み・登録時の
// 正規化と同一ルール）で同じ名前になる大学をまとめ、既存の exams を統合先へ
// 付け替える。統合先に同じ (year, schedule) の exams が既に存在する組は、
// どちらが正しいデータか自動判断できないため統合せずスキップする。
async function mergeDuplicateUniversities(env: Env) {
  const { results: unis } = await env.DB.prepare(
    "SELECT id, name, reading, abbreviation FROM universities"
  ).all<{ id: number; name: string; reading: string; abbreviation: string }>();
  if (unis.length < 2) return;

  const groups = new Map<string, typeof unis>();
  for (const u of unis) {
    const key = normalizeUniversityName(u.name);
    if (!key) continue;
    const arr = groups.get(key) || [];
    arr.push(u);
    groups.set(key, arr);
  }

  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    // 正規化後の名前と完全一致する行を正とする。無ければ最小IDを正とする。
    const canonical = group.find((u) => u.name === key) ?? group.slice().sort((a, b) => a.id - b.id)[0];
    const dups = group.filter((u) => u.id !== canonical.id);

    const { results: canonExams } = await env.DB.prepare(
      "SELECT year, schedule FROM exams WHERE university_id = ?"
    ).bind(canonical.id).all<{ year: number; schedule: string }>();
    const canonKeys = new Set(canonExams.map((e) => `${e.year}::${e.schedule}`));

    let reading = canonical.reading, abbreviation = canonical.abbreviation;
    for (const dup of dups) {
      const { results: dupExams } = await env.DB.prepare(
        "SELECT year, schedule FROM exams WHERE university_id = ?"
      ).bind(dup.id).all<{ year: number; schedule: string }>();
      const collide = dupExams.some((e) => canonKeys.has(`${e.year}::${e.schedule}`));
      if (collide) continue;  // 年度・方式が衝突する場合は自動判断が難しいため統合しない

      const durationTransfer = await planUniversityPrintDurationMerge(env.DB, dup.id, canonical.id);
      if (!durationTransfer) continue;
      await env.DB.batch([
        durationTransfer,
        planUniversityPrintLabelMerge(env.DB, dup.id, canonical.id),
        planUniversitySchedulePrintDurationMerge(env.DB, dup.id, canonical.id),
        env.DB.prepare("UPDATE exams SET university_id = ? WHERE university_id = ?").bind(canonical.id, dup.id),
        env.DB.prepare("DELETE FROM universities WHERE id = ?").bind(dup.id),
      ]);
      if (!reading && dup.reading) reading = dup.reading;
      if (!abbreviation && dup.abbreviation) abbreviation = dup.abbreviation;
      dupExams.forEach((e) => canonKeys.add(`${e.year}::${e.schedule}`));
    }
    // 正規化した表記に統一し、よみがな・略称は統合元から補完
    await env.DB.prepare("UPDATE universities SET name = ?, reading = ?, abbreviation = ? WHERE id = ?")
      .bind(key, reading || "", abbreviation || "", canonical.id).run();
  }
}

type Replacement = { from?: string; to?: string; regex?: boolean; flags?: string };

// テキストへ置換ルール（grep replace）を適用し、置換件数も返す。
// regex=true のときは正規表現（不正なパターンは無視）、それ以外は全件の単純置換。
function applyReplacements(text: string, rules: Replacement[]): { text: string; count: number } {
  let out = text || "";
  let count = 0;
  if (!out || !rules || !rules.length) return { text: out, count: 0 };
  for (const r of rules) {
    if (!r || !r.from) continue;
    try {
      if (r.regex) {
        const re = new RegExp(r.from, (r.flags || "g").indexOf("g") >= 0 ? (r.flags || "g") : (r.flags || "") + "g");
        const matches = out.match(re);
        if (matches) count += matches.length;
        out = out.replace(re, r.to || "");
      } else {
        const occ = out.split(r.from).length - 1;
        if (occ > 0) { count += occ; out = out.split(r.from).join(r.to || ""); }
      }
    } catch { /* 不正な正規表現は無視 */ }
  }
  return { text: out, count: count };
}

// 登録済み全問題に置換ルールを適用（dryRun=true なら件数のみ）。
// 呼び出し元（POST /api/replace）は fetch() 冒頭の ensureMigrations() より後に実行される。
async function handleBulkReplace(request: Request, env: Env, origin: string | null): Promise<Response> {
  type Body = { rules?: Replacement[]; dryRun?: boolean };
  let body: Body;
  try { body = await request.json<Body>(); } catch { return json({ message: "リクエストの解析に失敗しました。" }, 400, origin); }
  const rules = Array.isArray(body.rules) ? body.rules.filter((r) => r && r.from) : [];
  if (!rules.length) return json({ message: "置換ルールがありません。" }, 400, origin);

  const { results } = await env.DB.prepare(
    "SELECT q.id, q.problem_text, q.answer_text, q.commentary_text, e.university_id FROM questions q LEFT JOIN exams e ON e.id = q.exam_id"
  ).all<{ id: number; problem_text: string; answer_text: string; commentary_text: string; university_id: number | null }>();

  let occurrences = 0;
  let changedRows = 0;
  const updates: { id: number; p: string; a: string; c: string }[] = [];
  const affectedUniversities = new Set<number>();
  for (const row of results) {
    const rp = applyReplacements(row.problem_text || "", rules);
    const ra = applyReplacements(row.answer_text || "", rules);
    const rc = applyReplacements(row.commentary_text || "", rules);
    const total = rp.count + ra.count + rc.count;
    if (total > 0) {
      occurrences += total;
      changedRows += 1;
      updates.push({ id: row.id, p: rp.text, a: ra.text, c: rc.text });
      if (row.university_id !== null) affectedUniversities.add(row.university_id);
    }
  }

  if (body.dryRun) {
    return json({ dryRun: true, occurrences, changedRows, total: results.length }, 200, origin);
  }

  for (const u of updates) {
    await env.DB.prepare(
      "UPDATE questions SET problem_text = ?, answer_text = ?, commentary_text = ?, updated_at = datetime('now') WHERE id = ?"
    ).bind(u.p, u.a, u.c, u.id).run();
  }
  for (const universityId of affectedUniversities) await safeRefreshUniversityIndex(env, universityId);
  return json({ occurrences, changedRows, total: results.length }, 200, origin);
}

// 取り込み用の追加プロンプトを D1 config から読む。
async function getIngestPrompt(env: Env): Promise<string> {
  try {
    await env.DB.exec("CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const pr = await env.DB.prepare("SELECT value FROM config WHERE key = 'ingest_prompt'").first<{ value: string }>();
    if (pr) { try { return JSON.parse(pr.value) || ""; } catch { /* 壊れた値は無視 */ } }
  } catch { /* config テーブル未作成等は無視 */ }
  return "";
}

// 大学ごとの注意点（{ 大学名: 注意点 }）を D1 config から読む。
async function getUniversityNotes(env: Env): Promise<Record<string, string>> {
  try {
    await env.DB.exec("CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const pr = await env.DB.prepare("SELECT value FROM config WHERE key = 'university_notes'").first<{ value: string }>();
    if (pr) { try { const o = JSON.parse(pr.value); if (o && typeof o === "object") return o as Record<string, string>; } catch { /* 壊れた値は無視 */ } }
  } catch { /* config テーブル未作成等は無視 */ }
  return {};
}

// 外部LLM（claude.ai / ChatGPT / Gemini 等）に貼り付けて使う取り込みプロンプトを返す。
// Worker解析と同じ INGEST_SYSTEM ＋ ユーザー追加プロンプト ＋ 出力JSON仕様で構成する。
// universityName が指定され、その大学の注意点が登録されていればプロンプトに追記する。
async function handleIngestPrompt(env: Env, origin: string | null, universityName?: string): Promise<Response> {
  const userPrompt = await getIngestPrompt(env);
  let uniNote = "";
  const uname = (universityName || "").trim();
  if (uname) {
    const notes = await getUniversityNotes(env);
    uniNote = (notes[uname] || "").trim();
  }
  const prompt = INGEST_SYSTEM
    + (userPrompt ? "\n\n# 追加の変換ルール（ユーザー設定）\n" + userPrompt : "")
    + (uniNote ? "\n\n# " + uname + " の注意点（大学別設定）\n" + uniNote : "")
    + "\n\n# 出力形式\n添付したPDF（または画像・テキスト）の入試問題を解析し、大問ごと・セクションごとに構造化してください。年度・大学名・方式も読み取り universityName / year / schedule に入れてください。\n\n"
    + INGEST_JSON_SPEC_FENCED;
  return json({ prompt }, 200, origin);
}

type IngestBody = {
  pdfBase64?: string;
  mediaType?: string;
  model?: string;
  hint?: { year?: number; universityName?: string; schedule?: string };
};

// Anthropic API キーの疎通確認。最小リクエスト（haiku / max_tokens:1）を投げ、
// 認証が通るかだけを確認する。キーはヘッダで受け取り保存しない。
async function handleAnthropicTest(request: Request, origin: string | null): Promise<Response> {
  const apiKey = request.headers.get("x-anthropic-key") || "";
  if (!apiKey) {
    return json({ message: "Anthropic API キーが未設定です。先にキーを入力・保存してください。" }, 400, origin);
  }

  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5",
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      }),
    });
  } catch {
    return json({ message: "Anthropic API への接続に失敗しました。" }, 502, origin);
  }

  if (res.ok) {
    return json({ ok: true, model: "claude-haiku-4-5" }, 200, origin);
  }

  // 認証エラー等は Anthropic のメッセージを拾って返す
  let msg = `Anthropic API エラー（${res.status}）`;
  try {
    const ed: any = await res.json();
    if (ed && ed.error && ed.error.message) msg = ed.error.message;
  } catch { /* 非JSON */ }
  if (res.status === 401) msg = "API キーが無効です（認証エラー 401）。キーを確認してください。";
  else if (res.status === 403) msg = "このキーには利用権限がありません（403）。";
  const status = res.status === 401 || res.status === 403 ? 400 : 502;
  return json({ ok: false, message: msg }, status, origin);
}

async function handleIngest(request: Request, env: Env, origin: string | null): Promise<Response> {
  const apiKey = request.headers.get("x-anthropic-key") || "";
  if (!apiKey) {
    return json({ message: "Anthropic API キーが未設定です。設定ページ →「接続設定」で登録してください。" }, 400, origin);
  }

  let body: IngestBody;
  try {
    body = await request.json<IngestBody>();
  } catch {
    return json({ message: "リクエストの解析に失敗しました。" }, 400, origin);
  }

  const pdf = body.pdfBase64 || "";
  if (!pdf) return json({ message: "PDF データがありません。" }, 400, origin);

  const model = body.model || "claude-opus-4-8";
  const hint = body.hint || {};
  const hintLines: string[] = [];
  if (hint.year) hintLines.push(`年度: ${hint.year}`);
  if (hint.universityName) hintLines.push(`大学名: ${hint.universityName}`);
  if (hint.schedule) hintLines.push(`方式: ${hint.schedule}`);
  const hintText = hintLines.length ? `\n\n参考情報（判明している場合は優先）:\n${hintLines.join("\n")}` : "";

  // ユーザー設定（追加プロンプト）を取得
  const extraPrompt = await getIngestPrompt(env);
  const system = extraPrompt
    ? INGEST_SYSTEM + "\n\n# 追加の変換ルール（ユーザー設定）\n" + extraPrompt
    : INGEST_SYSTEM;

  const payload = {
    model,
    max_tokens: 16000,
    system,
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: body.mediaType || "application/pdf", data: pdf } },
          { type: "text", text: `添付の入試問題PDFを解析し、大問ごと・セクションごとに構造化してください。${hintText}\n\n${INGEST_JSON_SPEC}` },
        ],
      },
    ],
  };

  // SSE（Server-Sent Events）でフェーズを逐次送信。
  // 1回の長いリクエスト中に「受信→解析中→整形→完了/エラー」を流し、
  // 接続維持の鼓動も送ることでタイムアウト切断を防ぐ。
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let alive = true;
      const send = (obj: unknown) => {
        if (!alive) return;
        try { controller.enqueue(enc.encode("data: " + JSON.stringify(obj) + "\n\n")); } catch { /* closed */ }
      };
      const close = () => { alive = false; try { controller.close(); } catch { /* already closed */ } };

      // 解析中の鼓動（接続維持）
      let beating = true;
      (async () => {
        while (beating) {
          await new Promise((r) => setTimeout(r, 15000));
          if (beating) send({ phase: "analyzing", heartbeat: true });
        }
      })();

      try {
        send({ phase: "received", bytes: pdf.length });
        send({ phase: "analyzing" });

        // Anthropic 自体もストリーミングで呼ぶ（非ストリーミングだと長い生成で
        // ゲートウェイが 502/504 を返すため）。テキストデルタを連結して JSON 化。
        let res: Response;
        try {
          res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-api-key": apiKey,
              "anthropic-version": "2023-06-01",
            },
            body: JSON.stringify({ ...payload, stream: true }),
          });
        } catch {
          beating = false;
          send({ phase: "error", message: "Anthropic API への接続に失敗しました。" });
          return close();
        }

        if (!res.ok || !res.body) {
          beating = false;
          let msg = `Anthropic API エラー（${res.status}）`;
          try { const ed: any = await res.json(); if (ed && ed.error && ed.error.message) msg = ed.error.message; } catch { /* 非JSON */ }
          send({ phase: "error", message: msg });
          return close();
        }

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let sbuf = "";
        let text = "";
        let stopReason: string | null = null;
        let apiErr: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sbuf += dec.decode(value, { stream: true });
          const events = sbuf.split("\n\n");
          sbuf = events.pop() || "";
          for (const evt of events) {
            const dataLine = evt.split("\n").find((l) => l.indexOf("data:") === 0);
            if (!dataLine) continue;
            const ds = dataLine.slice(5).trim();
            if (!ds) continue;
            let obj: any;
            try { obj = JSON.parse(ds); } catch { continue; }
            if (obj.type === "content_block_delta" && obj.delta && obj.delta.type === "text_delta") {
              text += obj.delta.text;
              send({ phase: "analyzing", chars: text.length });
            } else if (obj.type === "message_delta" && obj.delta && obj.delta.stop_reason) {
              stopReason = obj.delta.stop_reason;
            } else if (obj.type === "error") {
              apiErr = (obj.error && obj.error.message) || "Anthropic API エラー";
            }
          }
        }
        beating = false;

        if (apiErr) { send({ phase: "error", message: apiErr }); return close(); }
        if (stopReason === "refusal") {
          send({ phase: "error", message: "解析が安全性の理由で拒否されました。別のPDFでお試しください。" });
          return close();
        }
        if (!text) {
          send({ phase: "error", message: "解析結果を取得できませんでした（出力が空でした）。" });
          return close();
        }

        send({ phase: "parsing" });
        let parsed: any;
        try {
          let jsonText = text.trim();
          const m = jsonText.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
          if (m) jsonText = m[1].trim();
          parsed = JSON.parse(jsonText);
        }
        catch { send({ phase: "error", message: "解析結果のJSONを読み取れませんでした。" }); return close(); }
        if (stopReason === "max_tokens") parsed._truncated = true;

        send({ phase: "done", result: parsed });
        close();
      } catch (e: any) {
        beating = false;
        send({ phase: "error", message: "解析中にエラーが発生しました: " + (e && e.message ? e.message : String(e)) });
        close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", ...cors(origin) },
  });
}

async function legacyProof(token: string) {
  const uid = await verifyFirebaseIdToken(token);
  if (!uid) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(token.split(".")[1])));
    const ids = claims.firebase?.identities?.["google.com"];
    if (claims.email_verified !== true || claims.firebase?.sign_in_provider !== "google.com" ||
        typeof claims.email !== "string" || !Array.isArray(ids) || ids.length !== 1 || typeof ids[0] !== "string") return null;
    return { uid, email: claims.email.trim().toLowerCase(), googleSub: ids[0] };
  } catch { return null; }
}

async function legacyExamRequest(request: Request, env: Env, webUser: WebUser | null): Promise<Response> {
    const personalUid = () => webUser ? Promise.resolve(webUser.uid) : getAuthUid(request);
    const origin = request.headers.get("Origin");
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(origin) });
    }

    try {
      const mcpResponse = await handleMcpRoute(request, env);
      if (mcpResponse) return mcpResponse;

      // ── GET /api/image/:key（R2 から画像配信。DB に触れないので最初に処理） ──
      if (path.startsWith("/api/image/") && request.method === "GET") {
        if (!env.IMAGES) return json({ error: "画像ストレージ（R2）が未設定です。" }, 503, origin);
        const key = decodeURIComponent(path.slice("/api/image/".length));
        if (!key) return json({ error: "key がありません。" }, 400, origin);
        const obj = await env.IMAGES.get(key);
        if (!obj) return json({ error: "画像が見つかりません。" }, 404, origin);
        return new Response(obj.body, {
          headers: {
            "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": origin || "*",
          },
        });
      }

      // ── POST /api/upload（画像を R2 に保存） ───────────────────────
      if (path === "/api/upload" && request.method === "POST") {
        if (!env.IMAGES) return json({ error: "画像ストレージ（R2）が未設定です。wrangler.toml の R2 バインディングとデプロイをご確認ください。" }, 503, origin);
        const ct = request.headers.get("Content-Type") || "application/octet-stream";
        if (!/^image\//.test(ct)) return json({ error: "画像ファイル（image/*）のみアップロードできます。" }, 400, origin);
        const buf = await request.arrayBuffer();
        if (!buf.byteLength) return json({ error: "ファイルが空です。" }, 400, origin);
        if (buf.byteLength > 10 * 1024 * 1024) return json({ error: "画像が大きすぎます（上限 10MB）。" }, 413, origin);
        const extMap: Record<string, string> = {
          "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg",
          "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg",
        };
        const ext = extMap[ct.toLowerCase()] || "img";
        const rand = Math.random().toString(36).slice(2, 10);
        const key = `img/${Date.now()}-${rand}.${ext}`;
        await env.IMAGES.put(key, buf, { httpMetadata: { contentType: ct } });
        return json({ key, path: "/api/image/" + key }, 201, origin);
      }

      // 全件走査を伴う整備は、管理者が明示的に起動したときだけ実行する。
      if (path === "/api/maintenance/repairs" && request.method === "POST") {
        const supplied = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
        if (!env.EXAM_API_KEY || !supplied || !(await safeEqual(supplied, env.EXAM_API_KEY))) {
          return json({ error: "Unauthorized" }, 401, origin);
        }
        await ensureMigrations(env);
        await runRepairs(env);
        await invalidateAllUniversityIndexes(env);
        return json({ repaired: true }, 200, origin);
      }

      // 管理者が大学別目次を明示的に再構築する。外部から直接 D1 を変更した場合の復旧用。
      const rebuildIndexMatch = path.match(/^\/api\/maintenance\/university-index\/(\d+)$/);
      if (rebuildIndexMatch && request.method === "POST") {
        const supplied = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
        if (!env.EXAM_API_KEY || !supplied || !(await safeEqual(supplied, env.EXAM_API_KEY))) {
          return json({ error: "Unauthorized" }, 401, origin);
        }
        await ensureMigrations(env);
        const universityId = Number(rebuildIndexMatch[1]);
        const indexUpdated = await safeRefreshUniversityIndex(env, universityId);
        return json({ university_id: universityId, index_updated: indexUpdated }, indexUpdated ? 200 : 503, origin);
      }

      // 閲覧用の大学別目次。初回だけ該当大学を D1 から作り、以後は R2 の JSON を返す。
      const universityIndexMatch = path.match(/^\/api\/university-index\/(\d+)$/);
      if (universityIndexMatch && request.method === "GET") {
        const index = await readUniversityIndex(env, Number(universityIndexMatch[1]));
        if (!index) return json({ error: "University not found" }, 404, origin);
        return json(listedIndex(index), 200, origin);
      }

      const profileMatch = path.match(/^\/api\/favorite-print-profiles\/(\d+)$/);
      if (profileMatch) {
        const result = await handlePrintProfile(request, env.DB, await personalUid(), profileMatch[1]);
        return json(result.body, result.status, origin);
      }

      // Print sets use only their additive table, with the existing Firebase identity.
      const printSetMatch = path.match(/^\/api\/print-sets(?:\/([^/]+))?$/);
      if (printSetMatch) {
        const result = await handlePrintSets(request, env.DB, await personalUid(), printSetMatch[1]);
        return json(result.body, result.status, origin);
      }

      // ── GET /api/exams/:id ─────────────────────────────────────────
      const readExamMatch = path.match(/^\/api\/exams\/(\d+)$/);
      if (readExamMatch && request.method === "GET") {
        const examId = Number(readExamMatch[1]);

        const examRow = await env.DB.prepare(`
          SELECT e.id, e.year, e.schedule, e.created_at,
                 u.name AS university_name
          FROM exams e
          JOIN universities u ON e.university_id = u.id
          WHERE e.id = ?
        `).bind(examId).first();

        if (!examRow) return json({ error: "Exam not found" }, 404, origin);

        const { results: questions } = await env.DB.prepare(
          "SELECT * FROM questions WHERE exam_id = ? ORDER BY question_number ASC"
        ).bind(examId).all();

        return json({ exam: { ...examRow, questions } }, 200, origin);
      }

      const durationMatch = path.match(/^\/api\/exams\/(\d+)\/print-duration$/);
      if (durationMatch) {
        const result = await handlePrintDuration(request, env.DB, Number(durationMatch[1]));
        return json(result.body, result.status, origin);
      }

      const universityDurationMatch = path.match(/^\/api\/universities\/(\d+)\/print-duration$/);
      if (universityDurationMatch) {
        const result = await handleUniversityPrintDuration(request, env.DB, Number(universityDurationMatch[1]));
        return json(result.body, result.status, origin);
      }

      // Printing reads above do not depend on favorites or other legacy schemas.
      await ensureMigrations(env);

      // ── GET /api/universities ──────────────────────────────────────
      if (path === "/api/universities" && request.method === "GET") {
        await ensurePrintDurationSchema(env.DB);
        const { results } = await env.DB.prepare(
          "SELECT u.*, d.minutes AS print_minutes, COALESCE(l.combined, 0) AS print_combined FROM universities u LEFT JOIN university_print_durations d ON d.university_id = u.id LEFT JOIN university_print_time_labels l ON l.university_id = u.id WHERE u.hidden = 0 ORDER BY u.name ASC"
        ).all();
        return json({ universities: results }, 200, origin);
      }

      // ── GET /api/config ───────────────────────────────────────────
      if (path === "/api/config" && request.method === "GET") {
        await env.DB.exec(
          "CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        );
        const schedRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'schedules'"
        ).first<{ value: string }>();
        const yearRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'year_presets'"
        ).first<{ value: string }>();
        const titleRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'site_title'"
        ).first<{ value: string }>();
        const cssRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'markup_css'"
        ).first<{ value: string }>();
        const domainRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'custom_domain'"
        ).first<{ value: string }>();
        const subtitleRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'site_subtitle'"
        ).first<{ value: string }>();
        const categoryRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'question_categories'"
        ).first<{ value: string }>();
        const sectionTypesRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'section_types'"
        ).first<{ value: string }>();
        const ingestPromptRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'ingest_prompt'"
        ).first<{ value: string }>();
        const uniNotesRow = await env.DB.prepare(
          "SELECT value FROM config WHERE key = 'university_notes'"
        ).first<{ value: string }>();
        const curYear = new Date().getFullYear();
        const defaultSchedules = ["前期","後期","一般前期","一般後期","推薦","AO","その他"];
        const defaultYears = Array.from({ length: 8 }, (_, i) => String(curYear - i));
        const defaultCategories = ["長文","文法","語彙","英作文","会話","リスニング","その他"];
        const defaultSectionTypes = ["問題", "本文", "設問", "解答", "解説", "全訳"];
        return json({
          schedules:    schedRow ? JSON.parse(schedRow.value)  : defaultSchedules,
          year_presets: yearRow  ? JSON.parse(yearRow.value)   : defaultYears,
          site_title:   titleRow ? JSON.parse(titleRow.value)  : undefined,
          markup_css:   cssRow   ? JSON.parse(cssRow.value)    : undefined,
          custom_domain: domainRow ? JSON.parse(domainRow.value) : undefined,
          site_subtitle: subtitleRow ? JSON.parse(subtitleRow.value) : undefined,
          question_categories: [...new Set([...(categoryRow ? JSON.parse(categoryRow.value) : defaultCategories), translationChoiceCategory])],
          section_types: sectionTypesRow ? JSON.parse(sectionTypesRow.value) : defaultSectionTypes,
          ingest_prompt: ingestPromptRow ? JSON.parse(ingestPromptRow.value) : "",
          university_notes: uniNotesRow ? JSON.parse(uniNotesRow.value) : {},
        }, 200, origin);
      }

      // ── PUT /api/config ────────────────────────────────────────────
      if (path === "/api/config" && request.method === "PUT") {
        await env.DB.exec(
          "CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        );
        type ConfigBody = { schedules?: string[]; year_presets?: string[]; site_title?: string; markup_css?: string; custom_domain?: string; site_subtitle?: string; question_categories?: string[]; section_types?: string[]; ingest_prompt?: string; university_notes?: Record<string, string> };
        const body = await request.json<ConfigBody>();
        const upsert = async (key: string, val: unknown) => {
          await env.DB.prepare(
            "INSERT INTO config (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
          ).bind(key, JSON.stringify(val)).run();
        };
        if (body.schedules     !== undefined) await upsert("schedules",     body.schedules);
        if (body.year_presets  !== undefined) await upsert("year_presets",  body.year_presets);
        if (body.site_title    !== undefined) await upsert("site_title",    body.site_title);
        if (body.markup_css    !== undefined) await upsert("markup_css",    body.markup_css);
        if (body.custom_domain !== undefined) await upsert("custom_domain", body.custom_domain);
        if (body.site_subtitle !== undefined) await upsert("site_subtitle", body.site_subtitle);
        if (body.question_categories !== undefined) await upsert("question_categories", body.question_categories);
        if (body.section_types !== undefined) await upsert("section_types", body.section_types);
        if (body.ingest_prompt !== undefined) await upsert("ingest_prompt", body.ingest_prompt);
        if (body.university_notes !== undefined) await upsert("university_notes", body.university_notes);
        return json({ success: true }, 200, origin);
      }

      // ── PUT /api/universities/:id（大学名のリネーム・よみがな更新） ───
      const putUniMatch = path.match(/^\/api\/universities\/(\d+)$/);
      if (putUniMatch && request.method === "PUT") {
        const uniId = Number(putUniMatch[1]);
        const body = await request.json<{ name?: string; reading?: string; abbreviation?: string }>().catch(() => ({}));
        const name = (body.name || "").trim();
        const reading = (body.reading || "").trim();
        if (!name) return json({ error: "大学名を入力してください。" }, 400, origin);
        const cur = await env.DB.prepare("SELECT id FROM universities WHERE id = ?").bind(uniId).first<{ id: number }>();
        if (!cur) return json({ error: "対象の大学が見つかりません。" }, 404, origin);
        const exists = await env.DB.prepare(
          "SELECT id FROM universities WHERE name = ? AND id != ?"
        ).bind(name, uniId).first<{ id: number }>();
        if (exists) return json({ error: `「${name}」は既に登録されています。` }, 400, origin);
        // abbreviation は指定があるときのみ更新（名前編集だけのときは既存の略称を保持）
        if (body.abbreviation !== undefined) {
          const abbreviation = (body.abbreviation || "").trim();
          await env.DB.prepare(
            "UPDATE universities SET name = ?, reading = ?, abbreviation = ? WHERE id = ?"
          ).bind(name, reading, abbreviation, uniId).run();
          await safeRefreshUniversityIndex(env, uniId);
          return json({ success: true, id: uniId, name, reading, abbreviation }, 200, origin);
        }
        await env.DB.prepare(
          "UPDATE universities SET name = ?, reading = ? WHERE id = ?"
        ).bind(name, reading, uniId).run();
        await safeRefreshUniversityIndex(env, uniId);
        return json({ success: true, id: uniId, name, reading }, 200, origin);
      }

      // ── DELETE /api/universities/:id ───────────────────────────────
      const delUniMatch = path.match(/^\/api\/universities\/(\d+)$/);
      if (delUniMatch && request.method === "DELETE") {
        const uniId = Number(delUniMatch[1]);
        const row = await env.DB.prepare(
          "SELECT COUNT(*) AS cnt FROM exams WHERE university_id = ?"
        ).bind(uniId).first<{ cnt: number }>();
        if (row && row.cnt > 0) {
          return json(
            { error: `試験が ${row.cnt} 件登録されています。先に試験を削除してください。` },
            400, origin
          );
        }
        await env.DB.prepare("DELETE FROM universities WHERE id = ?").bind(uniId).run();
        await safeRefreshUniversityIndex(env, uniId);
        return json({ success: true }, 200, origin);
      }

      // ── GET /api/exams ─────────────────────────────────────────────
      if (path === "/api/exams" && request.method === "GET") {
        const uname = url.searchParams.get("universityName");
        const year = url.searchParams.get("year");
        const schedule = url.searchParams.get("schedule");

        let sql = `
          SELECT e.id, e.year, e.schedule, e.created_at,
                 u.name AS university_name, u.reading AS university_reading
          FROM exams e
          JOIN universities u ON e.university_id = u.id
          WHERE u.hidden = 0 AND ${listedExamSql}`;
        const params: (string | number)[] = [];

        if (uname) { sql += " AND u.name LIKE ?"; params.push(`%${uname}%`); }
        if (year)  { sql += " AND e.year = ?";    params.push(Number(year)); }
        if (schedule) { sql += " AND e.schedule = ?"; params.push(schedule); }

        sql += " ORDER BY e.year DESC, u.name ASC";
        const { results } = await env.DB.prepare(sql).bind(...params).all();
        return json({ exams: results }, 200, origin);
      }

      // ── POST /api/exams ────────────────────────────────────────────
      if (path === "/api/exams" && request.method === "POST") {
        type QBody = { questionNumber: number; label?: string; category?: string; problemText: string; answerText: string; commentaryText: string };
        type Body = { universityName: string; year: number; schedule: string; questions?: QBody[] };
        const body = await request.json<Body>();
        const { year, schedule, questions = [] } = body;
        const universityName = normalizeUniversityName(body.universityName);

        if (invalidDokkyoSchedule(universityName, schedule)) {
          return json({ error: "獨協医科の日程は前期・後期のみです。" }, 400, origin);
        }
        if (!universityName || !year || !schedule) {
          return json({ error: "Missing required fields: universityName, year, schedule" }, 400, origin);
        }

        let uni = await env.DB.prepare(
          "SELECT id, name FROM universities WHERE name = ?"
        ).bind(universityName).first<{ id: number; name: string }>();

        if (!uni) {
          uni = await env.DB.prepare(
            "INSERT INTO universities (name) VALUES (?) RETURNING id, name"
          ).bind(universityName).first<{ id: number; name: string }>();
        }
        if (!uni) return json({ error: "Failed to create university" }, 500, origin);

        // 既存の試験を探すか新規作成（重複時は既存を返す）
        let exam = await env.DB.prepare(
          "INSERT INTO exams (university_id, year, schedule) VALUES (?, ?, ?) ON CONFLICT(university_id, year, schedule) DO UPDATE SET id=id RETURNING *"
        ).bind(uni.id, year, schedule).first<{ id: number }>();

        if (!exam) return json({ error: "Failed to create exam" }, 500, origin);

        const createdQuestions = [];
        for (const q of questions) {
          const created = await env.DB.prepare(`
            INSERT INTO questions (exam_id, question_number, label, category, problem_text, answer_text, commentary_text)
            VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *
          `).bind(exam.id, Math.max(1, Number(q.questionNumber) || 1), q.label || "", q.category || "", q.problemText || "", q.answerText || "", q.commentaryText || "").first();
          if (created) createdQuestions.push(created);
        }

        await safeRefreshUniversityIndex(env, uni.id);
        return json({ exam: { ...exam, university_name: universityName }, questions: createdQuestions }, 201, origin);
      }

      // ── POST /api/ingest（PDF自動取り込み） ────────────────────────
      if (path === "/api/ingest" && request.method === "POST") {
        return handleIngest(request, env, origin);
      }

      // ── POST /api/anthropic-test（APIキー疎通確認） ────────────────
      if (path === "/api/anthropic-test" && request.method === "POST") {
        return handleAnthropicTest(request, origin);
      }

      // ── POST /api/replace（登録データの一括置換） ──────────────────
      if (path === "/api/replace" && request.method === "POST") {
        return handleBulkReplace(request, env, origin);
      }

      // ── GET /api/ingest-prompt（外部LLM用プロンプト） ──────────────
      if (path === "/api/ingest-prompt" && request.method === "GET") {
        return handleIngestPrompt(env, origin, url.searchParams.get("universityName") || "");
      }

      // ── DELETE /api/questions/:examId/:questionNumber ──────────────
      const delQMatch = path.match(/^\/api\/questions\/(\d+)\/(\d+)$/);
      if (delQMatch && request.method === "DELETE") {
        const examId = Number(delQMatch[1]);
        const questionNumber = Number(delQMatch[2]);
        const exam = await env.DB.prepare("SELECT university_id FROM exams WHERE id = ?")
          .bind(examId).first<{ university_id: number }>();
        await env.DB.prepare("DELETE FROM questions WHERE exam_id = ? AND question_number = ?")
          .bind(examId, questionNumber).run();
        // 試験に大問が0件になったら試験ごと削除
        const remaining = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM questions WHERE exam_id = ?")
          .bind(examId).first<{ cnt: number }>();
        if (remaining && remaining.cnt === 0) {
          await env.DB.prepare("DELETE FROM exams WHERE id = ?").bind(examId).run();
        }
        if (exam) await safeRefreshUniversityIndex(env, exam.university_id);
        return json({ success: true }, 200, origin);
      }

      // ── DELETE /api/exams/:id ─────────────────────────────────────
      const examIdMatch = path.match(/^\/api\/exams\/(\d+)$/);
      if (examIdMatch && request.method === "DELETE") {
        const examId = Number(examIdMatch[1]);
        const exam = await env.DB.prepare("SELECT university_id FROM exams WHERE id = ?")
          .bind(examId).first<{ university_id: number }>();
        await env.DB.prepare("DELETE FROM questions WHERE exam_id = ?").bind(examId).run();
        await env.DB.prepare("DELETE FROM exams WHERE id = ?").bind(examId).run();
        if (exam) await safeRefreshUniversityIndex(env, exam.university_id);
        return json({ success: true }, 200, origin);
      }

      // ── PUT /api/exams/:id ────────────────────────────────────────
      const putExamMatch = examIdMatch;
      if (putExamMatch && request.method === "PUT") {
        let examId = Number(putExamMatch[1]);
        type QBody = { questionNumber: number; label?: string; category?: string; problemText: string; answerText: string; commentaryText: string };
        type PutBody = { universityName?: string; year?: number; schedule?: string; questions?: QBody[] };
        const body = await request.json<PutBody>();

        const existing = await env.DB.prepare("SELECT e.university_id, e.year, e.schedule, u.name AS university_name FROM exams e JOIN universities u ON u.id = e.university_id WHERE e.id = ?")
          .bind(examId).first<{ university_id: number; year: number; schedule: string; university_name: string }>();
        if (!existing) return json({ error: "Exam not found" }, 404, origin);

        // Delegated editing may update questions, not relocate or merge an exam.
        if (webUser?.role === "editor") {
          const currentUniversity = body.universityName === undefined ? null :
            await env.DB.prepare("SELECT name FROM universities WHERE id=?").bind(existing.university_id).first<{name:string}>();
          if ((body.universityName !== undefined && normalizeUniversityName(body.universityName) !== currentUniversity?.name) ||
              (body.year !== undefined && Number(body.year) !== existing.year) ||
              (body.schedule !== undefined && body.schedule !== existing.schedule)) {
            return json({ error: "大学・年度・日程の変更は管理者のみ行えます。" }, 403, origin);
          }
          delete body.universityName;
          delete body.year;
          delete body.schedule;
        }

        // 変更後の (大学・年度・方式) を確定（大学名が来ていれば取得 or 新規作成。まだ UPDATE はしない）
        let targetUniId = existing.university_id;
        const putUniName = normalizeUniversityName(body.universityName || "");
        if (invalidDokkyoSchedule(putUniName || existing.university_name, body.schedule === undefined ? existing.schedule : body.schedule)) {
          return json({ error: "獨協医科の日程は前期・後期のみです。" }, 400, origin);
        }
        if (putUniName) {
          let uni = await env.DB.prepare("SELECT id FROM universities WHERE name = ?")
            .bind(putUniName).first<{ id: number }>();
          if (!uni) uni = await env.DB.prepare(
            "INSERT INTO universities (name) VALUES (?) RETURNING id"
          ).bind(putUniName).first<{ id: number }>();
          if (uni) targetUniId = uni.id;
        }
        const targetYear = body.year !== undefined ? body.year : existing.year;
        const targetSchedule = body.schedule !== undefined ? body.schedule : existing.schedule;

        // 変更後の (大学・年度・方式) が別の試験と重複するか判定
        const conflict = await env.DB.prepare(
          "SELECT id FROM exams WHERE university_id = ? AND year = ? AND schedule = ? AND id != ?"
        ).bind(targetUniId, targetYear, targetSchedule, examId).first<{ id: number }>();

        const durationTransfer = conflict
          ? await planExamPrintDurationMerge(env.DB, examId, conflict.id)
          : targetUniId !== existing.university_id
            ? await planExamPrintDurationMove(env.DB, examId, targetUniId) : null;
        if (conflict && !durationTransfer) {
          return json({ error: "試験時間が競合しています。統合元・統合先の初期値・例外を確認し、使用時間を一致させるか登録を解除してから統合してください。" }, 409, origin);
        }

        const questionWrites = [];
        if (body.questions !== undefined) {
          // DELETE ALL + INSERT の代わりに UPSERT で各大問を個別更新
          // （他の大問を消さないようにするため）
          for (const q of body.questions) {
            const qnum = Math.max(1, Number(q.questionNumber) || 1);
            questionWrites.push(env.DB.prepare(`
              INSERT INTO questions (exam_id, question_number, label, category, problem_text, answer_text, commentary_text)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(exam_id, question_number) DO UPDATE SET
                label = excluded.label,
                category = excluded.category,
                problem_text = excluded.problem_text,
                answer_text = excluded.answer_text,
                commentary_text = excluded.commentary_text,
                updated_at = datetime('now')
            `).bind(examId, qnum, q.label || "", q.category || "", q.problemText || "", q.answerText || "", q.commentaryText || ""));
          }
        }


        let merged = false;
        if (conflict) {
          // ── 統合（マージ）: 元の試験の大問を既存の試験へ移し、空になった元を削除 ──
          const targetId = conflict.id;
          const used = await env.DB.prepare(
            "SELECT question_number FROM questions WHERE exam_id = ?"
          ).bind(targetId).all<{ question_number: number }>();
          const taken = new Set<number>(used.results.map((r) => r.question_number));
          let maxNum = taken.size ? Math.max(...taken) : 0;

          const srcQs = await env.DB.prepare(
            "SELECT id, question_number FROM questions WHERE exam_id = ? ORDER BY question_number ASC"
          ).bind(examId).all<{ id: number; question_number: number }>();

          const mergeWrites = [...questionWrites, durationTransfer!];
          const sourceNumbers = new Set(srcQs.results.map(q => q.question_number));
          (body.questions || []).forEach(q => sourceNumbers.add(Math.max(1, Number(q.questionNumber) || 1)));
          for (const sourceNumber of [...sourceNumbers].sort((a, b) => a - b)) {
            let n = sourceNumber;
            if (taken.has(n)) { maxNum += 1; n = maxNum; }   // 番号が衝突したら上書きせず空き番号へずらす
            else if (n > maxNum) { maxNum = n; }
            taken.add(n);
            mergeWrites.push(env.DB.prepare("UPDATE questions SET exam_id = ?, question_number = ? WHERE exam_id = ? AND question_number = ?")
              .bind(targetId, n, examId, sourceNumber));
          }
          // 空になった元の試験を削除し、以降は統合先を対象にする
          mergeWrites.push(env.DB.prepare("DELETE FROM exams WHERE id = ?").bind(examId));
          await env.DB.batch(mergeWrites);
          examId = targetId;
          merged = true;
        } else {
          // 重複なし: メタ情報を通常どおり更新
          const moveWrites = [...questionWrites, ...(durationTransfer ? [durationTransfer] : [])];
          moveWrites.push(env.DB.prepare("UPDATE exams SET university_id = ?, year = ?, schedule = ? WHERE id = ?")
            .bind(targetUniId, targetYear, targetSchedule, examId));
          await env.DB.batch(moveWrites);
        }

        const updated = await env.DB.prepare(
          "SELECT e.id, e.year, e.schedule, u.name AS university_name FROM exams e JOIN universities u ON e.university_id = u.id WHERE e.id = ?"
        ).bind(examId).first();
        await safeRefreshUniversityIndex(env, targetUniId);
        if (existing.university_id !== targetUniId) await safeRefreshUniversityIndex(env, existing.university_id);
        return json({ exam: updated, merged }, 200, origin);
      }

      // ── GET /api/corpus ────────────────────────────────────────────
      // 全入試問題の英文テキストを一括返却（クライアント側コーパス分析用）
      if (path === "/api/corpus" && request.method === "GET") {
        const { results } = await env.DB.prepare(`
          SELECT q.id AS question_id, q.question_number, q.label, q.category,
                 q.problem_text, q.answer_text, q.commentary_text,
                 e.id AS exam_id, e.year, e.schedule,
                 u.name AS university_name
          FROM questions q
          JOIN exams e ON q.exam_id = e.id
          JOIN universities u ON e.university_id = u.id
          WHERE u.hidden = 0 AND ${listedExamSql}
          ORDER BY e.year DESC, u.name ASC, q.question_number ASC
        `).all();
        return json({ questions: results }, 200, origin);
      }

      // ── GET /api/search ────────────────────────────────────────────
      if (path === "/api/search" && request.method === "GET") {
        const word     = url.searchParams.get("word") || "";
        const uname    = url.searchParams.get("universityName") || "";
        const year     = url.searchParams.get("year") || "";
        const schedule = url.searchParams.get("schedule") || "";
        const category = url.searchParams.get("category") || "";
        const includeTitles = url.searchParams.get("includeTitles") !== "0";

        // 大問ごとに1行返す（exam_id + question_number で一意）
        let sql = `
          SELECT q.id AS question_id, q.question_number, q.label, q.category,
                 e.id AS exam_id, u.name AS university_name, e.year, e.schedule,
                 0 AS total_occurrences
          FROM questions q
          JOIN exams e ON q.exam_id = e.id
          JOIN universities u ON e.university_id = u.id
          WHERE u.hidden = 0 AND ${listedExamSql}`;
        const params: (string | number)[] = [];

        if (word) {
          const p = `%${word}%`;
          sql += " AND (q.problem_text LIKE ? OR q.answer_text LIKE ? OR q.commentary_text LIKE ?)";
          params.push(p, p, p);
        }
        if (uname)    { sql += " AND u.name LIKE ?";    params.push(`%${uname}%`); }
        if (year)     { sql += " AND e.year = ?";       params.push(Number(year)); }
        if (schedule) { sql += " AND e.schedule = ?";   params.push(schedule); }
        if (category) { sql += " AND q.category = ?";   params.push(category); }

        sql += " ORDER BY e.year DESC, u.name ASC, q.question_number ASC";

        const { results: rawRows } = await env.DB.prepare(sql).bind(...params).all<Record<string, unknown>>();

        // 種別「長文」の行だけ、全訳冒頭の《タイトル》抽出のために problem_text を別途取得する
        // （全件のメイン検索クエリに problem_text を含めると、無条件検索時にDB全体の英文が
        //   毎回転送されて重くなる・D1のレスポンスサイズ上限に達する恐れがあるため、対象を絞る）。
        // D1(SQLite) はバインド変数数の上限が100（通常のSQLiteの既定999よりかなり小さい）で、
        // 101個目をbindすると "D1_ERROR: too many SQL variables" になることを実機で確認済み。
        // 余裕を持って90件ずつに分割する。
        const longIds = includeTitles
          ? rawRows.filter((r) => r.category === "長文").map((r) => r.question_id as number)
          : [];
        const titleMap = new Map<number, string>();
        const CHUNK = 90;
        for (let i = 0; i < longIds.length; i += CHUNK) {
          const chunk = longIds.slice(i, i + CHUNK);
          const placeholders = chunk.map(() => "?").join(",");
          const { results: longRows } = await env.DB.prepare(
            `SELECT id, problem_text FROM questions WHERE id IN (${placeholders})`
          ).bind(...chunk).all<{ id: number; problem_text: string }>();
          longRows.forEach((r) => titleMap.set(r.id, extractZenyakuTitle(r.problem_text || "")));
        }
        const rows: Record<string, unknown>[] = rawRows.map((row) => {
          const zenyaku_title = row.category === "長文" ? (titleMap.get(row.question_id as number) || "") : "";
          return { ...row, zenyaku_title };
        });

        // キーワード検索時のみ大問ごとの出現回数を計算
        let enriched: Record<string, unknown>[] = rows;
        if (word) {
          const regex = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
          enriched = await Promise.all(
            rows.map(async (row) => {
              const q = await env.DB.prepare(
                "SELECT problem_text, answer_text, commentary_text FROM questions WHERE id = ?"
              ).bind(row.question_id).first<{ problem_text: string; answer_text: string; commentary_text: string }>();
              const combined = q
                ? `${q.problem_text || ""} ${q.answer_text || ""} ${q.commentary_text || ""}`
                : "";
              const total_occurrences = (combined.match(regex) || []).length;
              return { ...row, total_occurrences };
            })
          );
          enriched.sort((a, b) => (b.total_occurrences as number) - (a.total_occurrences as number));
        }

        return json({ results: enriched }, 200, origin);
      }

      // ── /api/wordlists（ストップワード・レベル別語彙リストの保存） ──
      if (path.startsWith("/api/wordlists")) {
        await env.DB.exec(
          "CREATE TABLE IF NOT EXISTS word_lists (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))"
        );

        // GET /api/wordlists?type=stop|level
        if (path === "/api/wordlists" && request.method === "GET") {
          const type = url.searchParams.get("type") || "";
          const stmt = type
            ? env.DB.prepare("SELECT id, type, name, data FROM word_lists WHERE type = ? ORDER BY id ASC").bind(type)
            : env.DB.prepare("SELECT id, type, name, data FROM word_lists ORDER BY id ASC");
          const { results } = await stmt.all<{ id: number; type: string; name: string; data: string }>();
          const lists = results.map((r) => {
            let data: unknown = null;
            try { data = JSON.parse(r.data); } catch { /* 壊れた行は null として返す */ }
            return { id: r.id, type: r.type, name: r.name, data };
          });
          return json({ lists }, 200, origin);
        }

        // POST /api/wordlists
        if (path === "/api/wordlists" && request.method === "POST") {
          type WLBody = { type: string; name: string; data?: unknown };
          const body = await request.json<WLBody>();
          if (!body.type || !body.name) {
            return json({ error: "type と name は必須です" }, 400, origin);
          }
          const created = await env.DB.prepare(
            "INSERT INTO word_lists (type, name, data) VALUES (?, ?, ?) RETURNING id, type, name"
          ).bind(body.type, body.name, JSON.stringify(body.data ?? null)).first();
          return json({ list: created }, 201, origin);
        }

        const wlMatch = path.match(/^\/api\/wordlists\/(\d+)$/);
        // PUT /api/wordlists/:id
        if (wlMatch && request.method === "PUT") {
          const id = Number(wlMatch[1]);
          type WLPut = { name?: string; data?: unknown };
          const body = await request.json<WLPut>();
          if (body.name !== undefined) {
            await env.DB.prepare("UPDATE word_lists SET name = ?, updated_at = datetime('now') WHERE id = ?")
              .bind(body.name, id).run();
          }
          if (body.data !== undefined) {
            await env.DB.prepare("UPDATE word_lists SET data = ?, updated_at = datetime('now') WHERE id = ?")
              .bind(JSON.stringify(body.data), id).run();
          }
          return json({ success: true }, 200, origin);
        }

        // DELETE /api/wordlists/:id
        if (wlMatch && request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM word_lists WHERE id = ?").bind(Number(wlMatch[1])).run();
          return json({ success: true }, 200, origin);
        }
      }

      // ── /api/user-settings（Googleログインしたユーザーごとの端末をまたぐ設定。現状はタブ並び順のみ） ──
      if (path === "/api/user-settings" && (request.method === "GET" || request.method === "PUT")) {
        const uid = await personalUid();
        if (!uid) return json({ error: "ログインが必要です。" }, 401, origin);

        if (request.method === "GET") {
          const row = await env.DB.prepare(
            "SELECT tab_order_main, tab_order_setting, print_titles FROM user_settings WHERE uid = ?"
          ).bind(uid).first<{ tab_order_main: string; tab_order_setting: string; print_titles: string }>();
          const parseOrder = (s?: string) => {
            if (!s) return null;
            try { const v = JSON.parse(s); return Array.isArray(v) ? v : null; } catch { return null; }
          };
          const parseMap = (s?: string) => {
            if (!s) return null;
            try {
              const v = JSON.parse(s);
              return (v && typeof v === "object" && !Array.isArray(v)) ? v : null;
            } catch { return null; }
          };
          return json({
            tab_order_main: row ? parseOrder(row.tab_order_main) : null,
            tab_order_setting: row ? parseOrder(row.tab_order_setting) : null,
            print_titles: row ? parseMap(row.print_titles) : null,
          }, 200, origin);
        }

        // PUT /api/user-settings
        //   body: { tab_order_main?: string[], tab_order_setting?: string[], print_titles?: {folderId: title} }
        // 渡されたキーだけを部分更新する（他のページ・他の設定から保存済みの値を消さないため）。
        type Body = {
          tab_order_main?: string[];
          tab_order_setting?: string[];
          print_titles?: Record<string, string>;
        };
        const body = await request.json<Body>().catch(() => ({}) as Body);
        await env.DB.prepare("INSERT INTO user_settings (uid) VALUES (?) ON CONFLICT(uid) DO NOTHING").bind(uid).run();
        if (Array.isArray(body.tab_order_main)) {
          await env.DB.prepare("UPDATE user_settings SET tab_order_main = ?, updated_at = datetime('now') WHERE uid = ?")
            .bind(JSON.stringify(body.tab_order_main), uid).run();
        }
        if (Array.isArray(body.tab_order_setting)) {
          await env.DB.prepare("UPDATE user_settings SET tab_order_setting = ?, updated_at = datetime('now') WHERE uid = ?")
            .bind(JSON.stringify(body.tab_order_setting), uid).run();
        }
        if (body.print_titles && typeof body.print_titles === "object" && !Array.isArray(body.print_titles)) {
          await env.DB.prepare("UPDATE user_settings SET print_titles = ?, updated_at = datetime('now') WHERE uid = ?")
            .bind(JSON.stringify(body.print_titles), uid).run();
        }
        return json({ success: true }, 200, origin);
      }

      // ── /api/favorites（Googleログインしたユーザーの大問お気に入り） ──
      if (path === "/api/favorites" || /^\/api\/favorites\/\d+\/\d+$/.test(path)) {
        const uid = await personalUid();
        if (!uid) return json({ error: "ログインが必要です。" }, 401, origin);

        // GET /api/favorites（自分のお気に入り一覧 + フォルダ一覧。表示用に試験・大学情報を結合して返す）
        if (path === "/api/favorites" && request.method === "GET") {
          const { results: favorites } = await env.DB.prepare(`
            SELECT * FROM (
              SELECT 'base:' || f.id AS entry_id, f.id AS favorite_id, 0 AS is_copy,
                     f.exam_id, f.question_number, f.folder_id, f.sort_order, f.created_at,
                     e.year, e.schedule, u.name AS university_name,
                     q.category, q.label
              FROM favorites f
              JOIN exams e ON f.exam_id = e.id
              JOIN universities u ON e.university_id = u.id
              LEFT JOIN questions q ON q.exam_id = f.exam_id AND q.question_number = f.question_number
              WHERE f.uid = ?
              UNION ALL
              SELECT 'copy:' || c.id AS entry_id, f.id AS favorite_id, 1 AS is_copy,
                     f.exam_id, f.question_number, c.folder_id, c.sort_order, c.created_at,
                     e.year, e.schedule, u.name AS university_name,
                     q.category, q.label
              FROM favorite_copies c
              JOIN favorites f ON f.id = c.favorite_id AND f.uid = c.uid
              JOIN exams e ON f.exam_id = e.id
              JOIN universities u ON e.university_id = u.id
              LEFT JOIN questions q ON q.exam_id = f.exam_id AND q.question_number = f.question_number
              WHERE c.uid = ?
            )
            ORDER BY sort_order ASC, created_at DESC
          `).bind(uid, uid).all();
          // フォルダ（中に要素を入れられる）とセクション（中身を持たない見出し）は同じテーブルに
          // 入っているが、クライアント側の扱いが別なのでレスポンスでは分けて返す。
          type FavNode = { id: number; name: string; parent_id: number | null; sort_order: number; kind: string };
          const { results: nodes } = await env.DB.prepare(
            "SELECT id, name, parent_id, sort_order, kind FROM favorite_folders WHERE uid = ? ORDER BY sort_order ASC"
          ).bind(uid).all<FavNode>();
          const folders = (nodes || []).filter((n: FavNode) => n.kind !== "section");
          const sections = (nodes || []).filter((n: FavNode) => n.kind === "section");
          return json({ favorites, folders, sections }, 200, origin);
        }

        // POST /api/favorites  body: { examId, questionNumber, folderId? }
        if (path === "/api/favorites" && request.method === "POST") {
          type Body = { examId?: number; questionNumber?: number; folderId?: number | null };
          const body = await request.json<Body>().catch(() => ({}) as Body);
          const examId = Number(body.examId);
          const questionNumber = Number(body.questionNumber);
          if (!examId || !questionNumber) {
            return json({ error: "examId と questionNumber が必要です。" }, 400, origin);
          }
          var folderId = body.folderId == null ? null : Number(body.folderId);
          if (folderId != null && (!Number.isInteger(folderId) || folderId <= 0 || !(await isFavoriteFolder(env, uid, folderId)))) {
            return json({ error: "追加先フォルダが見つかりません。" }, 404, origin);
          }
          const exam = await env.DB.prepare("SELECT id FROM exams WHERE id = ?").bind(examId).first();
          if (!exam) return json({ error: "対象の試験が見つかりません。" }, 404, origin);
          const sortOrder = await nextFavoriteSortOrder(env, uid, folderId);
          await env.DB.prepare(
            "INSERT INTO favorites (uid, exam_id, question_number, folder_id, sort_order) VALUES (?, ?, ?, ?, ?) ON CONFLICT(uid, exam_id, question_number) DO NOTHING"
          ).bind(uid, examId, questionNumber, folderId, sortOrder).run();
          return json({ success: true }, 201, origin);
        }

        // DELETE /api/favorites/:examId/:questionNumber
        const favMatch = path.match(/^\/api\/favorites\/(\d+)\/(\d+)$/);
        if (favMatch && request.method === "DELETE") {
          const examId = Number(favMatch[1]);
          const questionNumber = Number(favMatch[2]);
          await env.DB.batch([
            env.DB.prepare(
              "DELETE FROM favorite_copies WHERE uid = ? AND favorite_id IN (SELECT id FROM favorites WHERE uid = ? AND exam_id = ? AND question_number = ?)"
            ).bind(uid, uid, examId, questionNumber),
            env.DB.prepare(
              "DELETE FROM favorites WHERE uid = ? AND exam_id = ? AND question_number = ?"
            ).bind(uid, examId, questionNumber),
          ]);
          return json({ success: true }, 200, origin);
        }
      }

      // ── /api/favorite-copies（同じお気に入り大問を別フォルダにも配置） ──
      if (path === "/api/favorite-copies" || /^\/api\/favorite-copies\/\d+$/.test(path)) {
        const uid = await personalUid();
        if (!uid) return json({ error: "ログインが必要です。" }, 401, origin);

        // POST /api/favorite-copies  body: { examId, questionNumber, folderId }
        if (path === "/api/favorite-copies" && request.method === "POST") {
          type Body = { examId?: number; questionNumber?: number; folderId?: number };
          const body = await request.json<Body>().catch(() => ({}) as Body);
          const examId = Number(body.examId);
          const questionNumber = Number(body.questionNumber);
          const folderId = Number(body.folderId);
          if (!Number.isInteger(examId) || examId <= 0 || !Number.isInteger(questionNumber) || questionNumber <= 0 || !Number.isInteger(folderId) || folderId <= 0) {
            return json({ error: "examId、questionNumber、folderId が必要です。" }, 400, origin);
          }
          if (!(await isFavoriteFolder(env, uid, folderId))) {
            return json({ error: "コピー先フォルダが見つかりません。" }, 404, origin);
          }
          const favorite = await env.DB.prepare(
            "SELECT id FROM favorites WHERE uid = ? AND exam_id = ? AND question_number = ?"
          ).bind(uid, examId, questionNumber).first<{ id: number }>();
          if (!favorite) return json({ error: "対象のお気に入りが見つかりません。" }, 404, origin);

          const occupied = await env.DB.prepare(`
            SELECT 1 AS present FROM favorites WHERE id = ? AND uid = ? AND folder_id = ?
            UNION ALL
            SELECT 1 AS present FROM favorite_copies WHERE uid = ? AND favorite_id = ? AND folder_id = ?
            LIMIT 1
          `).bind(favorite.id, uid, folderId, uid, favorite.id, folderId).first();
          if (occupied) return json({ error: "この問題はコピー先フォルダに既に入っています。" }, 409, origin);

          const sortOrder = await nextFavoriteSortOrder(env, uid, folderId);
          const created = await env.DB.prepare(
            "INSERT INTO favorite_copies (uid, favorite_id, folder_id, sort_order) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id"
          ).bind(uid, favorite.id, folderId, sortOrder).first<{ id: number }>();
          if (!created) return json({ error: "この問題はコピー先フォルダに既に入っています。" }, 409, origin);
          return json({ success: true, entryId: `copy:${created.id}` }, 201, origin);
        }

        // DELETE /api/favorite-copies/:id（元のお気に入りは残し、この配置だけ削除）
        const copyMatch = path.match(/^\/api\/favorite-copies\/(\d+)$/);
        if (copyMatch && request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM favorite_copies WHERE id = ? AND uid = ?")
            .bind(Number(copyMatch[1]), uid).run();
          return json({ success: true }, 200, origin);
        }
      }

      // ── /api/favorite-folders（お気に入りのフォルダ分け・並べ替え） ──
      if (
        path === "/api/favorite-folders" ||
        path === "/api/favorite-folders/reorder" ||
        /^\/api\/favorite-folders\/\d+$/.test(path)
      ) {
        const uid = await personalUid();
        if (!uid) return json({ error: "ログインが必要です。" }, 401, origin);

        // POST /api/favorite-folders  body: { name, parentId, kind }
        //   kind = "folder"（既定。中に要素を入れられる）/ "section"（中身を持たない見出し）
        if (path === "/api/favorite-folders" && request.method === "POST") {
          type Body = { name?: string; parentId?: number | null; kind?: string };
          const body = await request.json<Body>().catch(() => ({}) as Body);
          const kind = body.kind === "section" ? "section" : "folder";
          const noun = kind === "section" ? "セクション名" : "フォルダ名";
          const name = (body.name || "").trim();
          if (!name) return json({ error: `${noun}を入力してください。` }, 400, origin);
          const parentId = body.parentId != null ? Number(body.parentId) : null;
          if (parentId != null && !(await isFavoriteFolder(env, uid, parentId))) {
            return json({ error: "移動先フォルダが見つかりません。" }, 404, origin);
          }
          const sortOrder = await nextFavoriteSortOrder(env, uid, parentId);
          const created = await env.DB.prepare(
            "INSERT INTO favorite_folders (uid, name, parent_id, sort_order, kind) VALUES (?, ?, ?, ?, ?) RETURNING id, name, parent_id, sort_order, kind"
          ).bind(uid, name, parentId, sortOrder, kind).first();
          return json({ folder: created }, 201, origin);
        }

        const idMatch = path.match(/^\/api\/favorite-folders\/(\d+)$/);

        // PUT /api/favorite-folders/:id  body: { name }（改名のみ。移動・並べ替えは /reorder で行う）
        // フォルダ・セクションのどちらも同じ経路で改名する。
        if (idMatch && request.method === "PUT") {
          const id = Number(idMatch[1]);
          type Body = { name?: string };
          const body = await request.json<Body>().catch(() => ({}) as Body);
          const node = await env.DB.prepare(
            "SELECT id, kind FROM favorite_folders WHERE id = ? AND uid = ?"
          ).bind(id, uid).first<{ id: number; kind: string }>();
          if (!node) return json({ error: "フォルダが見つかりません。" }, 404, origin);
          const isSection = node.kind === "section";
          const name = (body.name || "").trim();
          if (!name) return json({ error: `${isSection ? "セクション名" : "フォルダ名"}を入力してください。` }, 400, origin);
          await env.DB.prepare("UPDATE favorite_folders SET name = ? WHERE id = ? AND uid = ?").bind(name, id, uid).run();
          return json({ success: true }, 200, origin);
        }

        // DELETE /api/favorite-folders/:id（配下のフォルダ・お気に入りは削除せず、削除フォルダの親へ繰り上げる）
        // セクション（kind='section'）は配下を持たないため、繰り上げの2文は何もヒットせず削除だけが効く。
        if (idMatch && request.method === "DELETE") {
          const id = Number(idMatch[1]);
          const folder = await env.DB.prepare(
            "SELECT id, parent_id FROM favorite_folders WHERE id = ? AND uid = ?"
          ).bind(id, uid).first<{ id: number; parent_id: number | null }>();
          if (!folder) return json({ error: "フォルダが見つかりません。" }, 404, origin);
          const parentId = folder.parent_id;
          // 削除フォルダ内の元行を親へ繰り上げたとき、親に同じ大問のコピーが既にあれば
          // そのコピーを先に削除する（元行を残すことで星の一意な管理を維持する）。
          const targetCopyCleanup = parentId == null
            ? env.DB.prepare(
                "DELETE FROM favorite_copies WHERE uid = ? AND folder_id IS NULL AND favorite_id IN (SELECT id FROM favorites WHERE uid = ? AND folder_id = ?)"
              ).bind(uid, uid, id)
            : env.DB.prepare(
                "DELETE FROM favorite_copies WHERE uid = ? AND folder_id = ? AND favorite_id IN (SELECT id FROM favorites WHERE uid = ? AND folder_id = ?)"
              ).bind(uid, parentId, uid, id);
          const copyMoveStatements = parentId == null
            ? [
                env.DB.prepare(
                  "DELETE FROM favorite_copies WHERE uid = ? AND folder_id = ? AND favorite_id IN (SELECT id FROM favorites WHERE uid = ? AND folder_id IS NULL)"
                ).bind(uid, id, uid),
                env.DB.prepare(
                  "DELETE FROM favorite_copies WHERE uid = ? AND folder_id = ? AND EXISTS (SELECT 1 FROM favorite_copies dst WHERE dst.uid = favorite_copies.uid AND dst.favorite_id = favorite_copies.favorite_id AND dst.id != favorite_copies.id AND dst.folder_id IS NULL)"
                ).bind(uid, id),
                env.DB.prepare("UPDATE favorite_copies SET folder_id = NULL WHERE folder_id = ? AND uid = ?").bind(id, uid),
              ]
            : [
                env.DB.prepare(
                  "DELETE FROM favorite_copies WHERE uid = ? AND folder_id = ? AND favorite_id IN (SELECT id FROM favorites WHERE uid = ? AND folder_id = ?)"
                ).bind(uid, id, uid, parentId),
                env.DB.prepare(
                  "DELETE FROM favorite_copies WHERE uid = ? AND folder_id = ? AND EXISTS (SELECT 1 FROM favorite_copies dst WHERE dst.uid = favorite_copies.uid AND dst.favorite_id = favorite_copies.favorite_id AND dst.id != favorite_copies.id AND dst.folder_id = ?)"
                ).bind(uid, id, parentId),
                env.DB.prepare("UPDATE favorite_copies SET folder_id = ? WHERE folder_id = ? AND uid = ?").bind(parentId, id, uid),
              ];
          await env.DB.batch([
            parentId == null
              ? env.DB.prepare("UPDATE favorite_folders SET parent_id = NULL WHERE parent_id = ? AND uid = ?").bind(id, uid)
              : env.DB.prepare("UPDATE favorite_folders SET parent_id = ? WHERE parent_id = ? AND uid = ?").bind(parentId, id, uid),
            targetCopyCleanup,
            parentId == null
              ? env.DB.prepare("UPDATE favorites SET folder_id = NULL WHERE folder_id = ? AND uid = ?").bind(id, uid)
              : env.DB.prepare("UPDATE favorites SET folder_id = ? WHERE folder_id = ? AND uid = ?").bind(parentId, id, uid),
            ...copyMoveStatements,
            env.DB.prepare("UPDATE print_set_placements SET folder_id = ? WHERE folder_id = ? AND uid = ?").bind(parentId, id, uid),
            env.DB.prepare("DELETE FROM favorite_folders WHERE id = ? AND uid = ?").bind(id, uid),
          ]);
          return json({ success: true }, 200, origin);
        }

        // POST /api/favorite-folders/reorder
        //   body: { parentId: number|null, items: [{type:"folder"|"section",id} | {type:"favorite",entryId}] }
        //   指定コンテナ（parentId）の子要素を、渡された順序で並べ替える（フォルダ・セクション・
        //   お気に入りをまとめた1つの表示順）。セクションはフォルダと同じテーブルの行なので
        //   更新文も共通で、違いは循環参照チェックの対象外という点だけ（配下を持てないため）。
        //   移動元コンテナ側に残る要素の sort_order は詰め直さない（歯抜けでも ORDER BY sort_order には影響しない）。
        if (path === "/api/favorite-folders/reorder" && request.method === "POST") {
          type Item = { type: "folder" | "section" | "favorite" | "printSet"; setId?: string; id?: number; entryId?: string; examId?: number; questionNumber?: number };
          type Body = { parentId?: number | null; items?: Item[] };
          const body = await request.json<Body>().catch(() => ({}) as Body);
          const parentId = body.parentId != null ? Number(body.parentId) : null;
          const items = Array.isArray(body.items) ? body.items : [];
          if (items.length > 2000 || items.some(it => !it || typeof it !== "object" || !["folder", "section", "favorite", "printSet"].includes(it.type))) {
            return json({ error: "並べ替えの入力が不正です。" }, 400, origin);
          }

          // 移動先はフォルダのみ（セクションは中身を持てないので親になれない）
          if (parentId != null && !(await isFavoriteFolder(env, uid, parentId))) {
            return json({ error: "移動先フォルダが見つかりません。" }, 404, origin);
          }

          // 循環参照防止: フォルダを自分自身（またはその子孫）の中へ移動しようとしていないか確認
          const folderIds = items.filter((it) => it.type === "folder" && it.id != null).map((it) => Number(it.id));
          if (folderIds.length) {
            const allFolders = await env.DB.prepare(
              "SELECT id, parent_id FROM favorite_folders WHERE uid = ?"
            ).bind(uid).all<{ id: number; parent_id: number | null }>();
            const parentOf = new Map<number, number | null>();
            (allFolders.results || []).forEach((f) => parentOf.set(f.id, f.parent_id));
            for (const fid of folderIds) {
              let p = parentId;
              while (p != null) {
                if (p === fid) return json({ error: "フォルダを自分自身の中に移動することはできません。" }, 400, origin);
                p = parentOf.has(p) ? (parentOf.get(p) as number | null) : null;
              }
            }
          }

          // Placement metadata never writes set contents or their CAS revisions.
          const setIds = new Set<string>();
          for (const item of items) {
            if (item.type !== "printSet") continue;
            if (typeof item.setId !== "string" || setIds.has(item.setId)) return json({ error: "印刷セットの入力が不正です。" }, 400, origin);
            setIds.add(item.setId);
            const owned = await env.DB.prepare("SELECT id FROM print_sets WHERE uid=? AND id=? AND archived=0").bind(uid, item.setId).first();
            if (!owned) return json({ error: "印刷セットが見つかりません。" }, 404, origin);
          }

          // 同じ大問の元行とコピー行を同じフォルダへ重ねない。通常クライアントは移動先の
          // 全要素を送るため、ここでコピー同士も含めて衝突を検出できる。
          const resolvedFavorites = new Map<number, ResolvedFavoriteEntry>();
          const favoriteIds = new Set<number>();
          for (let idx = 0; idx < items.length; idx++) {
            const item = items[idx];
            if (item.type !== "favorite") continue;
            const resolved = await resolveFavoriteEntry(env, uid, item);
            if (!resolved) return json({ error: "移動するお気に入りが見つかりません。" }, 404, origin);
            if (favoriteIds.has(resolved.favoriteId)) {
              return json({ error: "同じ問題を1つのフォルダに重ねて配置することはできません。" }, 409, origin);
            }
            favoriteIds.add(resolved.favoriteId);
            resolvedFavorites.set(idx, resolved);
          }

          const stmts = items.map((it, idx) => {
            if (it.type === "printSet") return env.DB.prepare(`INSERT INTO print_set_placements(uid,set_id,folder_id,sort_order) VALUES (?,?,?,?)
              ON CONFLICT(uid,set_id) DO UPDATE SET folder_id=excluded.folder_id,sort_order=excluded.sort_order`).bind(uid,it.setId,parentId,idx);
            if (it.type === "folder" || it.type === "section") {
              return env.DB.prepare(
                "UPDATE favorite_folders SET parent_id = ?, sort_order = ? WHERE id = ? AND uid = ?"
              ).bind(parentId, idx, Number(it.id), uid);
            }
            const resolved = resolvedFavorites.get(idx);
            if (!resolved || resolved.kind === "base") {
              return env.DB.prepare(
                "UPDATE favorites SET folder_id = ?, sort_order = ? WHERE id = ? AND uid = ?"
              ).bind(parentId, idx, resolved ? resolved.id : 0, uid);
            }
            return env.DB.prepare(
              "UPDATE favorite_copies SET folder_id = ?, sort_order = ? WHERE id = ? AND uid = ?"
            ).bind(parentId, idx, resolved.id, uid);
          });
          if (stmts.length) await env.DB.batch(stmts);
          return json({ success: true }, 200, origin);
        }
      }

      return json({ error: "Not found" }, 404, origin);
    } catch (err) {
      console.error("Worker error:", err);
      if (/D1 DB is overloaded|Requests queued for too long|SQLITE_BUSY|database is locked/i.test(String(err))) {
        const response = json({ error: "データベースが混み合っています。少し待って再読込してください。" }, 503, origin);
        response.headers.set("Retry-After", "1");
        return response;
      }
      return json({ error: "Internal server error", message: String(err) }, 500, origin);
    }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const durationAdmin = new URL(request.url).pathname.match(/^\/api\/print-duration-evidence(?:\/(csv|preview|apply))?$/);
      if (durationAdmin) {
        const user = await webIdentity(request, env);
        const rejection = webPolicy(request, user);
        if (rejection) return privateWebResponse(rejection);
        if (user?.role !== "admin") return privateWebResponse(json({error:"管理者権限が必要です。"},403));
        const action=durationAdmin[1]||"list";
        if ((action==="list"||action==="csv") ? request.method!=="GET" : request.method!=="POST")
          return privateWebResponse(json({error:"Method not allowed"},405));
        await ensurePrintDurationSchema(env.DB);
        try {
          let args:Record<string,unknown>={};
          if(request.method==="POST") {
            const raw=await request.text();if(raw.length>525000)throw new Error("CSV size exceeds limit");
            args=JSON.parse(raw);
          } else if(action==="list") {
            const v=new URL(request.url).searchParams.get("exam_id");if(v!==null)args.exam_id=Number(v);
          }
          const name={list:"list_exam_duration_evidence",csv:"export_exam_duration_csv",preview:"preview_exam_duration_changes",apply:"apply_exam_duration_changes"}[action]!;
          return privateWebResponse(json(await runDurationTool(name,args,env.DB,user.uid),200));
        } catch(e) { return privateWebResponse(json({error:String(e instanceof Error?e.message:e)},400)); }
      }
      const inline = new URL(request.url).pathname.match(/^\/api\/exams\/(\d+)\/questions\/(\d+)\/inline-edit$/);
      if (inline) {
        const examId = Number(inline[1]);
        const user = await webIdentity(request, env);
        return await inlineQuestionEdit(request, env.DB, user, examId, Number(inline[2]),
          () => safeRefreshUniversityIndexForExam(env, examId));
      }
      const original = await privateOriginalDownloadRoute(request,env);
      if (original) return original;
      const printAsset = await printAssetRoute(request, env);
      if (printAsset) return printAsset;
      const device = await printDeviceRoute(request, env, () => webIdentity(request, env));
      if (device) return device;
      const auth = await webAuthRoute(request, env, legacyProof);
      if (auth) return auth;
      if (/^Bearer\s+ExamPrint\./i.test(request.headers.get("Authorization") || "")) {
        if (await isPrintDevice(request, env)) return privateWebResponse(await legacyExamRequest(request, env, null));
        return privateWebResponse(json({error:"過去問印刷の接続を確認できません。"},401));
      }
      if (!webRouteRequiresGuard(request, env)) return legacyExamRequest(request, env, null);
      const user = await webIdentity(request, env);
      const rejection = webPolicy(request, user);
      if (rejection) return rejection;
      return privateWebResponse(await legacyExamRequest(request, env, user));
    } catch {
      return new Response(JSON.stringify({error:"Examの認証を確認できませんでした。"}),{
        status:503, headers:{"Content-Type":"application/json","Cache-Control":"private, no-store"}
      });
    }
  },
};
