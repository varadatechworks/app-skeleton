import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:net';import {createClamAvScanner} from '../adapters/storage/clamav.mjs';
async function server(response){const srv=createServer(socket=>{let received=Buffer.alloc(0);socket.on('data',chunk=>{received=Buffer.concat([received,chunk]);if(received.length>20){socket.write(response+'\n');socket.end();}});});await new Promise(r=>srv.listen(0,'127.0.0.1',r));return {port:srv.address().port,close:()=>new Promise(r=>srv.close(r))};}
test('ClamAV INSTREAM accepts only explicit clean response and blocks malware/errors',async()=>{let s=await server('stream: OK');try{const scanner=createClamAvScanner({host:'127.0.0.1',port:s.port,timeoutMs:3000});assert.deepEqual(await scanner.scan(Buffer.from('safe bytes')),{status:'clean'});}finally{await s.close();}
 s=await server('stream: Eicar FOUND');try{const scanner=createClamAvScanner({host:'127.0.0.1',port:s.port,timeoutMs:3000});assert.deepEqual(await scanner.scan(Buffer.from('bad bytes')),{status:'infected'});}finally{await s.close();}
});
test('ClamAV fails closed when unavailable and skip is explicit only',async()=>{let s=await server('stream: ERROR');try{const scanner=createClamAvScanner({host:'127.0.0.1',port:s.port,timeoutMs:3000});await assert.rejects(()=>scanner.scan(Buffer.from('bytes')));}finally{await s.close();}
 const disabled=createClamAvScanner({enabled:false});assert.deepEqual(await disabled.scan(Buffer.from('bytes')),{status:'skipped'});assert.throws(()=>createClamAvScanner({enabled:true}));
});
