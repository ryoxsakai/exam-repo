// Exam-level correction proposals. D1 batch() provides a real transaction;
// a failed CHECK guard aborts the entire transaction, including history.
const FIELDS = ["problem_text", "answer_text", "translation_text", "commentary_text"] as const;
type Field = typeof FIELDS[number];
type Storage = Exclude<Field, "translation_text">;
type Target = {question_number: number; target_field: Field};
type Row = {question_id: number; question_number: number; label: string; category: string; problem_text: string; answer_text: string; commentary_text: string};
type Exam = {exam_id: number; university_id: number; university_name: string; year: number; schedule: string};
type Snapshot = {exam: Exam; rows: Row[]; targets: Target[]};
type Change = Target & {question_id: number; storage_field: Storage; before: string; after: string; before_storage: string; after_storage: string; before_hash: string; after_hash: string};
type Helpers = {
  hash: (value: string) => Promise<string>;
  extract: (value: unknown, marker: string) => string;
  replace: (value: unknown, marker: string, replacement: string) => string;
  diff: (before: string, after: string) => unknown;
  issues: (value: string, field: Field) => {severity: string; code: string; message: string}[];
};
const ttl = 24 * 60 * 60 * 1000;
const maxFields = 24;
const maxBytes = 800_000;
const sizeCheck = (value: string) => {
  if (new TextEncoder().encode(value).byteLength > maxBytes) throw new Error("Batch exceeds safe size; select fewer fields");
  return value;
};
const fieldStorage = (field: Field): Storage => field === "translation_text" ? "problem_text" : field;
const targetKey = (t: Target) => t.question_number + ":" + t.target_field;
const positive = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
function parseTargets(raw: unknown, replacements = false): (Target & {replacement_text?: string})[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > maxFields) throw new Error("Select 1–24 explicit major/field targets");
  const seen = new Set<string>();
  return raw.map(x => {
    if (!x || typeof x !== "object" || !positive(x.question_number) || !FIELDS.includes(x.target_field)) throw new Error("Invalid question_number or target_field");
    if (Object.keys(x).some(k => !["question_number", "target_field", ...(replacements ? ["replacement_text"] : [])].includes(k))) throw new Error("Unexpected target property");
    const t = {question_number: x.question_number, target_field: x.target_field as Field};
    if (seen.has(targetKey(t))) throw new Error("Duplicate target");
    seen.add(targetKey(t));
    if (!replacements) return t;
    if (typeof x.replacement_text !== "string" || !x.replacement_text.trim() || x.replacement_text.length > 500_000) throw new Error("replacement_text must be nonempty and within 500000 characters");
    return {...t, replacement_text: x.replacement_text};
  }).sort((a,b) => a.question_number - b.question_number || a.target_field.localeCompare(b.target_field));
}
const schema = [
  "CREATE TABLE IF NOT EXISTS mcp_exam_batch_audits (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, exam_id INTEGER NOT NULL, reason TEXT NOT NULL, snapshot TEXT NOT NULL, proposal TEXT, proposal_hash TEXT, status TEXT NOT NULL CHECK(status IN ('audited','prepared','applied')), expires_at INTEGER NOT NULL, used_at INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')))",
  "CREATE TABLE IF NOT EXISTS mcp_exam_restore_plans (audit_id TEXT PRIMARY KEY, client_id TEXT NOT NULL, selected_change_ids TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))",
  "CREATE TABLE IF NOT EXISTS mcp_exam_batch_guard (guard_key TEXT PRIMARY KEY, ok INTEGER NOT NULL CHECK(ok = 1))",
];
async function init(db: D1Database) { await db.batch(schema.map(sql => db.prepare(sql))); }
const examSql = "SELECT e.id AS exam_id, e.university_id, u.name AS university_name, e.year, e.schedule FROM exams e JOIN universities u ON u.id=e.university_id WHERE e.id=? AND u.hidden=0";
const rowSql = "SELECT id AS question_id, question_number, label, category, problem_text, answer_text, commentary_text FROM questions WHERE exam_id=? AND question_number=?";
const targetText = (row: Row, field: Field, h: Helpers) => field === "translation_text" ? h.extract(row.problem_text, "全訳") : row[field];
const marks = ["全訳","解答","解説"];
const markerCount = (s: string, marker: string) => s.split("{{"+marker+"}}").length - 1;
function storageText(row: Row, field: Field, replacement: string, h: Helpers, explicitTranslation?: string) {
  if (field === "problem_text") {
    for (const marker of marks) {
      if (marker==="全訳" && explicitTranslation!==undefined) {
        if (markerCount(row.problem_text, marker)>1 || markerCount(replacement, marker)!==1 || h.extract(replacement, marker)!==explicitTranslation.trim()) throw new Error("problem_text must contain exactly the explicitly proposed translation_text");
        // Validate the independently selected translation against the original,
        // including marker injection and ambiguous section checks.
        storageText(row,"translation_text",explicitTranslation,h);
        continue;
      }
      if (markerCount(row.problem_text, marker) > 1 || markerCount(replacement, marker) !== markerCount(row.problem_text, marker) || h.extract(row.problem_text, marker) !== h.extract(replacement, marker)) throw new Error("Embedded "+marker+" must not change in problem_text; select its own field or resolve ambiguous storage separately");
    }
    return replacement;
  }
  if (field === "translation_text") {
    if (markerCount(row.problem_text, "全訳") > 1 || /(^|\n)[ \t]*\{\{[^0-9A-Za-z{}\r\n]+\}\}/.test(replacement)) throw new Error("Ambiguous translation section or injected section header");
    const next = h.replace(row.problem_text, "全訳", replacement);
    if (markerCount(next, "全訳") !== 1 || h.extract(next, "全訳") !== replacement.trim()) throw new Error("Translation section does not round-trip");
    for (const marker of ["解答","解説"]) {
      if (markerCount(row.problem_text, marker) !== markerCount(next, marker) || h.extract(row.problem_text, marker) !== h.extract(next, marker)) throw new Error("Translation change would alter another section");
    }
    return next;
  }
  const marker = field === "answer_text" ? "解答" : "解説";
  if (markerCount(row.problem_text, marker)) throw new Error("Embedded "+marker+" conflicts with dedicated storage; resolve separately before batching");
  return replacement;
}
const assertKeys = (a: Record<string, unknown>, keys: string[]) => {
  if (Object.keys(a).some(k => !keys.includes(k))) throw new Error("Unexpected argument");
};
function guard(db: D1Database, key: string, predicate: string, args: (string|number)[]) {
  // NOT NULL + CHECK force a SQL error (not merely zero affected rows).
  return db.prepare("INSERT INTO mcp_exam_batch_guard(guard_key,ok) VALUES (?,CASE WHEN "+predicate+" THEN 1 ELSE 0 END)").bind(key,...args);
}
const examMatch = "EXISTS ("+examSql+" AND e.university_id=? AND u.name=? AND e.year=? AND e.schedule=?)";
const examValues = (e: Exam) => [e.exam_id,e.university_id,e.university_name,e.year,e.schedule];
const rowMatch = "EXISTS (SELECT 1 FROM questions WHERE id=? AND exam_id=? AND question_number=? AND label=? AND category=? AND problem_text=? AND answer_text=? AND commentary_text=?)";
const rowValues = (e: Exam,r: Row) => [r.question_id,e.exam_id,r.question_number,r.label,r.category,r.problem_text,r.answer_text,r.commentary_text];
export const BATCH_NAMES = ["audit_exam_for_correction","prepare_exam_correction","apply_audited_exam_correction"];
const targetProperties = {question_number:{type:"integer",minimum:1},target_field:{type:"string",enum:FIELDS}};
const targetSchema = {type:"object",properties:targetProperties,required:["question_number","target_field"],additionalProperties:false};
const replaceSchema = {type:"object",properties:{...targetProperties,replacement_text:{type:"string",maxLength:500000}},required:["question_number","target_field","replacement_text"],additionalProperties:false};
export const EXAM_BATCH_TOOLS = [
  {name:BATCH_NAMES[0],title:"試験単位の修正前監査",description:"指定試験の明示した大問・フィールド（最大24）を固定し、原文・ハッシュ・検査事項を返す。問題は変更しない。",inputSchema:{type:"object",properties:{exam_id:{type:"integer",minimum:1},targets:{type:"array",minItems:1,maxItems:maxFields,items:targetSchema},reason:{type:"string",minLength:5,maxLength:500}},required:["exam_id","targets","reason"],additionalProperties:false}},
  {name:BATCH_NAMES[1],title:"試験単位の修正差分準備",description:"監査した全対象の修正後全文を指定し、各差分と確認用ハッシュを取得。問題は変更しない。",inputSchema:{type:"object",properties:{audit_id:{type:"string"},replacements:{type:"array",minItems:1,maxItems:maxFields,items:replaceSchema}},required:["audit_id","replacements"],additionalProperties:false}},
  {name:BATCH_NAMES[2],title:"試験単位の監査済み修正適用",description:"全差分確認済みの一回限りの監査を原子的に適用。対象のどれかが変化したら全件中止。confirm=true必須。",inputSchema:{type:"object",properties:{audit_id:{type:"string"},proposal_hash:{type:"string"},confirm:{type:"boolean"}},required:["audit_id","proposal_hash","confirm"],additionalProperties:false}},
];

