// Exam web login. This deliberately does not use the MCP OAuth credentials.
const SITE = 'https://exam.lrnr.jp';
const CALLBACK = SITE + '/api/auth/callback';
const FLOW = '__Host-exam_google_flow';
const SESSION = '__Host-exam_web_session';
const FLOW_TTL = 600, MEMBER_SESSION_TTL = 8 * 3600, OWNER_SESSION_TTL = 90 * 24 * 3600;
const ALPHABET = /^[A-Za-z0-9_-]{43}$/;
export interface GoogleWebEnv {
  DB: D1Database;
  EXAM_GOOGLE_CLIENT_ID?: string;
  EXAM_GOOGLE_CLIENT_SECRET?: string;
  EXAM_ADMIN_EMAIL?: string;
  EXAM_WEB_AUTH_MODE?: string;
}
export type WebRole = 'admin' | 'editor' | 'viewer';
export type WebUser = { sub:string; uid:string; email:string; displayName:string; photoURL:string; role:WebRole };
const encoder = new TextEncoder();
const normalizeEmail = (s:unknown) => typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(s.trim()) ? s.trim().toLowerCase() : '';
const now = () => Math.floor(Date.now()/1000);
const mode = (env:GoogleWebEnv) => env.EXAM_WEB_AUTH_MODE === 'required' ? 'required' : 'pilot';
const b64 = (v:Uint8Array) => btoa(String.fromCharCode(...v)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const decode = (s:string) => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (s:string) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))));
const isSite = (req:Request) => new URL(req.url).origin === SITE;
const sameOriginPost = (r:Request) => r.headers.get('Origin') === SITE && !['cross-site','same-site'].includes(r.headers.get('Sec-Fetch-Site') || '');
const privateHeaders = { 'Cache-Control':'private, no-store, max-age=0', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff' };
const json = (o:unknown, status=200) => new Response(JSON.stringify(o),{status,headers:{...privateHeaders,'Content-Type':'application/json; charset=utf-8'}});
const cookie = (name:string,value:string,age:number) => name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
function redirect(to:string, cookies:string[] = []) {
  const headers = new Headers({...privateHeaders,Location:to});
  for(const value of cookies)headers.append('Set-Cookie',value);
  return new Response(null,{status:303,headers});
}
const readCookie = (req:Request, name:string) => (req.headers.get('Cookie') || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1) || '';
const safePhoto = (s:unknown) => typeof s==='string'&&s.length<=1500&&/^https:\/\/lh[0-9]+\.googleusercontent\.com\//.test(s) ? s : '';
function configured(env:GoogleWebEnv) {
  return !!(env.EXAM_GOOGLE_CLIENT_ID?.endsWith('.apps.googleusercontent.com') && env.EXAM_GOOGLE_CLIENT_SECRET && normalizeEmail(env.EXAM_ADMIN_EMAIL));
}
const ready = new WeakMap<D1Database,Promise<unknown>>();
function schema(db:D1Database) {
  if(!ready.has(db))ready.set(db,db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS exam_web_members (email TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN (\'viewer\',\'editor\')), updated_at INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS exam_web_identities (sub TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, uid TEXT NOT NULL UNIQUE)'),
    db.prepare('CREATE TABLE IF NOT EXISTS exam_web_sessions (digest TEXT PRIMARY KEY, sub TEXT NOT NULL, display_name TEXT NOT NULL, photo TEXT NOT NULL, expires INTEGER NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS exam_web_session_expires ON exam_web_sessions(expires)'),
    db.prepare('CREATE TABLE IF NOT EXISTS exam_web_flows (digest TEXT PRIMARY KEY, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL)')
  ]).catch(err=>{ready.delete(db);throw err;}));
  return ready.get(db);
}
async function roleFor(env:GoogleWebEnv,email:string):Promise<WebRole|null>{
  if(email === normalizeEmail(env.EXAM_ADMIN_EMAIL))return 'admin';
  const row=await env.DB.prepare('SELECT role FROM exam_web_members WHERE email=?').bind(email).first<{role:string}>();
  return row?.role==='editor'||row?.role==='viewer'?row.role:null;
}
export async function webIdentity(req:Request,env:GoogleWebEnv):Promise<WebUser|null>{
  if(!isSite(req)||!configured(env))return null;
  const raw=readCookie(req,SESSION);
  if(!ALPHABET.test(raw))return null;
  await schema(env.DB);
  const row=await env.DB.prepare('SELECT i.sub,i.email,i.uid,s.display_name AS displayName,s.photo AS photoURL FROM exam_web_sessions s JOIN exam_web_identities i ON i.sub=s.sub WHERE s.digest=? AND s.expires>?').bind(await digest(raw),now()).first<Omit<WebUser,'role'>>();
  if(!row)return null;
  const role=await roleFor(env,row.email);
  return role?{...row,role}:null;
}
let cachedKeys: {keys:JsonWebKey[]; expires:number}|null=null;
async function googleKeys(){
  if(cachedKeys&&cachedKeys.expires>now())return cachedKeys.keys;
  const r=await fetch('https://www.googleapis.com/oauth2/v3/certs',{redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw new Error('Google keys unavailable');
  const result=await r.json<{keys?:JsonWebKey[]}>();
  if(!Array.isArray(result.keys)||result.keys.length>20)throw new Error('Invalid Google key set');
  const age=Number(r.headers.get('Cache-Control')?.match(/max-age=(\d+)/i)?.[1] || 60);
  cachedKeys={keys:result.keys,expires:now()+Math.max(1,Math.min(3600,age))};
  return cachedKeys.keys;
}
async function verify(idToken:unknown,client:string,nonce:string){
  if(typeof idToken!=='string'||idToken.length>16000||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(idToken))throw new Error('ID token rejected');
  const [h,p,s]=idToken.split('.');
  const from=(v:string)=>JSON.parse(new TextDecoder().decode(decode(v)));
  const header=from(h), claims=from(p), t=now();
  if(header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>256||
    !['https://accounts.google.com','accounts.google.com'].includes(claims.iss)||claims.aud!==client||
    (claims.azp!==undefined&&claims.azp!==client)||claims.nonce!==nonce||claims.email_verified!==true||
    typeof claims.exp!=='number'||claims.exp<=t||typeof claims.iat!=='number'||claims.iat>t+60||claims.iat<t-900||
    typeof claims.sub!=='string'||!/^[-_A-Za-z0-9]{1,100}$/.test(claims.sub)||!normalizeEmail(claims.email))throw new Error('Google claims rejected');
  let jwk=(await googleKeys()).find((k:any)=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256'));
  if(!jwk)throw new Error('Google key rejected');
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(s),encoder.encode(h+'.'+p)))throw new Error('Google signature rejected');
  // Google is authoritative for Gmail and tenant-managed Workspace addresses.
  // Other previously verified addresses may have changed owners outside Google.
  const email=normalizeEmail(claims.email);
  if(!email.endsWith('@gmail.com') && (typeof claims.hd!=='string'||!claims.hd))throw new Error('Google-hosted address required');
  return {sub:claims.sub as string,email,displayName: typeof claims.name==='string'?claims.name.slice(0,160):'',photoURL:safePhoto(claims.picture)};
}
const finish = (status:string) => redirect('/access/?login='+status,[cookie(FLOW,'',0)]);
async function login(req:Request,env:GoogleWebEnv){
  await schema(env.DB);
  const state=random(), nonce=random(), verifier=random(), t=now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM exam_web_flows WHERE digest IN (SELECT digest FROM exam_web_flows WHERE expires<=? LIMIT 100)').bind(t),
    env.DB.prepare('INSERT INTO exam_web_flows VALUES(?,?,?,?)').bind(await digest(state),nonce,verifier,t+FLOW_TTL)
  ]);
  const params=new URLSearchParams({client_id:env.EXAM_GOOGLE_CLIENT_ID!,redirect_uri:CALLBACK,response_type:'code',scope:'openid email profile',state,nonce,
    code_challenge:await digest(verifier),code_challenge_method:'S256',prompt:'select_account'});
  return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+params,[cookie(FLOW,state,FLOW_TTL)]);
}
async function callback(req:Request,env:GoogleWebEnv){
  const qs=new URL(req.url).searchParams;
  const state=qs.get('state')||'', code=qs.get('code')||'';
  if(!ALPHABET.test(state)||state!==readCookie(req,FLOW))return redirect('/access/?login=invalid');
  await schema(env.DB);
  const flow=await env.DB.prepare('DELETE FROM exam_web_flows WHERE digest=? AND expires>? RETURNING nonce,verifier').bind(await digest(state),now()).first<{nonce:string;verifier:string}>();
  if(!flow||!code||code.length>2500||qs.get('error'))return finish('invalid');
  try {
    const token=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({code,client_id:env.EXAM_GOOGLE_CLIENT_ID!,client_secret:env.EXAM_GOOGLE_CLIENT_SECRET!,redirect_uri:CALLBACK,grant_type:'authorization_code',code_verifier:flow.verifier})});
    if(!token.ok)return finish('error');
    const user=await verify((await token.json<{id_token?:string}>()).id_token,env.EXAM_GOOGLE_CLIENT_ID!,flow.nonce);
    const role=await roleFor(env,user.email);
    if(!role)return finish('denied');
    // The requested extended session is for the owner only. Other members and OAuth flows keep their existing expiry.
    const sessionTtl=role==='admin'?OWNER_SESSION_TTL:MEMBER_SESSION_TTL;
    await env.DB.prepare('INSERT OR IGNORE INTO exam_web_identities(sub,email,uid) VALUES(?,?,?)').bind(user.sub,user.email,'google:'+user.sub).run();
    const identity=await env.DB.prepare('SELECT sub,email FROM exam_web_identities WHERE sub=?').bind(user.sub).first<{sub:string;email:string}>();
    if(identity?.email!==user.email)return finish('denied');
    const raw=random(), t=now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM exam_web_sessions WHERE digest IN (SELECT digest FROM exam_web_sessions WHERE expires<=? LIMIT 100)').bind(t),
      env.DB.prepare('INSERT INTO exam_web_sessions VALUES(?,?,?,?,?)').bind(await digest(raw),user.sub,user.displayName,user.photoURL,t+sessionTtl)
    ]);
    return redirect('/access/?login=ok',[cookie(FLOW,'',0),cookie(SESSION,raw,sessionTtl)]);
  }catch{return finish('error');}
}
async function readBody(r:Request) {
  const reader=r.body?.getReader();
  if(!reader)return null;
  let count=0, text='';
  const decoder=new TextDecoder();
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    count+=value.byteLength;
    if(count>16384){await reader.cancel();return null;}
    text+=decoder.decode(value,{stream:true});
  }
  try { return JSON.parse(text+decoder.decode()); } catch { return null; }
}
type LegacyProof={uid:string;googleSub:string;email:string};
export async function webAuthRoute(req:Request,env:GoogleWebEnv,legacy:(t:string)=>Promise<LegacyProof|null>):Promise<Response|null>{
  const url=new URL(req.url), path=url.pathname, method=req.method;
  if(!path.startsWith('/api/auth/'))return null;
  if(!isSite(req))return json({error:'Not found'},404);
  if(url.search.length>6000)return json({error:'Invalid request'},400);
  if(path==='/api/auth/status'&&method==='GET')return json({configured:configured(env),mode:mode(env),user:await webIdentity(req,env)});
  if(!configured(env))return json({error:'Googleログインは準備中です。'},503);
  if(path==='/api/auth/login'&&method==='GET')return login(req,env);
  if(path==='/api/auth/callback'&&method==='GET')return callback(req,env);
  if(method!=='GET'&&!sameOriginPost(req))return json({error:'Forbidden'},403);
  if(path==='/api/auth/logout'&&method==='POST'){
    const raw=readCookie(req,SESSION);
    if(ALPHABET.test(raw)){await schema(env.DB);await env.DB.prepare('DELETE FROM exam_web_sessions WHERE digest=?').bind(await digest(raw)).run();}
    return redirect('/access/',[cookie(SESSION,'',0)]);
  }
  const user=await webIdentity(req,env);
  if(!user)return json({error:'ログインが必要です。'},401);
  if(path==='/api/auth/link-legacy'&&method==='POST'){
    const body=await readBody(req);
    const proof=typeof body?.token==='string'&&body.token.length<=15000?await legacy(body.token):null;
    if(!proof||proof.email!==user.email||proof.googleSub!==user.sub)return json({error:'以前と同じGoogleアカウントでログインしてください。'},403);
    if(user.uid===proof.uid)return json({ok:true,uid:user.uid});
    if(user.uid!=='google:'+user.sub)return json({error:'既に移行済みです。'},409);
    // Preserve legacy ownership keys instead of copying or deleting data.
    // Do not abandon any newly created favorites/print data while linking.
    const personalTables = ['favorites','favorite_folders','favorite_copies','user_settings','print_sets',
      'print_set_placements','print_set_order','favorite_print_profiles'];
    const {results} = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>();
    const populatedTables = personalTables.filter(table => results.some(row => row.name === table));
    const emptyConditions = populatedTables.map(table => ' AND NOT EXISTS (SELECT 1 FROM '+table+' WHERE uid=?)').join('');
    const change=await env.DB.prepare('UPDATE OR IGNORE exam_web_identities SET uid=? WHERE sub=? AND uid=?'+emptyConditions)
      .bind(proof.uid,user.sub,user.uid,...populatedTables.map(()=>user.uid)).run();
    if(!change.meta.changes){
      for(const table of populatedTables) if(await env.DB.prepare('SELECT 1 FROM '+table+' WHERE uid=? LIMIT 1').bind(user.uid).first()){
        return json({error:'移行前の新規データがあるため、結合は行っていません。'},409);
      }
      return json({error:'移行先を確認できませんでした。'},409);
    }
    return json({ok:true,uid:proof.uid});
  }
  if(path!=='/api/auth/members')return json({error:'Not found'},404);
  if(user.role!=='admin')return json({error:'管理者のみ利用できます。'},403);
  if(method==='GET'){
    const rows=await env.DB.prepare('SELECT email,role FROM exam_web_members ORDER BY email LIMIT 500').all();
    return json({members:[{email:user.email,role:'admin'},...rows.results]});
  }
  if(method!=='POST')return json({error:'Method not allowed'},405);
  const body=await readBody(req), email=normalizeEmail(body?.email);
  const role=body?.role;
  if(!email||email===normalizeEmail(env.EXAM_ADMIN_EMAIL)||!['viewer','editor','revoke'].includes(role))return json({error:'アカウントまたは権限を確認してください。'},400);
  if(role==='revoke'){
    await env.DB.batch([
      env.DB.prepare('DELETE FROM exam_web_members WHERE email=?').bind(email),
      env.DB.prepare('DELETE FROM exam_web_sessions WHERE sub IN (SELECT sub FROM exam_web_identities WHERE email=?)').bind(email)
    ]);
  } else await env.DB.prepare('INSERT INTO exam_web_members VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role,updated_at=excluded.updated_at').bind(email,role,now()).run();
  return json({ok:true});
}
const personal = /^\/api\/(?:favorites(?:\/\d+\/\d+)?|favorite-copies(?:\/\d+)?|favorite-folders(?:\/(?:\d+|reorder))?|favorite-print-profiles\/\d+|print-sets(?:\/[a-zA-Z0-9_-]+)?|user-settings)$/;
export function webRouteRequiresGuard(req:Request,env:GoogleWebEnv) {
  return new URL(req.url).pathname.startsWith('/api/') && (isSite(req) || mode(env)==='required');
}
export function webPolicy(req:Request,user:WebUser|null) {
  const path=new URL(req.url).pathname, method=req.method;
  if(!user)return json({error:'Googleログインが必要です。'},401);
  if(method!=='GET'&&!sameOriginPost(req))return json({error:'Forbidden'},403);
  if(method==='GET'||user.role==='admin'||personal.test(path))return null;
  if(user.role==='editor' && ((method==='POST'&&['/api/exams','/api/upload'].includes(path))||(method==='PUT'&&/^\/api\/exams\/\d+$/.test(path))))return null;
  return json({error:'この操作の編集権限がありません。'},403);
}
export function privateWebResponse(res:Response){
  const headers=new Headers(res.headers);
  headers.set('Cache-Control',privateHeaders['Cache-Control']);
  headers.set('X-Content-Type-Options','nosniff');
  headers.delete('Access-Control-Allow-Origin');
  headers.delete('Access-Control-Allow-Credentials');
  headers.delete('Access-Control-Allow-Methods');
  headers.delete('Access-Control-Allow-Headers');
  if (/^image\/svg\+xml/i.test(headers.get('Content-Type')||'')) headers.set('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'");
  return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
}
