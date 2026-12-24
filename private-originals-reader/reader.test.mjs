import test from "node:test";import assert from "node:assert/strict";import worker from "./reader.mjs";
const bytes=new TextEncoder().encode("%PDF-1.7\nfixture");
const h=async a=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",a))].map(x=>x.toString(16).padStart(2,"0")).join("");
const enc=x=>new TextEncoder().encode(JSON.stringify(x));
async function fixture(){
 const sha=await h(bytes),key="originals/"+sha+".pdf";
 const m=enc({version:1,scope:"exam-originals-v1",checkpoint:false,entries:[{relative_path:"Synthetic/2026Sample.pdf",size:bytes.length,sha256:sha,key}],unresolved:[]});
 const mh=await h(m),mk="manifests/bootstrap-"+mh+".json",pointer=enc({version:1,key:mk,sha256:mh,pdfCount:1,unresolvedCount:0});
 const files=new Map([["manifests/current.json",pointer],[mk,m],[key,bytes]]);
 const make=(k)=>{const b=files.get(k);if(!b)return null;return {size:b.length,etag:"raw-etag",version:"version",arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),body:new Response(b).body}};
 const env={ORIGINALS:{head:async k=>make(k),get:async(k,o)=>o?.onlyIf?.etagMatches&&o.onlyIf.etagMatches!=="raw-etag"?null:make(k)}};
 return {key,mk,env,files,request:(p,opts)=>worker.fetch(new Request("https://exam-originals-reader.internal/v1/"+p,opts),env)};
}
test("pointer, current manifest, HEAD and authenticated ETag GET",async()=>{const f=await fixture();assert.equal((await f.request("current")).status,200);assert.equal((await f.request(f.mk)).status,200);let h=await f.request(f.key,{method:"HEAD"});assert.equal(h.headers.get("Content-Length"),String(bytes.length));assert.equal(h.headers.get("x-r2-etag"),"raw-etag");assert.equal((await f.request(f.key)).status,409);assert.deepEqual(new Uint8Array(await (await f.request(f.key,{headers:{"x-expected-etag":"raw-etag"}})).arrayBuffer()),bytes);});
test("arbitrary routes, old manifest, different origin and stale ETag denied",async()=>{const f=await fixture();assert.equal((await f.request("bucket-list")).status,404);assert.equal((await f.request("manifests/bootstrap-"+"0".repeat(64)+".json")).status,409);assert.equal((await f.request("originals/"+"0".repeat(64)+".pdf",{method:"HEAD"})).status,404);assert.equal((await f.request(f.key,{headers:{"x-expected-etag":"bad"}})).status,409);assert.equal((await worker.fetch(new Request("https://example.test/v1/current"),f.env)).status,404);});
test("corrupt current manifest fails closed",async()=>{const f=await fixture();f.files.set(f.mk,enc({version:1}));assert.equal((await f.request("current")).status,503);});
