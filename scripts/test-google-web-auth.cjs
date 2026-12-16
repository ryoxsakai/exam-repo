const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {generateKeyPairSync,sign}=require('node:crypto');
const {buildSync}=require('../panel/node_modules/esbuild');
const vm=require('node:vm');
const SITE='https://exam.lrnr.jp', CLIENT='test-only.apps.googleusercontent.com';
const OWNER='owner@gmail.com', VIEW='viewer@gmail.com', EDIT='editor@gmail.com';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const kid='test-key';
const sqlite=new DatabaseSync(':memory:');
for(const t of ['favorites','favorite_folders','favorite_copies','user_settings','print_sets','favorite_print_profiles']){
  sqlite.exec('CREATE TABLE '+t+' (uid TEXT)');
}
const db = {prepare(sql){return {args:[],bind(...v){this.args=v;return this;},
  async first(){return sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:sqlite.prepare(sql).all(...this.args)};},
  async run(){return {meta:sqlite.prepare(sql).run(...this.args)};}
};},async batch(stmts){sqlite.exec('BEGIN');try {const result=await Promise.all(stmts.map(s=>s.run()));sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
const env={DB:db,EXAM_GOOGLE_CLIENT_ID:CLIENT,EXAM_GOOGLE_CLIENT_SECRET:'test-config-only',EXAM_ADMIN_EMAIL:OWNER};
let claims,verifierExpected,swap=0;
const f64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const mockFetch=async(url,options)=>{
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid,alg:'RS256'}]});
  assert.equal(url,'https://oauth2.googleapis.com/token');
  assert.equal(options.redirect,'manual'); assert.equal(options.body.get('client_secret'),env.EXAM_GOOGLE_CLIENT_SECRET);
  assert.equal(require('node:crypto').createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),verifierExpected);
  swap++;
  const v=f64({alg:'RS256',kid})+'.'+f64(claims);
  return Response.json({id_token:v+'.'+sign('RSA-SHA256',Buffer.from(v),privateKey).toString('base64url')});
};
const code=buildSync({entryPoints:[require('node:path').join(__dirname,'../worker/google-web-auth.ts')],bundle:true,write:false,format:'cjs'}).outputFiles[0].text;
let testTime;
class TestDate extends Date { static now() { return testTime ?? Date.now(); } }
const DAY=24*3600;
const moduleProxy={exports:{}};
vm.runInNewContext(code,{Date:TestDate,module:moduleProxy,exports:moduleProxy.exports,crypto:globalThis.crypto,Request,Response,Headers,URL,URLSearchParams,AbortSignal,atob,btoa,TextEncoder,TextDecoder,fetch:mockFetch});
const A=moduleProxy.exports;
let legacy=null;
async function call(path,jar=new Map(),body,origin=SITE,base=SITE) {
  const method=body===undefined?'GET':'POST';
  const r=await A.webAuthRoute(new Request(base+path,{method,headers:{
    ...(jar.size?{Cookie:[...jar].map(x=>x.join('=')).join('; ')}:{}),
    ...(body!==undefined?{Origin:origin,'Content-Type':'application/json'}:{})
  },...(body!==undefined?{body:JSON.stringify(body)}:{})}),env,async t=>t==='legacy-proof'?legacy:null);
  for(const c of r.headers.getSetCookie()){const [name,value]=c.split(';')[0].split('=');if(c.includes('Max-Age=0'))jar.delete(name);else jar.set(name,value);}
  return r;
}
async function login(email,sub,extra={}, check='ok'){
  const jar=new Map();
  const first=await call('/api/auth/login',jar);assert.equal(first.status,303);
  assert(first.headers.getSetCookie().some(c=>/^__Host-exam_google_flow=/.test(c)&&/Max-Age=600$/.test(c)));
  const params=new URL(first.headers.get('Location')).searchParams;
  assert.equal(params.get('scope'),'openid email profile');
  assert.equal(params.get('redirect_uri'),SITE+'/api/auth/callback');
  assert.equal(params.get('code_challenge_method'),'S256');
  assert(!params.has('client_secret'));
  verifierExpected=params.get('code_challenge');
  const now=Math.floor(Date.now()/1000);
  claims={aud:CLIENT,iss:'https://accounts.google.com',nonce:params.get('nonce'),iat:now,exp:now+600,sub,email,email_verified:true, ...extra};
  const callback='/api/auth/callback?code=example-code&state='+params.get('state');
  const before=swap;
  assert.match((await call(callback.replace(/state=.*/,'state=wrong'),jar)).headers.get('Location'),/login=invalid$/);
  assert.equal(swap,before);
  const r=await call(callback,jar);
  assert.equal(r.headers.get('Location'),'/access/?login='+check);
  assert.match(r.headers.get('Cache-Control'),/no-store/);
  assert.equal(swap,before+1);
  const session=r.headers.getSetCookie().find(c=>c.startsWith('__Host-exam_web_session='));
  if(check==='ok'){
    const ttl=email===OWNER?90*DAY:8*3600;
    assert(session?.endsWith('; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+ttl));
    const {expires}=sqlite.prepare('SELECT expires FROM exam_web_sessions WHERE sub=?').get(sub);
    assert(expires>=now+ttl && expires<=Math.floor(Date.now()/1000)+ttl);
  } else assert.equal(session,undefined);
  assert.equal((await call(callback,jar)).headers.get('Location'),'/access/?login=invalid');
  return jar;
}
function req(path,method='GET',origin,base=SITE){
  return new Request(base+path,{method,headers:origin?{Origin:origin}:{}});
}
(async()=>{
  assert.equal((await call('/api/auth/status')).status,200);
  assert.equal((await call('/api/auth/status',new Map(),undefined,SITE,'https://worker.test')).status,404);
  assert.equal((await call('/api/auth/members')).status,401);
  assert.equal(A.webPolicy(req('/api/corpus'),null).status,401);
  assert.equal(A.webRouteRequiresGuard(req('/api/corpus'),env),true);
  assert.equal(A.webRouteRequiresGuard(req('/api/corpus','GET',undefined,'https://worker.test'),env),false);
  assert.equal(A.webRouteRequiresGuard(req('/api/corpus','GET',undefined,'https://worker.test'),{...env,EXAM_WEB_AUTH_MODE:'required'}),true);
  await login(VIEW,'view-sub',{},'denied');
  await login(OWNER,'owner-sub',{aud:'other.apps.googleusercontent.com'},'error');
  await login(OWNER,'owner-sub',{email_verified:false},'error');
  const owner=await login(OWNER,'owner-sub');
  const raw=owner.get('__Host-exam_web_session');
  assert.equal(raw.length,43);assert.notEqual(sqlite.prepare('SELECT digest FROM exam_web_sessions').get().digest,raw);
  const ownerUser=(await(await call('/api/auth/status',owner)).json()).user;
  assert.equal(ownerUser.role,'admin');
  const add=async(email,role)=>call('/api/auth/members',owner,{email,role});
  assert.equal((await call('/api/auth/members',owner,{email:VIEW,role:'editor'},'https://other.test')).status,403);
  assert.equal((await add(OWNER,'revoke')).status,400);
  assert.equal((await add(VIEW,'viewer')).status,200);
  assert.equal((await add(EDIT,'editor')).status,200);
  const v=await login(VIEW,'view-sub');
  const edit=await login(EDIT,'edit-sub');
  const user=async jar=>(await(await call('/api/auth/status',jar)).json()).user;
  assert.equal((await user(v)).role,'viewer');
  assert.equal((await user(edit)).role,'editor');
  const ownerExpiry=sqlite.prepare('SELECT expires FROM exam_web_sessions WHERE sub=?').get('owner-sub').expires;
  try {
    testTime=(ownerExpiry-90*DAY+9*3600)*1000;
    assert.equal((await user(owner)).role,'admin');
    assert.equal(await user(v),null);
    testTime=(ownerExpiry-DAY)*1000;
    assert.equal((await user(owner)).role,'admin');
    testTime=ownerExpiry*1000;
    assert.equal(await user(owner),null);
  } finally { testTime=undefined; }
  assert.equal((await call('/api/auth/members',edit)).status,403);
  assert.equal(A.webPolicy(req('/api/exams/1','PUT',SITE),await user(v)).status,403);
  assert.equal(A.webPolicy(req('/api/exams/1','PUT',SITE),await user(edit)),null);
  assert.equal(A.webPolicy(req('/api/exams/1','PUT','https://other.test'),await user(edit)).status,403);
  assert.equal(A.webPolicy(req('/api/exams/1','DELETE',SITE),await user(edit)).status,403);
  assert.equal(A.webPolicy(req('/api/replace','POST',SITE),await user(edit)).status,403);
  assert.equal(A.webPolicy(req('/api/user-settings','PUT',SITE),await user(v)),null);
  assert.equal(A.webPolicy(req('/api/exams/1','DELETE',SITE),ownerUser),null);
  assert.equal((await add(EDIT,'viewer')).status,200);assert.equal((await user(edit)).role,'viewer');
  assert.equal((await add(VIEW,'revoke')).status,200);assert.equal(await user(v),null);
  await login(OWNER,'other-owner-sub',{},'denied');
  legacy={uid:'old-uid',email:OWNER,googleSub:'someone-else'};
  assert.equal((await call('/api/auth/link-legacy',owner,{token:'legacy-proof'})).status,403);
  legacy.googleSub='owner-sub';
  sqlite.prepare("INSERT INTO favorites VALUES(?)").run(ownerUser.uid);
  assert.equal((await call('/api/auth/link-legacy',owner,{token:'legacy-proof'})).status,409);
  sqlite.prepare("DELETE FROM favorites WHERE uid=?").run(ownerUser.uid);
  sqlite.exec("DROP TABLE favorite_print_profiles");
  assert.equal((await call('/api/auth/link-legacy',owner,{token:'legacy-proof'})).status,200);
  assert.equal((await user(owner)).uid,'old-uid');
  assert.equal((await call('/api/auth/logout',owner,{})).status,303);assert.equal(await user(owner),null);
  const webImage=A.privateWebResponse(new Response('svg',{headers:{'Content-Type':'image/svg+xml','Cache-Control':'public','Access-Control-Allow-Origin':'*'}}));
  assert.match(webImage.headers.get('Content-Security-Policy'),/^sandbox/);assert.match(webImage.headers.get('Cache-Control'),/no-store/);assert.equal(webImage.headers.get('Access-Control-Allow-Origin'),null);
  sqlite.close();
  console.log('PASS: OIDC, allowlist, three roles, exact-origin CSRF, cookie revocation, safe identity linking, rollout modes');
})().catch(e=>{console.error(e);process.exitCode=1;});
