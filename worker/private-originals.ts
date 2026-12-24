// Private originals are discoverable only through the verified current
// manifest. No bucket listing, arbitrary key downloads or external fetching.
import { getExamSource } from "./exam-sources";
export type OriginalEnv={DB:D1Database;ORIGINALS?:R2Bucket;ORIGINAL_READER?:Fetcher;EXAM_SESSION_SECRET?:string;EXAM_API_KEY?:string};
const SITE="https://exam.lrnr.jp",POINTER="manifests/current.json",TTL=300,MAX_PDF=50_000_000,MAX_MANIFEST=8_000_000;
const SHA=/^[0-9a-f]{64}$/,KEY=/^originals\/([0-9a-f]{64})\.pdf$/,MANIFEST=/^manifests\/(?:bootstrap|graph)-([0-9a-f]{64})\.json$/;
const now=()=>Math.floor(Date.now()/1000),enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const hex=(v:ArrayBuffer)=>Array.from(new Uint8Array(v),b=>b.toString(16).padStart(2,"0")).join("");
const hash=async(v:ArrayBuffer|Uint8Array)=>hex(await crypto.subtle.digest("SHA-256",v));
const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const unb64=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),x=>x.charCodeAt(0));
type Entry={relative_path:string;size:number;sha256:string;key:string};
type Unresolved={relative_path:string;size:number;status:string};
type Manifest={sha256:string;entries:Entry[];unresolved:Unresolved[]};
const int=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const positive=(v:unknown)=>int(v)&&Number(v)>0;
// In production, the account-private reader Worker owns the bucket binding.
// This adapter mirrors only the three narrow, verified read operations; no
// credentials or caller-supplied URL are sent. Direct R2 is used in fixtures.
type ArchiveObject={size:number;etag:string;version:string;checksums?:{sha256?:ArrayBuffer};body?:ReadableStream;arrayBuffer?:()=>Promise<ArrayBuffer>};
type Archive={head(key:string):Promise<ArchiveObject|null>;get(key:string,options?:{onlyIf?:{etagMatches?:string}}):Promise<ArchiveObject|null>};
export function hasOriginalArchive(env:OriginalEnv){return !!(env.ORIGINALS||env.ORIGINAL_READER);}
function serviceArchive(reader:Fetcher):Archive {
 async function fetchObject(key:string,method:"GET"|"HEAD",etag?:string):Promise<ArchiveObject|null>{
  const route=key===POINTER?"/v1/current":MANIFEST.test(key)?"/v1/"+key:KEY.test(key)?"/v1/"+key:null;
  if(!route||method==="HEAD"&&!KEY.test(key)||KEY.test(key)&&method==="GET"&&!etag)throw Error("Invalid internal original reader request");
  const headers=new Headers();if(etag)headers.set("x-expected-etag",etag);
  const response=await reader.fetch(new Request("https://exam-originals-reader.internal"+route,{method,headers}));
  if(response.status===404)return null;
  if(!response.ok)throw Error("Private original reader unavailable or stale");
  const size=Number(response.headers.get("Content-Length")),rawEtag=response.headers.get("x-r2-etag")||"",version=response.headers.get("x-r2-version")||"";
  if(!positive(size))throw Error("Invalid internal reader metadata");
  const sha=response.headers.get("x-r2-sha256");
  if(sha!==null&&!SHA.test(sha))throw Error("Invalid internal reader checksum");
  const metadata:ArchiveObject={size,etag:rawEtag,version,checksums:sha?{sha256:Uint8Array.from(sha.match(/../g)!,x=>parseInt(x,16)).buffer}:{}};
  return method==="HEAD"?metadata:{...metadata,body:response.body||undefined,arrayBuffer:()=>response.arrayBuffer()};
 }
 return {head:key=>fetchObject(key,"HEAD"),get:(key,opts)=>fetchObject(key,"GET",opts?.onlyIf?.etagMatches)};
}
function archive(env:OriginalEnv):Archive|undefined {
 if(env.ORIGINALS)return env.ORIGINALS;
 return env.ORIGINAL_READER?serviceArchive(env.ORIGINAL_READER):undefined;
}

