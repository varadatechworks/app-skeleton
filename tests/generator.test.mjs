import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {spawnSync} from 'node:child_process';
test('generator includes transitive deps and selected tests only',async()=>{const tmp=await mkdtemp(join(tmpdir(),'varada-skel-'));try{
 const tool=resolve('tools/create-app.mjs');let r=spawnSync(process.execPath,[tool,'--project','sample-field','--modules','survey,notifications','--adapters','postgres','--db','postgres','--ui','next-admin','--out',tmp],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 const files=await readdir(join(tmp,'sample-field','modules'));assert.deepEqual(files.sort(),['audit','database','geo','identity','notifications','observability','security','survey','tenant']);const manifest=JSON.parse(await readFile(join(tmp,'sample-field','modules.json'),'utf8'));assert.ok(manifest.modules.includes('geo'));assert.deepEqual(manifest.adapters,['postgres']);assert.equal(manifest.db,'postgres');assert.equal(manifest.ui,'next-admin');await readFile(join(tmp,'sample-field','adapters','postgres','index.mjs'));await readFile(join(tmp,'sample-field','templates','next-admin','UsersPage.tsx'));
 r=spawnSync(process.execPath,[tool,'--project','sample-field','--modules','survey','--out',tmp],{encoding:'utf8'});assert.notEqual(r.status,0);
 r=spawnSync(process.execPath,[tool,'--project','../danger','--modules','survey','--out',tmp],{encoding:'utf8'});assert.notEqual(r.status,0);
 r=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:join(tmp,'sample-field'),encoding:'utf8',shell:true});assert.equal(r.status,0,r.stderr);
}finally{await rm(tmp,{recursive:true,force:true});}});

test('payment modules bring payment lifecycle tests and optional schema',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'varada-pay-skel-'));try{
  const tool=resolve('tools/create-app.mjs');const r=spawnSync(process.execPath,[tool,'--project','payment-app','--modules','payments,billing','--db','d1','--out',tmp],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  await readFile(join(tmp,'payment-app','tests','payment-lifecycle.test.mjs'));
  await readFile(join(tmp,'payment-app','sql','d1','0002_payments.sql'));
  const t=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:join(tmp,'payment-app'),encoding:'utf8',shell:true});assert.equal(t.status,0,t.stderr);
 }finally{await rm(tmp,{recursive:true,force:true});}
});


test('security selection includes OTP/session tests, Postgres persistence and malware scanner',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'varada-security-skel-'));try{
  const tool=resolve('tools/create-app.mjs');const r=spawnSync(process.execPath,[tool,'--project','secure-app','--modules','security,storage','--adapters','postgres,storage','--db','postgres','--out',tmp],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const root=join(tmp,'secure-app');for(const f of ['security.test.mjs','sessions.test.mjs','otp.test.mjs','storage-secure-upload.test.mjs','postgres-security-adapter.test.mjs','clamav-adapter.test.mjs'])await readFile(join(root,'tests',f));
  await readFile(join(root,'adapters','postgres','security-store.mjs'));await readFile(join(root,'adapters','storage','clamav.mjs'));await readFile(join(root,'sql','postgres','0005_security_sessions.sql'));
  const t=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:root,encoding:'utf8',shell:true});assert.equal(t.status,0,t.stderr);
 }finally{await rm(tmp,{recursive:true,force:true});}
});


test('D1 database selection includes security contracts and adapter selection copies the D1 auth store',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'varada-d1-security-skel-'));try{
  const tool=resolve('tools/create-app.mjs');const r=spawnSync(process.execPath,[tool,'--project','d1-secure','--modules','identity','--adapters','d1','--db','d1','--out',tmp],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const root=join(tmp,'d1-secure');await readFile(join(root,'modules','security','index.mjs'));await readFile(join(root,'adapters','d1','security-store.mjs'));await readFile(join(root,'tests','d1-security-adapter.test.mjs'));await readFile(join(root,'sql','d1','0003_security.sql'));
  const t=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:root,encoding:'utf8',shell:true});assert.equal(t.status,0,t.stderr);
 }finally{await rm(tmp,{recursive:true,force:true});}
});


test('Next.js and provider adapters copy their shared secure HTTP boundary and tests',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'varada-web-security-skel-'));try{
  const tool=resolve('tools/create-app.mjs');const r=spawnSync(process.execPath,[tool,'--project','web-secure','--modules','payments,notifications','--adapters','nextjs,providers','--db','postgres','--out',tmp],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const root=join(tmp,'web-secure');for(const f of ['adapters/nextjs/index.mjs','adapters/node-http/secure-handler.mjs','adapters/providers/http.mjs','tests/nextjs-security-adapter.test.mjs','tests/node-http-security-adapter.test.mjs','tests/providers-http.test.mjs','sql/postgres/0005_security_sessions.sql'])await readFile(join(root,f));
  const t=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:root,encoding:'utf8',shell:true});assert.equal(t.status,0,t.stderr);
 }finally{await rm(tmp,{recursive:true,force:true});}
});
