// Durable append-only review ledger, separate from question corrections.
// A recorded review is an explicit reviewer attestation, not automatic proof.
import { getExamSource, EXAM_SOURCE_SCHEMA } from "./exam-sources";
import { listedExamSql } from "./university-index";
const MODES=["regular_exam","two_hour_major"] as const;
type Mode=typeof MODES[number];
const STATUSES=["complete","partial","pending","placeholder"] as const;
const FIELDS=["problem_text","answer_text","commentary_text","translation_text"] as const;
const SOURCE_STATES=["verified","partial","unavailable"] as const;
const RENDER_LEVELS=["not_checked","static","actual_preview","actual_pdf"] as const;
type Exam={exam_id:number;university_id:number;university_name:string;year:number;schedule:string};
type Question={id:number;question_number:number;label:string;category:string;problem_text:string;answer_text:string;commentary_text:string};
type RawSource={source_id:string;revision:number;locator:string;page_ranges:string;university_name:string;year:number;schedule:string;provider:string;document_role:string;page_count:number|null;verification_note:string;verified_at:string;title:string};
type Source={source_id:string;revision:number;document_role:string;provider:string;page_ranges:{question_number:number;role:string;start_page:number;end_page:number}[]};
type Hasher=(s:string)=>Promise<string>;
type Snapshot={exam:Exam;rows:Question[];rawSources:RawSource[];sources:Source[];majorHashes:{question_number:number;question_id:number;label:string;category:string;major_hash:string}[];data_hash:string;source_hash:string};
const schema=[
  `CREATE TABLE IF NOT EXISTS mcp_exam_reviews (
    exam_id INTEGER NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('regular_exam','two_hour_major')),
    revision INTEGER NOT NULL CHECK(revision>0), review_id TEXT NOT NULL UNIQUE, actor_client_id TEXT NOT NULL,
    identity_json TEXT NOT NULL, data_hash TEXT NOT NULL, source_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('complete','partial','pending','placeholder')),
    coverage_json TEXT NOT NULL, renderer_json TEXT NOT NULL, tasks_json TEXT NOT NULL,
    summary TEXT NOT NULL, meaningful_changes TEXT NOT NULL, reviewed_at TEXT NOT NULL,
    PRIMARY KEY(exam_id,mode,revision))`,
  `CREATE TABLE IF NOT EXISTS mcp_exam_review_guard (guard_key TEXT PRIMARY KEY, ok INTEGER NOT NULL CHECK(ok=1))`,
  EXAM_SOURCE_SCHEMA
];
export const REVIEW_SCHEMA_SQL=schema.slice(0,2);
const positive=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
const integer=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
function str(v:unknown,name:string,max=1000,allowEmpty=false){if(typeof v!=="string"||v.length>max||(!allowEmpty&&!v.trim()))throw Error("Invalid "+name);return v.trim();}
function exactKeys(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error("Unexpected or invalid argument");return v as Record<string,unknown>;}
function mode(v:unknown):Mode{if(!MODES.includes(v as Mode))throw Error("Explicit review mode required");return v as Mode;}
function id(args:Record<string,unknown>){if(!positive(args.exam_id))throw Error("Exact positive exam_id required");return Number(args.exam_id);}
async function init(db:D1Database){await db.batch(schema.map(s=>db.prepare(s)));}
const examSql="SELECT e.id AS exam_id,e.university_id,u.name AS university_name,e.year,e.schedule FROM exams e JOIN universities u ON u.id=e.university_id WHERE e.id=? AND u.hidden=0";
const rowSql="SELECT id,question_number,label,category,problem_text,answer_text,commentary_text FROM questions WHERE exam_id=? ORDER BY question_number,id";
const sourcesSql="SELECT source_id,revision,locator,page_ranges,university_name,year,schedule,provider,document_role,page_count,verification_note,verified_at,title FROM exam_original_sources WHERE exam_id=? ORDER BY source_id";
const identity=(e:Exam)=>JSON.stringify(e);
async function snapshot(db:D1Database,examId:number,hash:Hasher):Promise<Snapshot>{
  const read=await db.batch([db.prepare(examSql).bind(examId),db.prepare(rowSql).bind(examId),db.prepare(sourcesSql).bind(examId)]);
  const exam=read[0].results?.[0] as unknown as Exam;if(!exam)throw Error("Exam not found");
  const rows=read[1].results as unknown as Question[],rawSources=read[2].results as unknown as RawSource[];
  // Registry supplies exact source IDs, revisions and page spans, including its
  // verified public catalog. Never expose its private provider locator here.
  const registry=await getExamSource(db,{exam_id:examId});
  const after=await db.prepare(sourcesSql).bind(examId).all();
  if(JSON.stringify(after.results)!==JSON.stringify(rawSources)||registry.exam.university_name!==exam.university_name||registry.exam.year!==exam.year||registry.exam.schedule!==exam.schedule)throw Error("Exam/source changed during snapshot; retry");
  const sources=registry.sources.map(s=>({source_id:s.source_id,revision:s.revision,document_role:s.document_role,provider:s.provider,page_ranges:s.page_ranges})).sort((a,b)=>a.source_id.localeCompare(b.source_id));
  const majorHashes=await Promise.all(rows.map(async r=>({question_number:r.question_number,question_id:r.id,label:r.label,category:r.category,major_hash:await hash(JSON.stringify(r))})));
  return {exam,rows,rawSources,sources,majorHashes,data_hash:await hash(JSON.stringify([exam,majorHashes])),source_hash:await hash(JSON.stringify([rawSources,sources]))};
}
async function latest(db:D1Database,exam_id:number,m:Mode){
  return db.prepare("SELECT * FROM mcp_exam_reviews WHERE exam_id=? AND mode=? ORDER BY revision DESC LIMIT 1").bind(exam_id,m).first<Record<string,any>>();
}
function publicReview(row:Record<string,any>|null){
  if(!row)return null;
  return {review_id:row.review_id,revision:row.revision,mode:row.mode,status:row.status,reviewed_at:row.reviewed_at,exam:JSON.parse(row.identity_json),data_hash:row.data_hash,source_hash:row.source_hash,coverage:JSON.parse(row.coverage_json),renderer:JSON.parse(row.renderer_json),unverified_tasks:JSON.parse(row.tasks_json),summary:row.summary,meaningful_changes:row.meaningful_changes};
}
async function state(db:D1Database,s:Snapshot,m:Mode,client:string,hash:Hasher){
  const last=await latest(db,s.exam.exam_id,m);
  const current=last?.data_hash===s.data_hash&&last?.source_hash===s.source_hash&&last?.identity_json===identity(s.exam);
  const excluded=!!(current&&last?.status==="placeholder");
  let reviewed:number[]=[];
  if(m==="regular_exam"){
    if(current&&last?.status==="complete")reviewed=s.majorHashes.map(q=>q.question_number);
    else if(current&&last) reviewed=JSON.parse(last.coverage_json).filter((c:any)=>c.verified_complete).map((c:any)=>Number(c.question_number));
  }else{
    // Cumulative two-hour major checks remain valid only for exact major
    // bytes + current source mapping + exam identity. A later partial attempt
    // for a major supersedes its earlier verified record.
    const claims=await db.prepare(`SELECT json_extract(j.value,'$.question_number') AS n,
      json_extract(j.value,'$.major_hash') AS major_hash,
      json_extract(j.value,'$.verified_complete') AS verified_complete, r.revision
      FROM mcp_exam_reviews r, json_each(r.coverage_json) j
      WHERE r.exam_id=? AND r.mode=? AND r.identity_json=? AND r.source_hash=? ORDER BY r.revision DESC`)
      .bind(s.exam.exam_id,m,identity(s.exam),s.source_hash).all<{n:number;major_hash:string;verified_complete:number;revision:number}>();
    const newest=new Map<number,typeof claims.results[number]>();
    for(const claim of claims.results)if(!newest.has(claim.n))newest.set(claim.n,claim);
    reviewed=s.majorHashes.filter(q=>{const c=newest.get(q.question_number);return c?.verified_complete===1&&c.major_hash===q.major_hash;}).map(q=>q.question_number);
  }
  const pending=s.majorHashes.map(q=>q.question_number).filter(n=>!reviewed.includes(n));
  const revision=Number(last?.revision||0);
  return {exam:s.exam,mode:m,revision,data_hash:s.data_hash,source_hash:s.source_hash,
    state_hash:await hash(JSON.stringify([s.exam,m,revision,s.data_hash,s.source_hash,client])),
    majors:s.majorHashes,source_mappings:s.sources,latest_review:publicReview(last),
    state:excluded?"placeholder":m==="regular_exam"&&current&&last?.status==="complete"?"complete":m==="two_hour_major"&&reviewed.length===s.majorHashes.length&&reviewed.length?"all_majors_reviewed":last?(current?(last.status==="pending"?"pending":"partial"):"stale"):"unreviewed",
    exam_complete:!!(m==="regular_exam"&&current&&last?.status==="complete"),reviewed_major_numbers:reviewed,pending_major_numbers:excluded?[]:pending,
    source_note:"Review records are caller attestations; a source mapping alone is not proof of original comparison."};
}
function guard(db:D1Database,key:string,condition:string,values:unknown[]){
 return db.prepare("INSERT INTO mcp_exam_review_guard(guard_key,ok) VALUES (?,CASE WHEN "+condition+" THEN 1 ELSE 0 END)").bind(key,...values);
}
async function append(db:D1Database,args:Record<string,unknown>,client:string,hash:Hasher){
  exactKeys(args,["exam_id","university_name","year","schedule","mode","expected_revision","state_hash","status","coverage","renderer","unverified_tasks","summary","meaningful_changes","confirm"]);
  const examId=id(args),m=mode(args.mode); if(args.confirm!==true||!integer(args.expected_revision)||!STATUSES.includes(args.status as any))throw Error("Explicit status, expected_revision and confirm=true required");
  const s=await snapshot(db,examId,hash),st=await state(db,s,m,client,hash);
  if(args.university_name!==s.exam.university_name||args.year!==s.exam.year||args.schedule!==s.exam.schedule)throw Error("Exact exam identity mismatch");
  if(args.expected_revision!==st.revision||args.state_hash!==st.state_hash)throw Error("Review or exam/source state changed or belongs to another connection; read state again");
  const status=args.status as typeof STATUSES[number];
  const summary=str(args.summary,"summary",2000),meaningful_changes=str(args.meaningful_changes,"meaningful_changes",1000,true);
  if(!Array.isArray(args.unverified_tasks)||args.unverified_tasks.length>30)throw Error("Explicit unverified_tasks array required");
  const tasks=args.unverified_tasks.map(x=>str(x,"unverified task",500));
  const rend=exactKeys(args.renderer,["level","note"]);
  if(!RENDER_LEVELS.includes(rend.level as any))throw Error("Invalid renderer verification level");
  const renderer={level:rend.level,note:str(rend.note,"renderer note",1000,rend.level==="not_checked")};
  if(!Array.isArray(args.coverage)||args.coverage.length>100)throw Error("Explicit major coverage required");
  const seen=new Set<number>();
  const coverage=args.coverage.map(raw=>{
    const c=exactKeys(raw,["question_number","source_status","checked_fields","source_refs","note"]);
    if(!positive(c.question_number)||seen.has(Number(c.question_number))||!SOURCE_STATES.includes(c.source_status as any))throw Error("Invalid or duplicate major coverage");
    const n=Number(c.question_number),major=s.majorHashes.find(q=>q.question_number===n);if(!major)throw Error("Major not in exact exam");seen.add(n);
    if(!Array.isArray(c.checked_fields)||c.checked_fields.some(f=>!FIELDS.includes(f as any))||new Set(c.checked_fields).size!==c.checked_fields.length)throw Error("Invalid checked_fields");
    if(!Array.isArray(c.source_refs)||c.source_refs.length>30)throw Error("Invalid source_refs");
    let questionEvidence=false;
    const refs=c.source_refs.map(rawRef=>{
      const r=exactKeys(rawRef,["source_id","revision","role","start_page","end_page"]);
      const source=s.sources.find(x=>x.source_id===r.source_id&&x.revision===r.revision);
      if(!source||!positive(r.start_page)||!positive(r.end_page)||Number(r.end_page)<Number(r.start_page))throw Error("Unknown/stale source revision or invalid pages");
      if(!source.page_ranges.some(p=>p.question_number===n&&p.role===r.role&&p.start_page<=Number(r.start_page)&&p.end_page>=Number(r.end_page)))throw Error("Source evidence range is not mapped for this exact major/role");
      if(r.role==="question")questionEvidence=true;
      return {source_id:r.source_id,revision:r.revision,role:r.role,start_page:r.start_page,end_page:r.end_page};
    });
    if(c.source_status==="verified"&&!questionEvidence)throw Error("Verified source requires registered question-role page evidence; mapping alone is not proof");
    if(c.source_status==="unavailable"&&refs.length)throw Error("Unavailable source cannot include verified page references");
    const verified_complete=c.source_status==="verified"&&c.checked_fields.length===FIELDS.length;
    return {...major,source_status:c.source_status,checked_fields:c.checked_fields,source_refs:refs,note:str(c.note,"coverage note",1000),verified_complete};
  }).sort((a,b)=>a.question_number-b.question_number);
  if(status==="complete"&&(!coverage.length||coverage.some(c=>!c.verified_complete)||tasks.length||m==="regular_exam"&&coverage.length!==s.rows.length))throw Error("Complete review requires verified original page evidence and all four field checks for all applicable majors, with no unverified tasks");
  if(status==="partial"&&!coverage.length)throw Error("Partial review needs at least one explicitly checked major");
  if(status==="placeholder"&&(coverage.length||tasks.length))throw Error("Placeholder requires explicit explanatory summary, empty coverage and no unverified tasks");
  if(status==="placeholder"&&summary.length<15)throw Error("Explain the verified non-exam placeholder");
  const revision=st.revision+1, reviewId=crypto.randomUUID(),key=reviewId+":", now=new Date().toISOString();
  const statements:D1PreparedStatement[]=[
    guard(db,key+"identity","EXISTS ("+examSql+" AND e.university_id=? AND u.name=? AND e.year=? AND e.schedule=?)",[examId,s.exam.university_id,s.exam.university_name,s.exam.year,s.exam.schedule]),
    guard(db,key+"revision","COALESCE((SELECT MAX(revision) FROM mcp_exam_reviews WHERE exam_id=? AND mode=?),0)=?",[examId,m,st.revision]),
    guard(db,key+"question_count","(SELECT COUNT(*) FROM questions WHERE exam_id=?)=?",[examId,s.rows.length]),
    guard(db,key+"source_count","(SELECT COUNT(*) FROM exam_original_sources WHERE exam_id=?)=?",[examId,s.rawSources.length])
  ];
  for(const r of s.rows)statements.push(guard(db,key+"q"+r.id,"EXISTS(SELECT 1 FROM questions WHERE exam_id=? AND id=? AND question_number=? AND label=? AND category=? AND problem_text=? AND answer_text=? AND commentary_text=?)",[examId,r.id,r.question_number,r.label,r.category,r.problem_text,r.answer_text,r.commentary_text]));
  for(const r of s.rawSources)statements.push(guard(db,key+"s"+r.source_id,"EXISTS(SELECT 1 FROM exam_original_sources WHERE exam_id=? AND source_id=? AND revision=? AND locator=? AND page_ranges=? AND university_name=? AND year=? AND schedule=? AND provider=? AND document_role=? AND page_count IS ? AND verification_note=? AND verified_at=? AND title=?)",[examId,r.source_id,r.revision,r.locator,r.page_ranges,r.university_name,r.year,r.schedule,r.provider,r.document_role,r.page_count,r.verification_note,r.verified_at,r.title]));
  statements.push(db.prepare("INSERT INTO mcp_exam_reviews(exam_id,mode,revision,review_id,actor_client_id,identity_json,data_hash,source_hash,status,coverage_json,renderer_json,tasks_json,summary,meaningful_changes,reviewed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(examId,m,revision,reviewId,client,identity(s.exam),s.data_hash,s.source_hash,status,JSON.stringify(coverage),JSON.stringify(renderer),JSON.stringify(tasks),summary,meaningful_changes,now));
  statements.push(db.prepare("DELETE FROM mcp_exam_review_guard WHERE substr(guard_key,1,?)=?").bind(key.length,key));
  try{await db.batch(statements)}catch{throw Error("Review append not verified; state may have changed or communication failed. Read review history/state again before retrying.");}
  return {success:true,review_id:reviewId,revision,exam:s.exam,mode:m,status,exam_complete:m==="regular_exam"&&status==="complete",reviewed_at:now};
}
const filterKeys=["university_name","year_from","year_to","schedule","exclude_universities","include_legacy","limit","cursor"];
function cursorEncode(v:unknown){return btoa(JSON.stringify(v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
function cursorDecode(v:unknown){if(typeof v!=="string"||v.length>1000)throw Error("Invalid cursor");try{return JSON.parse(atob(v.replace(/-/g,"+").replace(/_/g,"/")))}catch{throw Error("Invalid cursor");}}
async function inventory(db:D1Database,args:Record<string,unknown>,hash:Hasher,pending:boolean){
  exactKeys(args,pending?[...filterKeys,"mode"]:filterKeys);
  let filters:Record<string,unknown>={}, clauses=["u.hidden=0"], vals:(string|number)[]=[];
  if(args.include_legacy!==undefined&&typeof args.include_legacy!=="boolean")throw Error("Invalid include_legacy");
  if(!args.include_legacy)clauses.push(listedExamSql);
  filters.include_legacy=!!args.include_legacy;
  for(const f of ["university_name","schedule"]){if(args[f]!==undefined){filters[f]=str(args[f],f,120);clauses.push(f==="university_name"?"u.name=?":"e.schedule=?");vals.push(String(filters[f]));}}
  for(const f of ["year_from","year_to"]){if(args[f]!==undefined){if(!integer(args[f]))throw Error("Invalid year filter");filters[f]=args[f];clauses.push(f==="year_from"?"e.year>=?":"e.year<=?");vals.push(Number(args[f]));}}
  if(Number(filters.year_from||0)>Number(filters.year_to??9999))throw Error("Invalid year range");
  if(args.exclude_universities!==undefined){
    if(!Array.isArray(args.exclude_universities)||args.exclude_universities.length>30)throw Error("Invalid exclusions");
    const excludes=[...new Set(args.exclude_universities.map(x=>str(x,"excluded university",120)))].sort();
    filters.exclude_universities=excludes;
    if(excludes.length){clauses.push("u.name NOT IN ("+excludes.map(()=>"?").join(",")+")");vals.push(...excludes);}
  }
  if(pending)filters.mode=mode(args.mode);
  const filterHash=await hash(JSON.stringify(filters));
  const max=await db.prepare("SELECT COALESCE(MAX(id),0) AS anchor FROM exams").first<{anchor:number}>();
  let anchor=Number(max?.anchor||0),after=0;
  if(args.cursor!==undefined){const c=cursorDecode(args.cursor);if(!integer(c.anchor)||!integer(c.after)||c.after>c.anchor||c.filter!==filterHash||c.anchor>anchor)throw Error("Cursor does not match these filters or inventory");anchor=c.anchor;after=c.after;}
  const pageSize=args.limit===undefined?(pending?5:50):Number(args.limit);
  if(!positive(args.limit===undefined?pageSize:args.limit)||pageSize>(pending?5:100))throw Error("Invalid page limit");
  const rows=await db.prepare(`SELECT e.id AS exam_id,e.university_id,u.name AS university_name,e.year,e.schedule,
    (SELECT COUNT(*) FROM questions q WHERE q.exam_id=e.id) AS major_count
    FROM exams e JOIN universities u ON u.id=e.university_id
    WHERE ${clauses.join(" AND ")} AND e.id>? AND e.id<=? ORDER BY e.id ASC LIMIT ?`).bind(...vals,after,anchor,pageSize+1).all<Exam&{major_count:number}>();
  const scanned=rows.results.slice(0,pageSize),more=rows.results.length>pageSize;
  return {scanned,anchor,more,next_cursor:more?cursorEncode({anchor,after:scanned.at(-1)!.exam_id,filter:filterHash}):null,filters};
}
export const REVIEW_NAMES=["get_exam_review_state","append_exam_review","list_exam_review_history","list_pending_exam_reviews","list_exam_inventory"];
const enumProp=(items:readonly string[])=>({type:"string",enum:items});
const idProp={type:"integer",minimum:1};
const filterProps={university_name:{type:"string"},year_from:{type:"integer",minimum:0},year_to:{type:"integer",minimum:0},schedule:{type:"string"},exclude_universities:{type:"array",items:{type:"string"},maxItems:30},include_legacy:{type:"boolean"},limit:{type:"integer",minimum:1,maximum:100},cursor:{type:"string"}};
const reviewIdentity={exam_id:idProp,mode:enumProp(MODES)};
const sourceRef={type:"object",properties:{source_id:{type:"string"},revision:{type:"integer",minimum:0},role:{type:"string",enum:["question","answer","commentary","translation","other"]},start_page:idProp,end_page:idProp},required:["source_id","revision","role","start_page","end_page"],additionalProperties:false};
export const EXAM_REVIEW_TOOLS=[
  {name:REVIEW_NAMES[0],title:"試験点検状況",description:"試験の正確な識別情報、本文ハッシュ、原本登録版、最新の点検状況、未点検大問、記録用state_hashを取得。通常点検／2時間点検は独立。",inputSchema:{type:"object",properties:reviewIdentity,required:["exam_id","mode"],additionalProperties:false}},
  {name:REVIEW_NAMES[1],title:"試験点検記録を追記",description:"原本照合の実施結果、対象大問、確認したフィールド、原本版・物理ページ、表示確認レベル、未解決事項を追記。監査記録のみで問題データは変更しない。明示的な確認と現在のstate_hashが必要。",inputSchema:{type:"object",properties:{...reviewIdentity,university_name:{type:"string"},year:{type:"integer"},schedule:{type:"string"},expected_revision:{type:"integer",minimum:0},state_hash:{type:"string"},status:enumProp(STATUSES),coverage:{type:"array",items:{type:"object",properties:{question_number:idProp,source_status:enumProp(SOURCE_STATES),checked_fields:{type:"array",items:enumProp(FIELDS)},source_refs:{type:"array",items:sourceRef},note:{type:"string"}},required:["question_number","source_status","checked_fields","source_refs","note"],additionalProperties:false}},renderer:{type:"object",properties:{level:enumProp(RENDER_LEVELS),note:{type:"string"}},required:["level","note"],additionalProperties:false},unverified_tasks:{type:"array",items:{type:"string"}},summary:{type:"string"},meaningful_changes:{type:"string"},confirm:{type:"boolean"}},required:["exam_id","mode","university_name","year","schedule","expected_revision","state_hash","status","coverage","renderer","unverified_tasks","summary","meaningful_changes","confirm"],additionalProperties:false}},
  {name:REVIEW_NAMES[2],title:"試験点検履歴",description:"試験・点検モードの履歴を新しい版から取得（before_revisionで続き）。",inputSchema:{type:"object",properties:{...reviewIdentity,before_revision:idProp,limit:{type:"integer",minimum:1,maximum:100}},required:["exam_id","mode"],additionalProperties:false}},
  {name:REVIEW_NAMES[3],title:"未点検試験一覧",description:"指定モードで未点検・部分点検・古い記録の試験を安定したID順で列挙。0件のページでもnext_cursorがあれば続きがある。明示的に確認されたプレースホルダーのみ除外。",inputSchema:{type:"object",properties:{...filterProps,limit:{type:"integer",minimum:1,maximum:5},mode:enumProp(MODES)},required:["mode"],additionalProperties:false}},
  {name:REVIEW_NAMES[4],title:"登録試験の完全一覧",description:"公開可能な試験識別情報をID順にカーソルで取得。すべてのページを取得可能、原本の所在や点検履歴は返さない。",inputSchema:{type:"object",properties:filterProps,additionalProperties:false}}
];
export async function runExamReview(name:string,args:Record<string,unknown>,db:D1Database,client:string,hash:Hasher){
  if(name===REVIEW_NAMES[4]){
    const p=await inventory(db,args,hash,false);return {exams:p.scanned,next_cursor:p.next_cursor,anchor_id:p.anchor,filters:p.filters};
  }
  if(!client)throw Error("Authenticated owner connection required");
  await init(db);
  if(name===REVIEW_NAMES[0]){exactKeys(args,["exam_id","mode"]);return state(db,await snapshot(db,id(args),hash),mode(args.mode),client,hash);}
  if(name===REVIEW_NAMES[1])return append(db,args,client,hash);
  if(name===REVIEW_NAMES[2]){
    exactKeys(args,["exam_id","mode","before_revision","limit"]);
    const examId=id(args),m=mode(args.mode);if(!await db.prepare(examSql).bind(examId).first())throw Error("Exam not found");
    const lim=args.limit===undefined?20:Number(args.limit), before=args.before_revision===undefined?Number.MAX_SAFE_INTEGER:Number(args.before_revision);
    if(!positive(lim)||lim>100||!positive(before))throw Error("Invalid history cursor or limit");
    const rows=await db.prepare("SELECT * FROM mcp_exam_reviews WHERE exam_id=? AND mode=? AND revision<? ORDER BY revision DESC LIMIT ?").bind(examId,m,before,lim+1).all<Record<string,any>>();
    const page=rows.results.slice(0,lim);return {exam_id:examId,mode:m,reviews:page.map(publicReview),next_before_revision:rows.results.length>lim?page.at(-1)!.revision:null};
  }
  if(name===REVIEW_NAMES[3]){
    const p=await inventory(db,args,hash,true),m=mode(args.mode),pending=[];
    for(const e of p.scanned){const s=await snapshot(db,e.exam_id,hash),st=await state(db,s,m,client,hash);if(!["complete","all_majors_reviewed","placeholder"].includes(st.state))pending.push({exam:st.exam,state:st.state,revision:st.revision,pending_major_numbers:st.pending_major_numbers,reviewed_major_numbers:st.reviewed_major_numbers,latest_review_at:st.latest_review?.reviewed_at||null});}
    return {mode:m,exams:pending,scanned_count:p.scanned.length,next_cursor:p.next_cursor,anchor_id:p.anchor,filters:p.filters};
  }
  throw Error("Unknown review tool");
}
