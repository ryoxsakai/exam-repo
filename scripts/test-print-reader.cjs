const assert=require('node:assert/strict'), {DatabaseSync}=require('node:sqlite'),{buildSync}=require('../panel/node_modules/esbuild'),vm=require('node:vm'),{createHash}=require('node:crypto');
const root='https://exam.lrnr.jp', old='https://medical-exam-worker.ryoxsakai.workers.dev', id='google-owner', email='owner@gmail.com';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec("CREATE TABLE exam_web_identities (sub TEXT PRIMARY KEY,email TEXT); INSERT INTO exam_web_identities VALUES ('google-owner','owner@gmail.com')");
const db={prepare(sql){return {args:[],bind(...v){this.args=v;return this;},async first(){return sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:sqlite.prepare(sql).all(...this.args)};},async run(){return {meta:sqlite.prepare(sql).run(...this.args)};}};},
  async batch(stmts){sqlite.exec('BEGIN');try{const values=await Promise.all(stmts.map(s=>s.run()));sqlite.exec('COMMIT');return values;}catch(error){sqlite.exec('ROLLBACK');throw error;}}
};
const env={DB:db,EXAM_ADMIN_EMAIL:email,EXAM_SESSION_SECRET:'test-signature-key',EXAM_API_KEY:'test-only',IMAGES:{async get(key){return key==='img/a.png'?{body:'dummy png bytes',httpMetadata:{contentType:'image/png'}}:null;}}};
const built=buildSync({entryPoints:[require('node:path').join(__dirname,'../worker/print-reader.ts')],bundle:true,write:false,format:'cjs'}).outputFiles[0].text;
const mod={exports:{}};
vm.runInNewContext(built,{module:mod,exports:mod.exports,crypto:globalThis.crypto,Request,Response,Headers,URL,atob,btoa,TextEncoder,TextDecoder});
const m=mod.exports;
const owner=async()=>({sub:id,email,role:'admin'}), viewer=async()=>({sub:id,email,role:'viewer'});
const path='/api/auth/print-device';
const req=(p,init={},base=root)=>new Request(base+p,init);
const post=(p,body={},origin=root)=>req(path+p,{method:'POST',headers:origin?{Origin:origin}:{},body:JSON.stringify(body)});
const invoke=(r,user=owner)=>m.printDeviceRoute(r,env,user);
(async()=>{
  assert.equal((await invoke(post('/pair'),viewer)).status,403);
  assert.equal((await invoke(post('/pair',{},'https://bad.test'))).status,403);
  assert.equal((await invoke(req(path,{},old))).status,404);
  const p=await invoke(post('/pair')); assert.equal(p.status,200); assert.match(p.headers.get('Cache-Control'),/no-store/);
  const {code}=await p.json();
  assert.equal(sqlite.prepare('SELECT digest FROM exam_print_pair_codes').get().digest,createHash('sha256').update(code).digest('base64url'));
  assert.equal((await invoke(post('/activate',{code},'https://bad.test'))).status,403);
  const a=await invoke(post('/activate',{code},''),async()=>null);
  assert.equal(a.status,200);const device=await a.json();
  assert.match(device.token,/^ExamPrint\.[A-Za-z0-9_-]{43}$/);
  assert.equal((await invoke(post('/activate',{code},''))).status,403);
  const auth={headers:{Authorization:'Bearer '+device.token}};
  for(const path of ['/api/exams','/api/exams/971','/api/exams/971/print-duration','/api/image/img/a.png']){
    assert.equal(await m.isPrintDevice(req(path,auth,old),env),true);
    assert.equal(await m.isPrintDevice(req(path,auth,root),env),true);
  }
  for(const path of ['/api/corpus','/api/search','/api/user-settings','/api/favorites','/api/config','/api/image/img/%2e%2e/a.png','/mcp']){
    assert.equal(await m.isPrintDevice(req(path,auth,old),env),false);
  }
  assert.equal(await m.isPrintDevice(req('/api/exams/971',{...auth,method:'PUT'},old),env),false);
  assert.equal(await m.isPrintDevice(req('/api/exams/971',auth,'https://other.test'),env),false);
  assert.equal(await m.isPrintDevice(req('/api/exams/971',auth,old),{...env,EXAM_ADMIN_EMAIL:'different@gmail.com'}),false);
  const list=(await(await invoke(req(path))).json()).devices;
  assert.equal(list.length,1);
  assert.doesNotMatch(JSON.stringify(list),/ExamPrint\.|digest|token/);
  await invoke(post('/revoke',{id:device.id}));
  assert.equal(await m.isPrintDevice(req('/api/exams/971',auth,old),env),false);
  const assets=await m.authorizedPrintAssets(env,['![figure](/api/image/img/a.png) <img src="'+old+'/api/image/img/figure_2.svg"> https://elsewhere.test/api/image/img/invalid.png']);
  assert.deepEqual(Object.keys(assets),['/api/image/img/a.png','/api/image/img/figure_2.svg']);
  const image=await m.printAssetRoute(new Request(assets['/api/image/img/a.png']),env);
  assert.equal(image.status,200); assert.equal(await image.text(),'dummy png bytes');
  assert.match(image.headers.get('Cache-Control'),/no-store/);
  const bad=new URL(assets['/api/image/img/a.png']);bad.pathname='/api/print-asset/img/other.png';
  assert.equal((await m.printAssetRoute(new Request(bad),env)).status,401);
  bad.searchParams.set('exp','1');
  assert.equal((await m.printAssetRoute(new Request(bad),env)).status,401);
  assert.equal((await m.printAssetRoute(req('/api/print-asset/img/a.png'),env)).status,401);
  sqlite.close();
  console.log('PASS: one-time pairing, hash-only storage, read-only paths, revocation, and scoped expiring assets');
})().catch(error=>{console.error(error);process.exitCode=1;});
