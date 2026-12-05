import test from 'node:test';import assert from 'node:assert/strict';import {createSecureFetchHandler} from '../adapters/node-http/secure-handler.mjs';
const actor={verified:true,userId:'u1',tenantId:'t1'};
const base={verifyPrincipal:async()=>actor,authorize:async()=>true,feature:'orders',action:'view',handler:async()=>new Response(JSON.stringify({ok:true}),{status:200}),allowedOrigins:['https://app.example.com']};
test('secure fetch handler applies auth, grants, no-store and browser headers on all responses',async()=>{
 const route=createSecureFetchHandler(base);const ok=await route(new Request('https://api.example.com/orders',{headers:{origin:'https://app.example.com'}}));assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'private, no-store');assert.equal(ok.headers.get('x-content-type-options'),'nosniff');assert.match(ok.headers.get('x-correlation-id'),/^[0-9a-f-]{36}$/i);
 const unauth=await createSecureFetchHandler({...base,verifyPrincipal:async()=>null})(new Request('https://api.example.com/orders'));assert.equal(unauth.status,401);assert.equal(unauth.headers.get('x-correlation-id')!==null,true);
 const denied=await createSecureFetchHandler({...base,authorize:async()=>false})(new Request('https://api.example.com/orders'));assert.equal(denied.status,403);
 const cors=await route(new Request('https://api.example.com/orders',{headers:{origin:'https://evil.example'}}));assert.equal(cors.status,403);
});
test('cookie auth enforces CSRF and CORS credentials; bearer mode does not accept wildcard origins',async()=>{
 const route=createSecureFetchHandler({...base,authMode:'cookie',expectedOrigin:'https://app.example.com'});
 const missing=await route(new Request('https://api.example.com/orders',{method:'POST',headers:{origin:'https://app.example.com','content-type':'application/json'},body:'{}'}));assert.equal(missing.status,403);
 const valid=await route(new Request('https://api.example.com/orders',{method:'POST',headers:{origin:'https://app.example.com',cookie:'csrf=abc','x-csrf-token':'abc','content-type':'application/json'},body:'{}'}));assert.equal(valid.status,200);assert.equal(valid.headers.get('access-control-allow-credentials'),'true');
 assert.throws(()=>createSecureFetchHandler({...base,allowedOrigins:['*']}));
});
test('route methods and handler response headers cannot weaken the security boundary',async()=>{
 const route=createSecureFetchHandler({...base,allowedMethods:['POST'],handler:async()=>new Response('ok',{headers:{'access-control-allow-origin':'*','x-frame-options':'ALLOWALL','content-security-policy':'default-src *'}})});
 const wrong=await route(new Request('https://api.example.com/orders',{method:'GET'}));assert.equal(wrong.status,405);assert.equal(wrong.headers.get('allow'),'POST');
 const response=await route(new Request('https://api.example.com/orders',{method:'POST',headers:{origin:'https://app.example.com'},body:'{}'}));assert.equal(response.headers.get('access-control-allow-origin'),'https://app.example.com');assert.equal(response.headers.get('x-frame-options'),'DENY');assert.equal(response.headers.get('content-security-policy'),null);assert.equal(response.headers.get('cache-control'),'private, no-store');
});
test('secure fetch handler caps streamed body and fails closed on distributed limiter outage',async()=>{
 const large=createSecureFetchHandler({...base,maxBodyBytes:2});const tooLarge=await large(new Request('https://api.example.com/orders',{method:'POST',body:'long'}));assert.equal(tooLarge.status,413);
 const limited=createSecureFetchHandler({...base,rateLimiter:{consume:async()=>({allowed:false,retryAfterSeconds:20})},resolveClientKey:async()=> 'trusted-ip'});const response=await limited(new Request('https://api.example.com/orders'));assert.equal(response.status,429);assert.equal(response.headers.get('retry-after'),'20');
 const outage=createSecureFetchHandler({...base,rateLimiter:{consume:async()=>{throw Error('db');}},resolveClientKey:async()=> 'trusted-ip'});assert.equal((await outage(new Request('https://api.example.com/orders'))).status,503);
 assert.throws(()=>createSecureFetchHandler({...base,rateLimiter:{consume:async()=>({allowed:true})}}));
});