const exact=(a:Record<string,unknown>,keys:string[])=>{if(Object.keys(a).some(k=>!keys.includes(k)))throw Error("Unexpected argument")};
function normPath(s:unknown,pdf=true){
 if(typeof s!=="string"||!s.length||s.length>1500||/[\x00-\x1f\x7f\\]/.test(s)||s.startsWith("/")||/^[A-Za-z]:\//.test(s))throw Error("Invalid private relative path");
 const n=s.normalize("NFC");if(n.split("/").some(p=>p===""||p==="."||p==="..")||pdf&&!/\.pdf$/i.test(n))throw Error("Invalid private relative path");return n;
}
async function bytes(bucket:Archive,key:string,max:number){
 const obj=await bucket.get(key);if(!obj)return null;
 if(typeof obj.arrayBuffer!=="function"||!positive(obj.size)||obj.size>max)throw Error("Private manifest object has invalid size");
 const b=await obj.arrayBuffer();if(b.byteLength!==obj.size)throw Error("Private manifest truncated");return b;
}
export async function readVerifiedOriginalManifest(env:OriginalEnv):Promise<Manifest|null>{
 const bucket=archive(env);if(!bucket)return null;
 const p=await bytes(bucket,POINTER,4096);if(!p)return null;
 let pointer:any;try{pointer=JSON.parse(dec.decode(p))}catch{throw Error("Invalid current original manifest pointer")}
 if(!pointer||pointer.version!==1||typeof pointer.key!=="string"||typeof pointer.sha256!=="string"||MANIFEST.exec(pointer.key)?.[1]!==pointer.sha256||!SHA.test(pointer.sha256)||!int(pointer.pdfCount)||!int(pointer.unresolvedCount))throw Error("Invalid current original manifest pointer");
 const raw=await bytes(bucket,pointer.key,MAX_MANIFEST);
 if(!raw||await hash(raw)!==pointer.sha256)throw Error("Current original manifest failed SHA-256 verification");
 let m:any;try{m=JSON.parse(dec.decode(raw))}catch{throw Error("Invalid original manifest")}
 if(!m||m.version!==1||m.scope!=="exam-originals-v1"||m.checkpoint===true||!Array.isArray(m.entries)||!Array.isArray(m.unresolved)||m.entries.length!==pointer.pdfCount||m.unresolved.length!==pointer.unresolvedCount||m.entries.length+m.unresolved.length>20000)throw Error("Original manifest incomplete or invalid");
 const names=new Set<string>(),objects=new Map<string,number>();
 const order=(a:{relative_path:string},b:{relative_path:string})=>a.relative_path<b.relative_path?-1:a.relative_path>b.relative_path?1:0;
 const entries:Entry[]=m.entries.map((r:any)=>{
  const relative_path=normPath(r?.relative_path);
  if(!positive(r.size)||typeof r.sha256!=="string"||!SHA.test(r.sha256)||r.key!=="originals/"+r.sha256+".pdf"||names.has(relative_path)||objects.has(r.sha256)&&objects.get(r.sha256)!==r.size)throw Error("Invalid or ambiguous original manifest entry");
  names.add(relative_path);objects.set(r.sha256,r.size);return {relative_path,size:r.size,sha256:r.sha256,key:r.key};
 }).sort(order);
 const unresolved:Unresolved[]=m.unresolved.map((r:any)=>{
  const relative_path=normPath(r?.relative_path);
  if(names.has(relative_path)||!int(r.size)||typeof r.status!=="string"||!r.status.length||r.status.length>120||/[\x00-\x1f\x7f]/.test(r.status))throw Error("Invalid unresolved manifest entry");
  names.add(relative_path);return {relative_path,size:r.size,status:r.status};
 }).sort(order);
 return {sha256:pointer.sha256,entries,unresolved};
}
const missing=(env:OriginalEnv)=>({status:hasOriginalArchive(env)?"manifest_not_published":"provider_not_configured",note:"Verified CURRENT manifest not available. No unpublished checkpoint or guessed file is used."});
const keyEntry=(m:Manifest,key:string)=>m.entries.find(e=>e.key===key);
const safeTag=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9._-]{1,200}$/.test(v);
async function checkedHead(env:OriginalEnv,e:Entry){
 const obj=await archive(env)?.head(e.key);
 if(!obj||obj.size!==e.size||!safeTag(obj.etag)||!safeTag(obj.version))throw Error("Original object missing or changed");
 if(obj.checksums?.sha256&&hex(obj.checksums.sha256)!==e.sha256)throw Error("Original object checksum mismatch");
 return obj;
}
function cursorDecode(raw:unknown){if(typeof raw!=="string"||raw.length>1500)throw Error("Invalid manifest cursor");try{return JSON.parse(dec.decode(unb64(raw)))}catch{throw Error("Invalid manifest cursor")}}
export async function listOriginalFiles(env:OriginalEnv,args:Record<string,unknown>){
 exact(args,["prefix","query","cursor","limit","include_unresolved"]);const m=await readVerifiedOriginalManifest(env);if(!m)return missing(env);
 if(args.prefix!==undefined&&typeof args.prefix!=="string"||args.query!==undefined&&typeof args.query!=="string")throw Error("Invalid archive filter");
 const prefix=args.prefix===undefined?"":normPath(String(args.prefix).replace(/\/$/,""),false)+"/",query=args.query===undefined?"":String(args.query).normalize("NFC").toLowerCase();
 if(query.length>300||/[\x00-\x1f\x7f]/.test(query)||args.include_unresolved!==undefined&&typeof args.include_unresolved!=="boolean")throw Error("Invalid archive filter");
 const filter=await hash(enc.encode(JSON.stringify([prefix,query,args.include_unresolved===true])));let offset=0;
 if(args.cursor!==undefined){const c=cursorDecode(args.cursor);if(c.manifest!==m.sha256||c.filter!==filter||!int(c.offset))throw Error("Manifest changed or cursor/filter mismatch; restart list");offset=c.offset;}
 const limit=args.limit===undefined?50:args.limit;if(!positive(limit)||Number(limit)>100)throw Error("Invalid archive page limit");
 const entries=[...m.entries.map(e=>({...e,status:"verified"})),...(args.include_unresolved?m.unresolved:[])].filter(e=>e.relative_path.startsWith(prefix)&&e.relative_path.toLowerCase().includes(query)).sort((a,b)=>a.relative_path<b.relative_path?-1:a.relative_path>b.relative_path?1:0);
 if(offset>entries.length)throw Error("Invalid archive cursor");
 const end=offset+Number(limit);
 return {status:"verified_manifest",manifest_sha256:m.sha256,verified_path_count:m.entries.length,unresolved_count:m.unresolved.length,entries:entries.slice(offset,end),next_cursor:end<entries.length?b64(enc.encode(JSON.stringify({manifest:m.sha256,filter,offset:end}))):null,note:"Verified archive filename/hash only, never an inferred Exam/year/date/page mapping."};
}
async function signingKey(env:OriginalEnv){
 if(!env.EXAM_SESSION_SECRET||!env.EXAM_API_KEY)throw Error("Original download grants not configured");
 return crypto.subtle.importKey("raw",enc.encode(env.EXAM_SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}
function payload(sha:string,m:string,size:number,etag:string,v:string,exp:number){return enc.encode(JSON.stringify(["exam:private-original-download:v1",SITE,sha,m,size,etag,v,exp]));}
export async function grantOriginalPdf(env:OriginalEnv,args:Record<string,unknown>){
 exact(args,["relative_path","expected_sha256","manifest_sha256","exam_id","source_id","source_revision","question_number"]);
 const pathMode=args.relative_path!==undefined,sourceMode=args.exam_id!==undefined||args.source_id!==undefined||args.source_revision!==undefined||args.question_number!==undefined;
 if(pathMode===sourceMode)throw Error("Choose exactly one exact relative path or registered Exam source");
 const m=await readVerifiedOriginalManifest(env);if(!m)return missing(env);
 let e:Entry|undefined,mapping:unknown=null;
 if(pathMode){
  if(args.manifest_sha256!==m.sha256||typeof args.expected_sha256!=="string"||!SHA.test(args.expected_sha256))throw Error("Expected file SHA and current manifest SHA required; list again");
  const path=normPath(args.relative_path);e=m.entries.find(x=>x.relative_path===path&&x.sha256===args.expected_sha256);
 }else{
  if(args.expected_sha256!==undefined||args.manifest_sha256!==undefined||!positive(args.exam_id)||typeof args.source_id!=="string"||!int(args.source_revision))throw Error("Exact exam_id/source_id/source_revision required");
  const r=await getExamSource(env.DB,{exam_id:args.exam_id,...(args.question_number===undefined?{}:{question_number:args.question_number})});
  const source=r.sources.find(s=>s.source_id===args.source_id&&s.revision===args.source_revision&&s.provider==="private_r2");
  if(!source||!("locator" in source.open)||typeof source.open.locator!=="string")throw Error("Exact private R2 source revision not found");
  if(args.question_number!==undefined&&!source.page_ranges.length)throw Error("Original page mapping unverified for this major");
  e=keyEntry(m,source.open.locator);mapping={exam:r.exam,source_id:source.source_id,source_revision:source.revision,page_ranges:source.page_ranges};
 }
 if(!e)throw Error("Exact verified original not found in current manifest");
 if(e.size>MAX_PDF)throw Error("Original exceeds verified download size limit; use authorized original provider");
 const obj=await checkedHead(env,e),exp=now()+TTL;
 const sig=await crypto.subtle.sign("HMAC",await signingKey(env),payload(e.sha256,m.sha256,e.size,obj.etag,obj.version,exp));
 const url=new URL(SITE+"/api/original-pdf/"+e.sha256);url.search=new URLSearchParams({m:m.sha256,size:String(e.size),e:obj.etag,v:obj.version,exp:String(exp),sig:b64(new Uint8Array(sig))}).toString();
 return {status:"download_grant",download_url:url.href,expires_at:new Date(exp*1000).toISOString(),sha256:e.sha256,size:e.size,manifest_sha256:m.sha256,mapping,note:"Private exact-file bearer grant, five minutes. Do not share or persist it. Worker verifies full PDF SHA-256 before returning bytes."};
}
export async function assertPrivateOriginalMapping(env:OriginalEnv,key:unknown){
 if(typeof key!=="string"||!KEY.test(key))throw Error("Private R2 locator must be originals/<sha256>.pdf");
 const m=await readVerifiedOriginalManifest(env);if(!m)throw Error("Verified current manifest not published");
 const e=keyEntry(m,key);if(!e)throw Error("Private R2 object not listed in current manifest");await checkedHead(env,e);
}
export async function decoratePrivateOriginalSources(env:OriginalEnv,result:Awaited<ReturnType<typeof getExamSource>>){
 if(!result.sources.some(s=>s.provider==="private_r2")||!hasOriginalArchive(env))return result;
 const m=await readVerifiedOriginalManifest(env);
 const sources=await Promise.all(result.sources.map(async s=>{
  if(s.provider!=="private_r2"||!("locator" in s.open)||typeof s.open.locator!=="string")return s;
  if(!m)return {...s,open:{...s.open,...missing(env)}};
  const e=keyEntry(m,s.open.locator);if(!e)return {...s,open:{...s.open,status:"not_in_current_manifest",detail:"No inferred/direct fetch."}};
  try{await checkedHead(env,e)}catch{return {...s,open:{...s.open,status:"object_missing_or_changed"}}}
  return {...s,open:{...s.open,status:e.size>MAX_PDF?"verified_object_too_large":"verified_private_object",sha256:e.sha256,size:e.size,manifest_sha256:m.sha256,detail:"Request get_original_pdf_grant with exact exam_id, source_id, source_revision. Mapping is not proof of an original review."}};
 }));
 return {...result,sources};
}
function error(status:number,message:string){return new Response(JSON.stringify({error:message}),{status,headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}})}
export async function privateOriginalDownloadRoute(request:Request,env:OriginalEnv):Promise<Response|null>{
 const url=new URL(request.url);if(!url.pathname.startsWith("/api/original-pdf"))return null;
 const match=url.pathname.match(/^\/api\/original-pdf\/([0-9a-f]{64})$/);
 if(url.origin!==SITE||!match||request.method!=="GET"||request.headers.has("Range"))return error(404,"Not found");
 const keys=["m","size","e","v","exp","sig"];if([...url.searchParams.keys()].some(k=>!keys.includes(k))||keys.some(k=>url.searchParams.getAll(k).length!==1))return error(401,"Private original grant required");
 const sha=match[1],m=url.searchParams.get("m")!,etag=url.searchParams.get("e")!,v=url.searchParams.get("v")!,sig=url.searchParams.get("sig")!,size=Number(url.searchParams.get("size")),exp=Number(url.searchParams.get("exp"));
 if(!SHA.test(m)||!safeTag(etag)||!safeTag(v)||!positive(size)||size>MAX_PDF||!positive(exp)||exp<=now()||exp>now()+TTL||!/^[A-Za-z0-9_-]{43}$/.test(sig))return error(401,"Private original grant required");
 try{
  if(!await crypto.subtle.verify("HMAC",await signingKey(env),unb64(sig),payload(sha,m,size,etag,v,exp)))return error(401,"Private original grant required");
  const manifest=await readVerifiedOriginalManifest(env);if(!manifest||manifest.sha256!==m)return error(409,"Original manifest changed; request a new grant");
  const e=keyEntry(manifest,"originals/"+sha+".pdf");if(!e||e.size!==size)return error(404,"Original unavailable");
  const obj=await archive(env)?.get(e.key,{onlyIf:{etagMatches:etag}});
  if(!obj||typeof obj.arrayBuffer!=="function"||obj.size!==size||obj.etag!==etag||obj.version!==v)return error(409,"Original changed; request a new grant");
  const b=await obj.arrayBuffer();if(b.byteLength!==size||await hash(b)!==sha)return error(409,"Original failed integrity check");
  if(!new TextDecoder().decode(b.slice(0,1024)).includes("%PDF-"))return error(409,"Original file does not contain a PDF header");
  return new Response(b,{headers:{"Content-Type":"application/pdf","Content-Length":String(size),"Content-Disposition":'attachment; filename="original-'+sha.slice(0,12)+'.pdf"',"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'","X-Original-SHA256":sha}});
 }catch{return error(503,"Private original unavailable")}
}
export const PRIVATE_ORIGINAL_NAMES=["list_original_files","get_original_pdf_grant"];
export const PRIVATE_ORIGINAL_TOOLS=[
 {name:PRIVATE_ORIGINAL_NAMES[0],title:"非公開原本PDF一覧",description:"管理者のみ。認証済み現在マニフェスト内の相対パス・SHA256・容量を検索する。未公開チェックポイントは使わず、大学・年度・日程は推定しない。",inputSchema:{type:"object",properties:{prefix:{type:"string"},query:{type:"string"},cursor:{type:"string"},limit:{type:"integer",minimum:1,maximum:100},include_unresolved:{type:"boolean"}},additionalProperties:false}},
 {name:PRIVATE_ORIGINAL_NAMES[1],title:"非公開原本PDF取得",description:"管理者のみ。正確な相対パス・ファイルSHA・マニフェストSHA、または登録済みexam_id/source_id/source_revisionから5分間限定の取得リンクを発行。取得時に全文SHAを検証。印刷・公開共有はしない。",inputSchema:{type:"object",properties:{relative_path:{type:"string"},expected_sha256:{type:"string"},manifest_sha256:{type:"string"},exam_id:{type:"integer",minimum:1},source_id:{type:"string"},source_revision:{type:"integer",minimum:0},question_number:{type:"integer",minimum:1}},additionalProperties:false}}
];
