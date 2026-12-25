import { EXAM_SOURCE_SCHEMA } from "./exam-sources";

export const DURATION_EVIDENCE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS exam_duration_evidence (
    exam_id INTEGER PRIMARY KEY REFERENCES exams(id) ON DELETE CASCADE,
    university_name TEXT NOT NULL, year INTEGER NOT NULL, schedule TEXT NOT NULL,
    english TEXT CHECK (english IS NULL OR json_valid(english)),
    combined TEXT CHECK (combined IS NULL OR json_valid(combined)),
    revision INTEGER NOT NULL CHECK (revision >= 1), updated_at TEXT NOT NULL,
    CHECK (english IS NOT NULL OR combined IS NOT NULL))`,
  `CREATE TABLE IF NOT EXISTS exam_duration_evidence_history (
    exam_id INTEGER NOT NULL, revision INTEGER NOT NULL,
    identity_json TEXT NOT NULL, prior_json TEXT, next_json TEXT NOT NULL,
    updated_at TEXT NOT NULL, actor TEXT NOT NULL,
    PRIMARY KEY (exam_id, revision))`,
];
const initialized = new WeakMap<object, Promise<void>>();
export async function ensureDurationEvidenceSchema(db: D1Database, legacySchema: string[] = []) {
  let p = initialized.get(db);
  if (!p) {
    p = db.batch([db.prepare(EXAM_SOURCE_SCHEMA), ...legacySchema.map(sql => db.prepare(sql)), ...DURATION_EVIDENCE_SCHEMA.map(sql => db.prepare(sql))])
      .then(() => {}).catch(e => { initialized.delete(db); throw e; });
    initialized.set(db, p);
  }
  return p;
}

type Identity = { exam_id: number; university_name: string; year: number; schedule: string };
type Scope = "english" | "combined";
type Entry = { minutes: number; source_id: string; source_revision: number; source_page: number; note: string; label?: string };
type StoredEntry = Entry & { locator: string; provider: string; page_count: number };
type RecordData = { english: StoredEntry | null; combined: StoredEntry | null };
type Row = Identity & {
  revision: number | null; english: string | null; combined: string | null; identity_matches: number;
  english_current: number; combined_current: number; legacy_minutes: number | null; legacy_combined: number;
};
type Input = Identity & { expected_revision: number; english?: Entry; combined?: Entry };
const query = `SELECT e.id AS exam_id, u.name AS university_name, e.year, e.schedule, v.revision, v.english, v.combined,
    CASE WHEN v.university_name=u.name AND v.year=e.year AND v.schedule=e.schedule THEN 1 ELSE 0 END AS identity_matches,
    CASE WHEN es.locator=json_extract(v.english,'$.locator') AND es.page_count=json_extract(v.english,'$.page_count')
      AND es.university_name=u.name AND es.year=e.year AND es.schedule=e.schedule
      AND (es.revision=json_extract(v.english,'$.source_revision') OR (es.provider='private_r2' AND es.provider=json_extract(v.english,'$.provider'))) THEN 1 ELSE 0 END AS english_current,
    CASE WHEN cs.locator=json_extract(v.combined,'$.locator') AND cs.page_count=json_extract(v.combined,'$.page_count')
      AND cs.university_name=u.name AND cs.year=e.year AND cs.schedule=e.schedule
      AND (cs.revision=json_extract(v.combined,'$.source_revision') OR (cs.provider='private_r2' AND cs.provider=json_extract(v.combined,'$.provider'))) THEN 1 ELSE 0 END AS combined_current,
    COALESCE(ed.minutes,sd.minutes,ud.minutes) AS legacy_minutes, COALESCE(l.combined,0) AS legacy_combined
  FROM exams e JOIN universities u ON u.id=e.university_id
  LEFT JOIN exam_duration_evidence v ON v.exam_id=e.id
  LEFT JOIN university_print_durations ud ON ud.university_id=e.university_id
  LEFT JOIN university_schedule_print_durations sd ON sd.university_id=e.university_id AND sd.schedule=e.schedule
  LEFT JOIN exam_print_durations ed ON ed.exam_id=e.id
  LEFT JOIN university_print_time_labels l ON l.university_id=e.university_id
  LEFT JOIN exam_original_sources es ON es.exam_id=e.id AND es.source_id=json_extract(v.english,'$.source_id')
  LEFT JOIN exam_original_sources cs ON cs.exam_id=e.id AND cs.source_id=json_extract(v.combined,'$.source_id')
  WHERE u.hidden=0`;
const scopes: Scope[] = ["english", "combined"];
function entry(raw: string | null): StoredEntry | null { return raw ? JSON.parse(raw) as StoredEntry : null; }
function publicEntry(e: StoredEntry | null): Entry | null {
  if (!e) return null;
  const { locator, provider, page_count, ...out } = e;
  return out;
}
function values(r: Row): RecordData { return { english: entry(r.english), combined: entry(r.combined) }; }
function identity(r: Row): Identity { return { exam_id:r.exam_id, university_name:r.university_name, year:r.year, schedule:r.schedule }; }
function equal(a: unknown,b: unknown) { return JSON.stringify(a)===JSON.stringify(b); }
function status(r: Row, scope: Scope) {
  return !r[scope] ? "unverified" : r.identity_matches && r[scope==="english" ? "english_current" : "combined_current"] ? "verified" : "stale";
}
function result(r: Row) {
  const data = values(r);
  const english = status(r,"english")==="verified" ? data.english : null;
  const combined = status(r,"combined")==="verified" ? data.combined : null;
  const label = combined?.label || "英数合計";
  // Choose exact English over a legacy unverified combined value. Expose both
  // observations when both have evidence; never derive one from the other.
  const display_text = english && combined ? `英語：${english.minutes}分／${label}：${combined.minutes}分` :
    english ? `時間：${english.minutes}分` : combined ? `${label}：${combined.minutes}分` :
    r.legacy_minutes !== null ? `参考：${r.legacy_combined ? "英数合計 " : ""}${r.legacy_minutes}分（未確認）` : "";
  return { verification: english || combined ? "verified" : data.english || data.combined ? "stale" : "unverified",
    duration_revision:r.revision ?? 0, english_status:status(r,"english"), combined_status:status(r,"combined"),
    english_minutes:english?.minutes??null, combined_minutes:combined?.minutes??null,
    effective_minutes:english?.minutes??combined?.minutes??r.legacy_minutes,
    combined:english ? false : combined ? true : r.legacy_combined===1, display_text };
}
export async function resolveDurationEvidence(db:D1Database, examId:number) {
  await ensureDurationEvidenceSchema(db);
  const r=await db.prepare(query+" AND e.id=?").bind(examId).first<Row>();
  return r ? result(r) : null;
}
export async function hasDurationEvidence(db:D1Database, examId:number) {
  await ensureDurationEvidenceSchema(db);
  return !!(await db.prepare("SELECT 1 FROM exam_duration_evidence WHERE exam_id=?").bind(examId).first());
}
async function listRows(db:D1Database) {
  await ensureDurationEvidenceSchema(db);
  const {results}=await db.prepare(query+" ORDER BY u.name, e.year DESC, e.schedule, e.id").all<Row>();
  return results;
}
function exportRow(r:Row) {
  // The print summary's combined flag is a legacy display boolean. Admin
  // rows must instead expose the combined evidence object (or null).
  const { combined: _printCombined, ...summary } = result(r);
  return { ...identity(r), expected_revision:r.revision??0, ...summary, english:publicEntry(entry(r.english)), combined:publicEntry(entry(r.combined)) };
}
export async function listDurationEvidence(db:D1Database, examId?:number) {
  const rows=await listRows(db);
  return rows.filter(r=>examId===undefined||r.exam_id===examId).map(exportRow);
}

const headers=["exam_id","university_name","year","schedule","expected_revision",
  "english_minutes","english_source_id","english_source_revision","english_source_page","english_note",
  "combined_minutes","combined_label","combined_source_id","combined_source_revision","combined_source_page","combined_note",
  "english_status","combined_status","display_text"];
function csvValue(v:unknown) {
  const s=String(v??"");
  // Prevent execution by spreadsheet software. Input validation also rejects
  // formula-like content in newly supplied source IDs/notes.
  const safe=/^[=+\-@\t\r\n]/.test(s)?"'"+s:s;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export async function exportDurationCsv(db:D1Database) {
  const rows=await listDurationEvidence(db);
  return "\uFEFF"+headers.join(",")+"\r\n"+rows.map(r=> {
    const e=r.english,c=r.combined;
    return [r.exam_id,r.university_name,r.year,r.schedule,r.expected_revision,
      e?.minutes,e?.source_id,e?.source_revision,e?.source_page,e?.note,
      c?.minutes,c?.label,c?.source_id,c?.source_revision,c?.source_page,c?.note,
      r.english_status,r.combined_status,r.display_text].map(csvValue).join(",");
  }).join("\r\n")+"\r\n";
}
function parseCsv(s:string) {
  if(typeof s!=="string"||s.length>500000) throw new Error("CSV is missing or too large");
  s=s.replace(/^\uFEFF/,"");
  const rows:string[][]=[];let row:string[]=[], cell="", quoted=false, closed=false;
  const field=()=>{row.push(cell);cell="";closed=false;};
  const end=()=>{field();if(row.some(v=>v!==""))rows.push(row);row=[];};
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(quoted) { if(c==='"'){if(s[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue; }
    if(c===","){field();continue;} if(c==="\n"||c==="\r"){if(c==="\r"&&s[i+1]==="\n")i++;end();continue;}
    if(closed)throw new Error("Invalid CSV quoting");
    if(c==='"'){if(cell)throw new Error("Invalid CSV quote");quoted=true;}else cell+=c;
  }
  if(quoted)throw new Error("Unclosed CSV quote");if(row.length||cell||closed)end();
  if(!rows.length||rows.length>2001||!equal(rows[0],headers))throw new Error("CSV header or row count is invalid. Export the current template first.");
  return rows.slice(1).map((r,i)=>{
    if(r.length!==headers.length)throw new Error("Invalid CSV columns at row "+(i+2));
    const o=Object.fromEntries(headers.map((h,j)=>[h,r[j]]));
    const n=(k:string)=>o[k]!==""&&/^\d+$/.test(o[k])?Number(o[k]):NaN;
    const v:Input={exam_id:n("exam_id"),university_name:o.university_name,year:n("year"),schedule:o.schedule,expected_revision:n("expected_revision")};
    for(const scope of scopes) {
      const keys=[scope+"_minutes",scope+"_source_id",scope+"_source_revision",scope+"_source_page",scope+"_note",...(scope==="combined"?["combined_label"]:[])];
      if(!keys.some(k=>o[k]))continue; if(keys.some(k=>!o[k]))throw new Error("Incomplete evidence at CSV row "+(i+2));
      v[scope]={minutes:n(scope+"_minutes"),source_id:o[scope+"_source_id"],source_revision:n(scope+"_source_revision"),source_page:n(scope+"_source_page"),note:o[scope+"_note"],...(scope==="combined"?{label:o.combined_label}:{})};
    }
    return v;
  }).filter(v=>v.english||v.combined);
}
const integer=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const str=(v:unknown,len:number)=>typeof v==="string"&&!!v.trim()&&v.length<=len&&!/[\x00-\x1f\x7f]/.test(v)&&! /^[=+\-@]/.test(v);
function checkEntry(v:Entry,scope:Scope) {
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!["minutes","source_id","source_revision","source_page","note",...(scope==="combined"?["label"]:[])].includes(k))||
    !integer(v.minutes,1,1440)||!str(v.source_id,128)||!integer(v.source_revision,1)||!integer(v.source_page,1,2000)||!str(v.note,500)||
    (scope==="combined"&&!str(v.label,50))) throw new Error("Invalid duration evidence: "+scope);
  return {minutes:v.minutes,source_id:v.source_id,source_revision:v.source_revision,source_page:v.source_page,note:v.note,...(scope==="combined"?{label:v.label}:{})};
}
async function verifySource(db:D1Database,id:Identity,v:Entry):Promise<StoredEntry> {
  const s=await db.prepare("SELECT university_name,year,schedule,revision,page_count,provider,locator FROM exam_original_sources WHERE exam_id=? AND source_id=?")
    .bind(id.exam_id,v.source_id).first<{university_name:string;year:number;schedule:string;revision:number;page_count:number|null;provider:string;locator:string}>();
  if(!s||s.university_name!==id.university_name||s.year!==id.year||s.schedule!==id.schedule||s.revision!==v.source_revision||!s.page_count||v.source_page>s.page_count)throw new Error("Original source revision, identity or physical page does not match: exam "+id.exam_id);
  return {...v,locator:s.locator,provider:s.provider,page_count:s.page_count};
}
type Change = {identity:Identity; expected_revision:number; prior:RecordData; next:RecordData; updated:Scope[]};
async function plan(db:D1Database,inputs:Input[]) {
  if(!Array.isArray(inputs)||inputs.length>2000)throw new Error("Invalid input count");
  const all=new Map((await listRows(db)).map(r=>[r.exam_id,r]));const seen=new Set<number>();const changes:Change[]=[];
  for(const v of inputs) {
    if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!["exam_id","university_name","year","schedule","expected_revision","english","combined"].includes(k))||
      !integer(v.exam_id,1)||!integer(v.year,1,3000)||!integer(v.expected_revision,0)||!str(v.university_name,200)||!str(v.schedule,120)||(!v.english&&!v.combined)||seen.has(v.exam_id))throw new Error("Invalid or duplicate exam input");
    seen.add(v.exam_id);const r=all.get(v.exam_id);
    if(!r||r.university_name!==v.university_name||r.year!==v.year||r.schedule!==v.schedule)throw new Error("Exam identity mismatch: "+v.exam_id);
    const prior=values(r);const next:RecordData={...prior};const updated:Scope[]=[];
    // Do not silently resurrect evidence tied to a previous identity.
    if(r.revision&&!r.identity_matches){ if(!v.english&&!v.combined)throw new Error("Stale exam identity");next.english=null;next.combined=null;}
    for(const scope of scopes){
      if(v[scope]===undefined)continue;const e=checkEntry(v[scope]!,scope);
      if(r.identity_matches&&equal(publicEntry(prior[scope]),e)&&status(r,scope)==="verified")continue;
      if((r.revision??0)!==v.expected_revision)throw new Error("Revision conflict: "+v.exam_id);
      if(changes.length>=20)throw new Error("At most 20 changed exams per import");
      next[scope]=await verifySource(db,identity(r),e);updated.push(scope);
    }
    if(!updated.length)continue;
    if(next.english&&next.combined&&next.combined.minutes<next.english.minutes)throw new Error("Combined time is less than English time: "+v.exam_id);
    changes.push({identity:identity(r),expected_revision:v.expected_revision,prior,next,updated});
  }
  return changes;
}
async function hash(v:unknown){const b=await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(v)));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}
function changeView(c:Change) {return {...c.identity,expected_revision:c.expected_revision, before:{english:publicEntry(c.prior.english),combined:publicEntry(c.prior.combined)},after:{english:publicEntry(c.next.english),combined:publicEntry(c.next.combined)}};}
async function proposal(db:D1Database,args:Record<string,unknown>) {
  if((args.csv!==undefined)===(args.rows!==undefined))throw new Error("Provide csv or rows, not both");
  const inputs=args.csv!==undefined?parseCsv(args.csv as string):args.rows as Input[];
  const changes=await plan(db,inputs);
  return {changes,proposal_hash:await hash(changes),diff:changes.map(changeView)};
}
export async function previewDurationChanges(db:D1Database,args:Record<string,unknown>) {
  const p=await proposal(db,args);return {proposal_hash:p.proposal_hash,changed_count:p.diff.length,diffs:p.diff};
}
export async function applyDurationChanges(db:D1Database,args:Record<string,unknown>,actor:string) {
  if(args.confirm!==true||typeof args.proposal_hash!=="string")throw new Error("Explicit diff confirmation required");
  const p=await proposal(db,args);
  if(p.proposal_hash!==args.proposal_hash)throw new Error("Proposal changed; preview again");
  if(!p.changes.length)return {success:true,changed_count:0};
  const writes:D1PreparedStatement[]=[];const now=new Date().toISOString();
  for(const c of p.changes) {
    const i=c.identity, rev=c.expected_revision+1;
    const evidence=JSON.stringify(c.next);
    // Guard identity, source revision, and row revision inside the transactional
    // batch itself. A stale condition deliberately violates NOT NULL or CHECK.
    const sourceGuards=c.updated.map(()=> "EXISTS (SELECT 1 FROM exam_original_sources WHERE exam_id=? AND source_id=? AND revision=? AND locator=? AND provider=? AND page_count=? AND university_name=? AND year=? AND schedule=?)");
    const sql=`INSERT INTO exam_duration_evidence (exam_id,university_name,year,schedule,english,combined,revision,updated_at)
      VALUES (?,?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM exams e JOIN universities u ON u.id=e.university_id WHERE e.id=? AND u.name=? AND e.year=? AND e.schedule=? AND u.hidden=0)
      AND (?=0 OR EXISTS(SELECT 1 FROM exam_duration_evidence WHERE exam_id=? AND revision=?))
      AND ${sourceGuards.join(" AND ")} THEN ? ELSE 0 END,?)
      ON CONFLICT(exam_id) DO UPDATE SET university_name=excluded.university_name,year=excluded.year,schedule=excluded.schedule,
      english=excluded.english,combined=excluded.combined,revision=CASE WHEN exam_duration_evidence.revision=? THEN excluded.revision ELSE 0 END,updated_at=excluded.updated_at`;
    const guardParams=c.updated.flatMap(scope=>{const s=c.next[scope]!;return [i.exam_id,s.source_id,s.source_revision,s.locator,s.provider,s.page_count,i.university_name,i.year,i.schedule];});
    writes.push(db.prepare(sql).bind(i.exam_id,i.university_name,i.year,i.schedule,c.next.english?JSON.stringify(c.next.english):null,c.next.combined?JSON.stringify(c.next.combined):null,
      i.exam_id,i.university_name,i.year,i.schedule,c.expected_revision,i.exam_id,c.expected_revision,...guardParams,rev,now,c.expected_revision));
    writes.push(db.prepare("INSERT INTO exam_duration_evidence_history(exam_id,revision,identity_json,prior_json,next_json,updated_at,actor) VALUES(?,?,?,?,?,?,?)")
      .bind(i.exam_id,rev,JSON.stringify(i),c.expected_revision?JSON.stringify(c.prior):null,evidence,now,actor));
  }
  await db.batch(writes);
  const live=new Map((await listRows(db)).map(r=>[r.exam_id,r]));
  const readback=p.changes.map(c=>{const r=live.get(c.identity.exam_id);if(!r||r.revision!==c.expected_revision+1||!equal(values(r),c.next))throw new Error("Saved but readback changed; refresh before retry");return exportRow(r);});
  return {success:true,changed_count:readback.length,rows:readback};
}
const entrySchema={type:"object",properties:{minutes:{type:"integer",minimum:1,maximum:1440},source_id:{type:"string"},source_revision:{type:"integer",minimum:1},source_page:{type:"integer",minimum:1,maximum:2000},note:{type:"string",maxLength:500}},required:["minutes","source_id","source_revision","source_page","note"],additionalProperties:false};
const rowSchema={type:"object",properties:{exam_id:{type:"integer",minimum:1},university_name:{type:"string"},year:{type:"integer"},schedule:{type:"string"},expected_revision:{type:"integer",minimum:0},english:entrySchema,combined:{...entrySchema,properties:{...entrySchema.properties,label:{type:"string",maxLength:50}},required:[...entrySchema.required,"label"]}},required:["exam_id","university_name","year","schedule","expected_revision"],additionalProperties:false};
const inputProps={rows:{type:"array",items:rowSchema,maxItems:2000},csv:{type:"string",maxLength:500000}};
export const DURATION_TOOL_NAMES=["list_exam_duration_evidence","export_exam_duration_csv","preview_exam_duration_changes","apply_exam_duration_changes"];
export const DURATION_TOOLS=[
  {name:DURATION_TOOL_NAMES[0],title:"試験時間の確認",description:"原本確認済みの英語・合計時間、根拠、従来の参考値を取得。指定なしで全試験。管理者専用。",inputSchema:{type:"object",properties:{exam_id:{type:"integer",minimum:1}},additionalProperties:false}},
  {name:DURATION_TOOL_NAMES[1],title:"試験時間CSVの取得",description:"全試験の原本確認済み時間と未確認状態の編集用CSV。管理者専用。",inputSchema:{type:"object",properties:{},additionalProperties:false}},
  {name:DURATION_TOOL_NAMES[2],title:"試験時間修正差分",description:"原本の大学・年度・方式と実際の物理ページを確認した時間だけを入力。rowsまたはCSVで最大20試験の変更をプレビュー。未入力は変更しない。",inputSchema:{type:"object",properties:inputProps,additionalProperties:false}},
  {name:DURATION_TOOL_NAMES[3],title:"原本確認済み試験時間の登録",description:"プレビューした同一内容とproposal_hashを指定、差分確認後confirm=true。競合時は全件中止。既定値を変更しない。",inputSchema:{type:"object",properties:{...inputProps,proposal_hash:{type:"string"},confirm:{type:"boolean"}},required:["proposal_hash","confirm"],additionalProperties:false}}
];
export async function runDurationTool(name:string,args:Record<string,unknown>,db:D1Database,actor:string) {
  if(name===DURATION_TOOL_NAMES[0]){if(args.exam_id!==undefined&&!integer(args.exam_id,1))throw new Error("Invalid exam ID");return {rows:await listDurationEvidence(db,args.exam_id as number|undefined)};}
  if(name===DURATION_TOOL_NAMES[1])return {csv:await exportDurationCsv(db)};
  if(name===DURATION_TOOL_NAMES[2])return previewDurationChanges(db,args);
  if(name===DURATION_TOOL_NAMES[3])return applyDurationChanges(db,args,actor);
  throw new Error("Unknown duration tool");
}
