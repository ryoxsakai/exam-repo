// Account-private R2 read service. No Graph credentials or write capability in code.
const root="https://exam-originals-reader.internal";
const hashRe=/^[a-f0-9]{64}$/;
const manifestRe=/^manifests\/(bootstrap|graph)-([a-f0-9]{64})\.json$/;
const pdfRe=/^originals\/([a-f0-9]{64})\.pdf$/;
const safePath=p=>typeof p==="string"&&p.length>0&&p.length<=1000&&!/[\\\x00-\x1f]/.test(p)&&p.split("/").every(s=>s&&s!=="."&&s!=="..")&&p.toLowerCase().endsWith(".pdf");
const shaHex=async bytes=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join("");
const denied=(status=404)=>new Response(null,{status,headers:{"Cache-Control":"private, no-store"}});
const maxManifest=2*1024*1024;
function jsonBytes(bytes){return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}
async function bytesOf(bucket,key,limit){
 const obj=await bucket.get(key);if(!obj||obj.size>limit)return null;
 const bytes=await obj.arrayBuffer();if(bytes.byteLength!==obj.size||bytes.byteLength>limit)return null;
 return {obj,bytes};
}
function headers(obj,ctype){
 const h=new Headers({"Content-Type":ctype,"Content-Length":String(obj.size),"Cache-Control":"private, no-store","x-r2-etag":obj.etag,"x-r2-version":obj.version});
 if(obj.checksums?.sha256)h.set("x-r2-sha256",[...new Uint8Array(obj.checksums.sha256)].map(x=>x.toString(16).padStart(2,"0")).join(""));
 return h;
}
async function load(bucket){
 const ptr=await bytesOf(bucket,"manifests/current.json",8192);if(!ptr)return null;
 const p=jsonBytes(ptr.bytes), match=typeof p?.key==="string"?p.key.match(manifestRe):null;
 if(p?.version!==1||!match||p.sha256!==match[2]||!hashRe.test(p.sha256)||!Number.isSafeInteger(p.pdfCount)||p.pdfCount<1||p.pdfCount>5000||!Number.isSafeInteger(p.unresolvedCount)||p.unresolvedCount<0||p.unresolvedCount>5000)return null;
 const source=await bytesOf(bucket,p.key,maxManifest);if(!source||await shaHex(source.bytes)!==p.sha256)return null;
 const m=jsonBytes(source.bytes);
 if(m.version!==1||m.scope!=="exam-originals-v1"||m.checkpoint===true||!Array.isArray(m.entries)||!Array.isArray(m.unresolved)||m.entries.length!==p.pdfCount||m.unresolved.length!==p.unresolvedCount)return null;
 const paths=new Set(), keys=new Map();
 for(const x of m.entries){
  const k=typeof x?.key==="string"?x.key.match(pdfRe):null;
  if(!x||!safePath(x.relative_path)||!k||x.sha256!==k[1]||!hashRe.test(x.sha256)||!Number.isSafeInteger(x.size)||x.size<5||x.size>100*1024*1024||paths.has(x.relative_path.normalize("NFC")))return null;
  const existing=keys.get(x.key);if(existing&&existing.size!==x.size)return null;paths.add(x.relative_path.normalize("NFC"));keys.set(x.key,x);
 }
 for(const x of m.unresolved){if(!x||!safePath(x.relative_path)||!Number.isSafeInteger(x.size)||x.size<0||!["empty","oversize"].includes(x.status)||paths.has(x.relative_path.normalize("NFC")))return null;paths.add(x.relative_path.normalize("NFC"));}
 return {ptr,p,source,keys};
}
export default {
 async fetch(request,env){
  try{
   const url=new URL(request.url);if(url.origin!==root||url.search||url.hash||!["GET","HEAD"].includes(request.method))return denied();
   const target=url.pathname;
   const current=target==="/v1/current";
   const manifest=target.match(/^\/v1\/(manifests\/(?:bootstrap|graph)-[a-f0-9]{64}\.json)$/);
   const pdf=target.match(/^\/v1\/(originals\/[a-f0-9]{64}\.pdf)$/);
   if(!current&&!manifest&&!pdf)return denied();
   const data=await load(env.ORIGINALS);if(!data)return denied(503);
   if(current)return new Response(request.method==="HEAD"?null:data.ptr.bytes,{headers:headers(data.ptr.obj,"application/json")});
   if(manifest){if(manifest[1]!==data.p.key)return denied(409);return new Response(request.method==="HEAD"?null:data.source.bytes,{headers:headers(data.source.obj,"application/json")});}
   const record=data.keys.get(pdf[1]);if(!record)return denied();
   const obj=await env.ORIGINALS.head(pdf[1]);if(!obj)return denied();
   if(obj.size!==record.size)return denied(409);
   const native=obj.checksums?.sha256;if(native&&[...new Uint8Array(native)].map(x=>x.toString(16).padStart(2,"0")).join("")!==record.sha256)return denied(409);
   if(request.method==="HEAD")return new Response(null,{headers:headers(obj,"application/pdf")});
   const expected=request.headers.get("x-expected-etag");if(!expected||expected!==obj.etag)return denied(409);
   const body=await env.ORIGINALS.get(pdf[1],{onlyIf:{etagMatches:expected}});
   if(!body?.body||body.etag!==expected||body.size!==record.size)return denied(409);
   return new Response(body.body,{headers:headers(body,"application/pdf")});
  }catch{return denied(503);}
 }
};
