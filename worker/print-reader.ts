/** Separate, read-only access for the native print app and the authorized MCP renderer. */
const SITE = 'https://exam.lrnr.jp';
const WORKER = 'https://medical-exam-worker.ryoxsakai.workers.dev';
const PAIR_AGE = 600;
const DEVICE_AGE = 180 * 86400;
const ASSET_AGE = 900;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const KEY = /^img\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp|gif|svg)$/i;
const encoder = new TextEncoder();
const now = () => Math.floor(Date.now()/1000);
const b64 = (v:Uint8Array) => btoa(String.fromCharCode(...v)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (v:string) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(v))));
const json = (body:unknown,status=200) => new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export type PrintReaderEnv={DB:D1Database;IMAGES?:R2Bucket;EXAM_ADMIN_EMAIL?:string;EXAM_API_KEY?:string;EXAM_SESSION_SECRET?:string};
type Owner={email:string;sub:string;role:string};
const schemaTasks = new WeakMap<D1Database,Promise<unknown>>();
function schema(db:D1Database) {
  if(!schemaTasks.has(db))schemaTasks.set(db,db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS exam_print_pair_codes (digest TEXT PRIMARY KEY, sub TEXT NOT NULL, expires INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS exam_print_devices (id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, sub TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)')
  ]).catch(error=>{schemaTasks.delete(db);throw error;}));
  return schemaTasks.get(db);
}
function endpoint(req:Request) {
  const url=new URL(req.url);
  return [SITE,WORKER].includes(url.origin) && req.method==='GET' &&
    (/^\/api\/exams(?:\/\d+(?:\/print-duration)?)?$/.test(url.pathname) ||
      (url.pathname.startsWith('/api/image/') && KEY.test(url.pathname.slice('/api/image/'.length))));
}
export async function isPrintDevice(req:Request,env:PrintReaderEnv){
  if(!endpoint(req)||!env.EXAM_ADMIN_EMAIL)return false;
  const match=req.headers.get('Authorization')?.match(/^Bearer ExamPrint\.([A-Za-z0-9_-]{43})$/);
  if(!match)return false;
  await schema(env.DB);
  return !!(await env.DB.prepare('SELECT 1 AS valid FROM exam_print_devices d JOIN exam_web_identities i ON i.sub=d.sub WHERE d.digest=? AND d.expires>? AND i.email=?')
    .bind(await hash(match[1]),now(),env.EXAM_ADMIN_EMAIL.trim().toLowerCase()).first());
}
function sameOriginPost(req:Request){
  return req.headers.get('Origin')===SITE && !['same-site','cross-site'].includes(req.headers.get('Sec-Fetch-Site')||'');
}
async function smallBody(req:Request){
  const reader=req.body?.getReader();
  if(!reader)return null;
  let count=0,s='';
  const decoder=new TextDecoder();
  while(true){const {value,done}=await reader.read();if(done)break;count+=value.byteLength;
    if(count>4096){await reader.cancel();return null;}s+=decoder.decode(value,{stream:true});}
  try {return JSON.parse(s+decoder.decode());} catch {return null;}
}
export async function printDeviceRoute(req:Request,env:PrintReaderEnv,identity:()=>Promise<Owner|null>){
  const url=new URL(req.url);
  if(!url.pathname.startsWith('/api/auth/print-device'))return null;
  if(url.origin!==SITE)return json({error:'Not found'},404);
  if(url.pathname==='/api/auth/print-device/activate' && req.method==='POST'){
    // Pairing code is randomly generated, one-use, and not an ambient credential.
    if(req.headers.has('Origin')&&!sameOriginPost(req))return json({error:'Forbidden'},403);
    const code=(await smallBody(req))?.code;
    if(typeof code!=='string'||!TOKEN.test(code))return json({error:'接続コードを確認してください。'},400);
    await schema(env.DB);
    const t=now(), expires=t+DEVICE_AGE, id=crypto.randomUUID(), raw=random(), tokenHash=await hash(raw), codeHash=await hash(code);
    const rows=await env.DB.batch([
      env.DB.prepare('INSERT INTO exam_print_devices SELECT ?,?,p.sub,?,? FROM exam_print_pair_codes p JOIN exam_web_identities i ON i.sub=p.sub WHERE p.digest=? AND p.expires>? AND i.email=?')
        .bind(id,tokenHash,t,expires,codeHash,t,(env.EXAM_ADMIN_EMAIL||'').trim().toLowerCase()),
      env.DB.prepare('DELETE FROM exam_print_pair_codes WHERE digest=?').bind(codeHash)
    ]);
    if(!rows[0].meta.changes)return json({error:'この接続コードは無効、使用済み、または期限切れです。'},403);
    return json({ token:'ExamPrint.'+raw, id, expires });
  }
  const user=await identity();
  if(user?.role!=='admin')return json({error:'管理者のみ利用できます。'},403);
  if(req.method!=='GET'&&!sameOriginPost(req))return json({error:'Forbidden'},403);
  await schema(env.DB);
  if(url.pathname==='/api/auth/print-device'&&req.method==='GET'){
    const devices=(await env.DB.prepare('SELECT id,created,expires FROM exam_print_devices WHERE sub=? AND expires>? ORDER BY created DESC LIMIT 40').bind(user.sub,now()).all()).results;
    return json({devices});
  }
  if(url.pathname==='/api/auth/print-device/pair'&&req.method==='POST'){
    const code=random(), t=now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM exam_print_pair_codes WHERE sub=? OR expires<=?').bind(user.sub,t),
      env.DB.prepare('INSERT INTO exam_print_pair_codes VALUES(?,?,?)').bind(await hash(code),user.sub,t+PAIR_AGE)
    ]);
    return json({code,expires:t+PAIR_AGE});
  }
  if(url.pathname==='/api/auth/print-device/revoke'&&req.method==='POST'){
    const id=(await smallBody(req))?.id;
    if(typeof id!=='string'||!/^[a-f\d-]{36}$/i.test(id))return json({error:'接続を指定してください。'},400);
    await env.DB.prepare('DELETE FROM exam_print_devices WHERE id=? AND sub=?').bind(id,user.sub).run();
    return json({ok:true});
  }
  return json({error:'Not found'},404);
}
function assetPayload(key:string,exp:number){return encoder.encode(JSON.stringify(['exam:mcp:print-image:v1',SITE,key,exp]));}
async function assetKey(env:PrintReaderEnv){
  if(!env.EXAM_SESSION_SECRET||!env.EXAM_API_KEY)return null;
  return crypto.subtle.importKey('raw',encoder.encode(env.EXAM_SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export function printAssetPaths(texts:unknown[]):string[]{
  const result=new Set<string>();
  for(const text of texts){
    const s=String(text||'');
    for(const m of s.matchAll(/(?:^|[\s("<])((?:https:\/\/(?:exam\.lrnr\.jp|medical-exam-worker\.ryoxsakai\.workers\.dev))?\/api\/image\/[a-zA-Z0-9_.%/-]+)/g)){
      try{let url=new URL(m[1],SITE);const k=decodeURIComponent(url.pathname.slice('/api/image/'.length));if(KEY.test(k))result.add(k);}catch{}
    }
  }
  return [...result].slice(0,100);
}
export async function authorizedPrintAssets(env:PrintReaderEnv,texts:unknown[]){
  const key=await assetKey(env); if(!key)return {};
  const exp=now()+ASSET_AGE;
  return Object.fromEntries(await Promise.all(printAssetPaths(texts).map(async asset=>{
    const sig=b64(new Uint8Array(await crypto.subtle.sign('HMAC',key,assetPayload(asset,exp))));
    return ['/api/image/'+asset,SITE+'/api/print-asset/'+asset+'?exp='+exp+'&sig='+sig];
  })));
}
export async function printAssetRoute(req:Request,env:PrintReaderEnv){
  const url=new URL(req.url);
  if(!url.pathname.startsWith('/api/print-asset/'))return null;
  if(url.origin!==SITE||req.method!=='GET')return json({error:'Not found'},404);
  const asset=url.pathname.slice('/api/print-asset/'.length), exp=Number(url.searchParams.get('exp')), sig=url.searchParams.get('sig')||'';
  const t=now();
  if(!KEY.test(asset)||!Number.isSafeInteger(exp)||exp<=t||exp>t+ASSET_AGE||!TOKEN.test(sig))return json({error:'Image grant required'},401);
  const key=await assetKey(env);
  const bytes=Uint8Array.from(atob(sig.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
  if(!key||!await crypto.subtle.verify('HMAC',key,bytes,assetPayload(asset,exp)))return json({error:'Image grant required'},401);
  const obj=await env.IMAGES?.get(asset);
  if(!obj)return json({error:'Image not found'},404);
  return new Response(obj.body,{headers:{'Content-Type':obj.httpMetadata?.contentType||'application/octet-stream','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"}});
}