export async function runExamBatch(name: string, args: Record<string,unknown>, db: D1Database, client: string, h: Helpers, allowRestore = false) {
  if (!client) throw new Error("Reconnect the MCP connection");
  await init(db);
  if (name === BATCH_NAMES[0]) {
    assertKeys(args,["exam_id","targets","reason"]);
    if (!positive(args.exam_id)) throw new Error("exam_id must be positive integer");
    if (typeof args.reason !== "string" || args.reason.trim().length < 5 || args.reason.length > 500) throw new Error("reason must be 5–500 characters");
    const targets = parseTargets(args.targets);
    // Read identity and all explicitly selected majors in one consistent batch.
    const majors = [...new Set(targets.map(t=>t.question_number))];
    const result = await db.batch([db.prepare(examSql).bind(args.exam_id),...majors.map(n=>db.prepare(rowSql).bind(args.exam_id,n))]);
    const exam = result[0].results?.[0] as unknown as Exam;
    if (!exam) throw new Error("Exam not found");
    const rows = result.slice(1).map(r=>r.results?.[0] as unknown as Row);
    if (rows.some(r=>!r)) throw new Error("Selected major not found");
    const snapshot: Snapshot={exam,rows,targets};
    const encoded=sizeCheck(JSON.stringify(snapshot));
    await db.prepare("DELETE FROM mcp_exam_batch_audits WHERE status != 'applied' AND expires_at < ?").bind(Date.now()-7*ttl).run();
    const id=crypto.randomUUID(), expires=Date.now()+ttl;
    await db.prepare("INSERT INTO mcp_exam_batch_audits(id,client_id,exam_id,reason,snapshot,status,expires_at) VALUES (?,?,?,?,?,'audited',?)").bind(id,client,exam.exam_id,args.reason.trim(),encoded,expires).run();
    const fields=await Promise.all(targets.map(async t=>{
      const row=rows.find(r=>r.question_number===t.question_number)!;
      const original_text=targetText(row,t.target_field,h);
      return {...t,question_id:row.question_id,label:row.label,category:row.category,original_text,original_hash:await h.hash(original_text),detected_issues:h.issues(original_text,t.target_field)};
    }));
    return {audit_id:id,status:"audited",exam,expires_at:new Date(expires).toISOString(),fields};
  }
  const id=args.audit_id;
  if (typeof id !== "string" || !id) throw new Error("audit_id required");
  const audit=await db.prepare("SELECT * FROM mcp_exam_batch_audits WHERE id=? AND client_id=?").bind(id,client).first<Record<string,any>>();
  if (!audit) throw new Error("Audit not found for this connection");
  const restorePlan=await db.prepare("SELECT audit_id FROM mcp_exam_restore_plans WHERE audit_id=? AND client_id=?").bind(id,client).first();
  if (!!restorePlan!==allowRestore) throw new Error(restorePlan?"Use apply_exam_restore for a restoration proposal":"Not a restoration proposal");

  if (audit.status==="applied" || audit.used_at!==null) throw new Error("Audit already used");
  if (audit.expires_at<Date.now()) throw new Error("Audit expired; audit again");
  const snapshot=JSON.parse(audit.snapshot) as Snapshot;
  if (name===BATCH_NAMES[1]) {
    assertKeys(args,["audit_id","replacements"]);
    if (audit.status!=="audited") throw new Error("Already prepared; create a new audit to revise the proposal");
    const replacements=parseTargets(args.replacements,true);
    if (JSON.stringify(replacements.map(({question_number,target_field})=>({question_number,target_field})))!==JSON.stringify(snapshot.targets)) throw new Error("Replacement targets must exactly match audit");
    const changes: Change[]=[];
    for (const t of replacements) {
      const row=snapshot.rows.find(r=>r.question_number===t.question_number)!;
      const before=targetText(row,t.target_field,h), after=t.replacement_text!;
      const storage_field=fieldStorage(t.target_field);
      const pairProblem=replacements.find(x=>x.question_number===t.question_number && x.target_field==="problem_text");
      const pairTranslation=replacements.find(x=>x.question_number===t.question_number && x.target_field==="translation_text");
      const before_storage=row[storage_field];
      const after_storage= t.target_field==="translation_text" && pairProblem
        ? storageText(row,"problem_text",pairProblem.replacement_text!,h,after)
        : storageText(row,t.target_field,after,h,t.target_field==="problem_text"?pairTranslation?.replacement_text:undefined);
      if (before===after || (t.target_field==="translation_text" && before===after.trim()) || before_storage===after_storage) throw new Error("Identical replacement; audit only fields to change");
      // Do not accept newly introduced syntax errors relative to original.
      const oldErrors=h.issues(before,t.target_field).filter(x=>x.severity==="error");
      const newErrors=h.issues(after,t.target_field).filter(x=>x.severity==="error");
      if (newErrors.some(x=>newErrors.filter(y=>y.code===x.code).length>oldErrors.filter(y=>y.code===x.code).length)) throw new Error("Replacement introduces validation error: "+newErrors.map(x=>x.code).join(", "));
      changes.push({question_number:t.question_number,target_field:t.target_field,question_id:row.question_id,storage_field,before,after:t.target_field==="translation_text"?after.trim():after,before_storage,after_storage,before_hash:await h.hash(before_storage),after_hash:await h.hash(after_storage)});
    }
    const encoded=sizeCheck(JSON.stringify(changes));
    const hash=await h.hash(JSON.stringify([id,audit.snapshot,encoded]));
    const result=await db.prepare("UPDATE mcp_exam_batch_audits SET status='prepared',proposal=?,proposal_hash=? WHERE id=? AND client_id=? AND status='audited' AND used_at IS NULL AND expires_at>=?").bind(encoded,hash,id,client,Date.now()).run();
    if(Number(result.meta.changes)!==1) throw new Error("Audit changed; prepare aborted");
    return {audit_id:id,exam:snapshot.exam,status:"prepared",proposal_hash:hash,confirmation_required:true,diffs:changes.map(c=>({question_number:c.question_number,target_field:c.target_field,before_hash:c.before_hash,after_hash:c.after_hash,diff:h.diff(c.before,c.after)}))};
  }
  if (name!==BATCH_NAMES[2]) throw new Error("Unknown batch tool");
  assertKeys(args,["audit_id","proposal_hash","confirm"]);
  if(args.confirm!==true || typeof args.proposal_hash!=="string") throw new Error("Explicit confirm=true and proposal_hash required");
  if(audit.status!=="prepared" || audit.proposal_hash!==args.proposal_hash || await h.hash(JSON.stringify([id,audit.snapshot,audit.proposal]))!==args.proposal_hash) throw new Error("Prepared proposal hash mismatch");
  const changes=JSON.parse(audit.proposal) as Change[];
  // All guards and writes execute in one D1 batch transaction. If any CHECK,
  // foreign key, uniqueness, or DML error occurs, D1 rolls back everything.
  const now=Date.now(), transaction=crypto.randomUUID();
  const s: D1PreparedStatement[]=[];
  s.push(guard(db,transaction+":audit","EXISTS (SELECT 1 FROM mcp_exam_batch_audits WHERE id=? AND client_id=? AND status='prepared' AND used_at IS NULL AND proposal_hash=? AND expires_at>=?)",[id,client,args.proposal_hash,now]));
  s.push(guard(db,transaction+":exam",examMatch,examValues(snapshot.exam)));
  for(const row of snapshot.rows) s.push(guard(db,transaction+":row:"+row.question_id,rowMatch,rowValues(snapshot.exam,row)));
  const afterRows=snapshot.rows.map(r=>({...r}));
  for (const c of changes) {
    if (!FIELDS.includes(c.target_field) || fieldStorage(c.target_field)!==c.storage_field) throw new Error("Invalid stored target");
    const row=afterRows.find(r=>r.question_id===c.question_id)!;
    const original=snapshot.rows.find(r=>r.question_id===c.question_id)!;
    if (original[c.storage_field]!==c.before_storage) throw new Error("Invalid stored original");
    if (row[c.storage_field]!==c.before_storage && row[c.storage_field]!==c.after_storage) throw new Error("Inconsistent shared storage proposal");
    row[c.storage_field]=c.after_storage;
  }
  for(const row of afterRows) {
    const selected=[...new Map(changes.filter(c=>c.question_id===row.question_id).map(c=>[c.storage_field,c])).values()];
    s.push(db.prepare("UPDATE questions SET "+selected.map(c=>c.storage_field+"=?").join(",")+" WHERE id=? AND exam_id=?").bind(...selected.map(c=>c.after_storage),row.question_id,snapshot.exam.exam_id));
  }
  for(const row of afterRows) s.push(guard(db,transaction+":after:"+row.question_id,rowMatch,rowValues(snapshot.exam,row)));
  const written=[];
  for(const [i,c] of changes.entries()) {
    const childAudit=id+":"+i, changeId=crypto.randomUUID();
    s.push(db.prepare("INSERT INTO mcp_question_audits (id,client_id,question_id,exam_id,question_number,target_field,storage_field,reason,issue_codes,original_target_text,original_storage_text,original_storage_hash,proposed_target_text,proposed_storage_text,proposal_hash,status,expires_at,prepared_at,used_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'applied',?,?,?)").bind(childAudit,client,c.question_id,snapshot.exam.exam_id,c.question_number,c.target_field,c.storage_field,audit.reason,"[]",c.before,c.before_storage,c.before_hash,c.after,c.after_storage,c.after_hash,audit.expires_at,now,now));
    s.push(db.prepare("INSERT INTO mcp_question_changes(id,audit_id,client_id,question_id,exam_id,question_number,target_field,storage_field,reason,before_text,after_text,before_hash,after_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(changeId,childAudit,client,c.question_id,snapshot.exam.exam_id,c.question_number,c.target_field,c.storage_field,audit.reason,c.before_storage,c.after_storage,c.before_hash,c.after_hash));
    written.push({change_id:changeId,question_number:c.question_number,target_field:c.target_field,before_hash:c.before_hash,after_hash:c.after_hash});
  }
  s.push(db.prepare("UPDATE mcp_exam_batch_audits SET status='applied',used_at=? WHERE id=? AND client_id=? AND status='prepared' AND used_at IS NULL").bind(now,id,client));
  s.push(guard(db,transaction+":consumed","EXISTS (SELECT 1 FROM mcp_exam_batch_audits WHERE id=? AND client_id=? AND status='applied' AND used_at=?)",[id,client,now]));
  s.push(db.prepare("DELETE FROM mcp_exam_batch_guard WHERE substr(guard_key,1,?)=?").bind(transaction.length+1,transaction+":"));
  try { await db.batch(s); } catch(error) {
    // An ambiguous transport failure might occur after commit; never replay the
    // proposal blindly. A consumed audit and its durable child history prove it.
    const state=await db.prepare("SELECT status,used_at FROM mcp_exam_batch_audits WHERE id=? AND client_id=?").bind(id,client).first<{status:string;used_at:number|null}>().catch(()=>null);
    if(state?.status==="applied") throw new Error("Batch may have committed: audit is consumed; verify correction history and current data before any new audit");
    throw new Error("Batch not verified: transaction rejected or communication failed; audit again only after checking current data. "+(error instanceof Error?error.message:String(error)));
  }
  return {success:true,audit_id:id,exam:snapshot.exam,applied_at:new Date(now).toISOString(),audit_consumed:true,changes:written};
}

// Restore from actual retained history snapshots. This is deliberately a
// separate preparation path, but uses the same atomic apply/CAS/history engine.
type Historic = {id:string;audit_id:string;question_id:number;exam_id:number;question_number:number;target_field:Field;storage_field:Storage;before_text:string;after_text:string;before_hash:string;after_hash:string;created_at:string};
export const RESTORE_NAMES=["prepare_exam_restore","apply_exam_restore"];
export const EXAM_RESTORE_TOOLS=[
 {name:RESTORE_NAMES[0],title:"過去版の復元差分準備",description:"試験の正確な識別情報と明示した変更履歴ID（最大24）から実際に保存されている修正前の値だけを取り出し、現在と照合して復元差分を準備する。現在値が履歴の変更後と一致しなければ拒否。本文と全訳の共有カラムは明示して整合させる。",inputSchema:{type:"object",properties:{exam_id:{type:"integer",minimum:1},university_name:{type:"string"},year:{type:"integer"},schedule:{type:"string"},change_ids:{type:"array",minItems:1,maxItems:maxFields,items:{type:"string"}},reason:{type:"string",minLength:5,maxLength:500},include_embedded_translation:{type:"boolean",description:"旧履歴の問題全文に含まれる全訳も同時復元することを明示する場合のみtrue"}},required:["exam_id","university_name","year","schedule","change_ids","reason"],additionalProperties:false}},
 {name:RESTORE_NAMES[1],title:"監査済み過去版を復元",description:"復元差分全体の確認後、audit_id、proposal_hash、confirm=trueで一回だけ原子的に復元する。別フィールド・大問の値は変えず、現在の競合があれば全件中止し、新たな変更履歴を記録する。",inputSchema:{type:"object",properties:{audit_id:{type:"string"},proposal_hash:{type:"string"},confirm:{type:"boolean"}},required:["audit_id","proposal_hash","confirm"],additionalProperties:false}}
];
export async function runExamRestore(name:string,args:Record<string,unknown>,db:D1Database,client:string,h:Helpers){
 if(!client)throw Error("Reconnect the MCP connection");
 await init(db);
 if(name===RESTORE_NAMES[1]) {
   const plan=await db.prepare("SELECT selected_change_ids FROM mcp_exam_restore_plans WHERE audit_id=? AND client_id=?").bind(args.audit_id,client).first<{selected_change_ids:string}>();
   if(!plan)throw Error("Restoration proposal not found for this connection");
   const selected=JSON.parse(plan.selected_change_ids);
   const result=await runExamBatch(BATCH_NAMES[2],args,db,client,h,true);
   return {...result,restored_from_change_ids:selected};
 }
 if(name!==RESTORE_NAMES[0])throw Error("Unknown restore tool");
 assertKeys(args,["exam_id","university_name","year","schedule","change_ids","reason","include_embedded_translation"]);
 if(!positive(args.exam_id)||typeof args.reason!=="string"||args.reason.trim().length<5||args.reason.length>500)throw Error("Exact exam_id and reason required");
 if(args.include_embedded_translation!==undefined&&typeof args.include_embedded_translation!=="boolean")throw Error("Invalid include_embedded_translation");
 if(!Array.isArray(args.change_ids)||!args.change_ids.length||args.change_ids.length>maxFields||
    args.change_ids.some(x=>typeof x!=="string"||!x.length||x.length>120)||new Set(args.change_ids).size!==args.change_ids.length)throw Error("Select 1–24 unique exact history change IDs");
 const selected=args.change_ids as string[];
 const history=await db.prepare("SELECT * FROM mcp_question_changes WHERE id IN ("+selected.map(()=>"?").join(",")+")").bind(...selected).all<Historic>();
 if(history.results.length!==selected.length)throw Error("History snapshot unavailable for one or more change IDs; cannot reconstruct from a hash or guess");
 const historic=history.results;
 const keys=new Set<string>();
 for(const r of historic){
   if(r.exam_id!==args.exam_id||!FIELDS.includes(r.target_field)||r.storage_field!==fieldStorage(r.target_field)||!positive(r.question_id)||!positive(r.question_number))throw Error("History belongs to another exam or invalid storage target");
   if(keys.has(targetKey(r)))throw Error("Multiple historical versions of the same logical field cannot be restored together");
   keys.add(targetKey(r));
   if(typeof r.before_text!=="string"||typeof r.after_text!=="string"||r.before_text===r.after_text||
      await h.hash(r.before_text)!==r.before_hash||await h.hash(r.after_text)!==r.after_hash)throw Error("Historic full snapshot missing or hash mismatch; cannot restore");
 }
 const majors=[...new Set(historic.map(r=>r.question_number))].sort((a,b)=>a-b);
 const result=await db.batch([db.prepare(examSql).bind(args.exam_id),...majors.map(n=>db.prepare(rowSql).bind(args.exam_id,n))]);
 const exam=result[0].results?.[0] as unknown as Exam;
 if(!exam||exam.university_name!==args.university_name||exam.year!==args.year||exam.schedule!==args.schedule)throw Error("Exact current exam identity mismatch");
 const rows=result.slice(1).map(r=>r.results?.[0] as unknown as Row);
 if(rows.some(r=>!r))throw Error("Historical major no longer exists");
 const changes:Change[]=[];
 const extraDiffs:{question_number:number;target_field:Field;diff:unknown;note:string}[]=[];
 for(const r of historic.sort((a,b)=>a.question_number-b.question_number||a.target_field.localeCompare(b.target_field))){
   const row=rows.find(x=>x.question_number===r.question_number)!;
   if(row.question_id!==r.question_id)throw Error("Historical major ID no longer matches current major");
   const field=r.target_field,storage_field=r.storage_field,current=row[storage_field];
   let before=targetText(row,field,h),after=r.before_text,after_storage=r.before_text;
   const sameStorage=historic.filter(x=>x.question_number===r.question_number&&x.storage_field===storage_field);
   const pair=sameStorage.length===2&&sameStorage.some(x=>x.target_field==="problem_text")&&sameStorage.some(x=>x.target_field==="translation_text");
   if(sameStorage.length>1&&(!pair||sameStorage.some(x=>x.before_text!==r.before_text||x.after_text!==r.after_text)))throw Error("Coupled restore history must have identical before/after snapshots");
   if(field==="translation_text"){
     const oldBefore=h.extract(r.before_text,"全訳"),oldAfter=h.extract(r.after_text,"全訳");
     if(markerCount(r.before_text,"全訳")>1||markerCount(r.after_text,"全訳")>1||markerCount(current,"全訳")>1||oldBefore===oldAfter)throw Error("Historic translation snapshot is ambiguous or unchanged");
     if(before!==oldAfter)throw Error("Current translation differs from the historical after-text; refusing to overwrite newer translation");
     after=oldBefore;
     if(pair){
       if(current!==r.after_text)throw Error("Combined problem/translation restoration requires exact after-text for shared storage");
     }else{
       // Restore the shared storage verbatim only when the old operation
       // changed translation alone and its complete after-text still matches.
       const wasTranslationOnly=h.replace(r.before_text,"全訳",oldAfter)===r.after_text;
       if(current===r.after_text&&wasTranslationOnly)after_storage=r.before_text;
       else {
         if(markerCount(r.before_text,"全訳")!==1)throw Error("Cannot safely remove the old absent translation marker while preserving newer problem changes; inspect shared problem text separately");
         after_storage=storageText(row,"translation_text",after,h);
       }
     }
   }else{
     if(current!==r.after_text)throw Error("Current target differs from the historical after-text; refusing to overwrite newer edits");
     if(field==="problem_text"){
       for(const marker of ["解答","解説"]) {
         if(markerCount(r.before_text,marker)>1||markerCount(r.before_text,marker)!==markerCount(r.after_text,marker)||h.extract(r.before_text,marker)!==h.extract(r.after_text,marker))throw Error("Historical problem restore would alter an embedded answer/commentary; resolve duplicated storage separately");
       }
       if(markerCount(r.before_text,"全訳")>1||markerCount(r.after_text,"全訳")>1)throw Error("Ambiguous historical translation section");
       const embeddedChanged=markerCount(r.before_text,"全訳")!==markerCount(r.after_text,"全訳")||h.extract(r.before_text,"全訳")!==h.extract(r.after_text,"全訳");
       if(embeddedChanged&&!pair){
         if(args.include_embedded_translation!==true)throw Error("Historical problem includes a translation change; select matching translation history or explicitly include_embedded_translation=true");
         extraDiffs.push({question_number:r.question_number,target_field:"translation_text",diff:h.diff(h.extract(r.after_text,"全訳"),h.extract(r.before_text,"全訳")),note:"Embedded translation restored with explicitly selected whole problem history"});
       }
     }else if(markerCount(row.problem_text,field==="answer_text"?"解答":"解説"))throw Error("Embedded and dedicated answer/commentary coexist; resolve separately");
   }
   if(current===after_storage)throw Error("Restore target is already at the selected prior state");
   changes.push({question_number:r.question_number,target_field:field,question_id:r.question_id,storage_field,before,after,before_storage:current,after_storage,before_hash:await h.hash(current),after_hash:await h.hash(after_storage)});
 }
 const targets=changes.map(c=>({question_number:c.question_number,target_field:c.target_field}));
 const snapshot:Snapshot={exam,rows,targets};
 const encodedSnapshot=sizeCheck(JSON.stringify(snapshot)),encoded=sizeCheck(JSON.stringify(changes));
 const auditId=crypto.randomUUID(),expires=Date.now()+ttl;
 const proposalHash=await h.hash(JSON.stringify([auditId,encodedSnapshot,encoded]));
 await db.batch([
   db.prepare("DELETE FROM mcp_exam_batch_audits WHERE status != 'applied' AND expires_at < ?").bind(Date.now()-7*ttl),
   db.prepare("DELETE FROM mcp_exam_restore_plans WHERE NOT EXISTS(SELECT 1 FROM mcp_exam_batch_audits a WHERE a.id=mcp_exam_restore_plans.audit_id)")
 ]);
 const reason="Restore "+selected.join(", ")+": "+args.reason.trim();
 if(reason.length>4000)throw Error("Restore reason exceeds history size");
 await db.batch([
   db.prepare("INSERT INTO mcp_exam_batch_audits(id,client_id,exam_id,reason,snapshot,proposal,proposal_hash,status,expires_at) VALUES (?,?,?,?,?,?,?,'prepared',?)").bind(auditId,client,exam.exam_id,reason,encodedSnapshot,encoded,proposalHash,expires),
   db.prepare("INSERT INTO mcp_exam_restore_plans(audit_id,client_id,selected_change_ids) VALUES (?,?,?)").bind(auditId,client,JSON.stringify(selected))
 ]);
 return {audit_id:auditId,exam,status:"prepared",proposal_hash:proposalHash,expires_at:new Date(expires).toISOString(),confirmation_required:true,
  restored_from_change_ids:selected,diffs:[...changes.map(c=>({question_number:c.question_number,target_field:c.target_field,before_hash:c.before_hash,after_hash:c.after_hash,diff:h.diff(c.before,c.after),historic_validation_warnings:h.issues(c.after,c.target_field)})),...extraDiffs],
  note:"No canonical question has changed. Review exact rollback diff—including any explicit embedded translation—before applying."};
}
