import test from 'node:test';import assert from 'node:assert/strict';import {createServerHttpTransport} from '../adapters/providers/http.mjs';
const ok=(body)=>new Response(body,{status:200});
test('provider transport requires exact HTTPS host allowlist and rejects redirects',async()=>{
 const transport=createServerHttpTransport({allowedHosts:['api.example.com'],fetchImpl:async(url,options)=>{assert.equal(options.redirect,'error');return ok('{"id":"x"}');}});assert.deepEqual(await transport('https://api.example.com/v1/orders',{body:{amount:100}}),{id:'x'});
 await assert.rejects(()=>transport('https://evil.example/v1/orders'),/not allowlisted/);await assert.rejects(()=>transport('http://api.example.com/v1/orders'),/not allowlisted/);await assert.rejects(()=>transport('https://api.example.com.evil.test/v1'),/not allowlisted/);await assert.rejects(()=>transport('https://user@api.example.com/v1'),/not allowlisted/);
});
test('provider transport caps response bytes and does not leak provider body details',async()=>{
 const transport=createServerHttpTransport({allowedHosts:['api.example.com'],maxResponseBytes:8,fetchImpl:async()=>ok('this response is too long')});await assert.rejects(()=>transport('https://api.example.com/x'),/size limit/);
 const failed=createServerHttpTransport({allowedHosts:['api.example.com'],fetchImpl:async()=>new Response('secret gateway trace',{status:500})});await assert.rejects(()=>failed('https://api.example.com/x'),/500/);
});
