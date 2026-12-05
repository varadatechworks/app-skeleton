import {connect} from 'node:net';

/** ClamAV INSTREAM scanner. Network/protocol failures reject; only an explicit OK is clean. */
export function createClamAvScanner({host,port=3310,enabled=true,timeoutMs=30000,maxBytes=10_000_000,chunkBytes=64*1024}={}){
 if(enabled&&(!host||typeof host!=='string'||host.length>253))throw new Error('CLAMAV_HOST is required when scanning is enabled');
 if(!Number.isInteger(port)||port<1||port>65535||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>50_000_000||!Number.isInteger(chunkBytes)||chunkBytes<1024||chunkBytes>1024*1024)throw new Error('ClamAV configuration invalid');
 return Object.freeze({async scan(content){
  if(!enabled)return {status:'skipped'};
  if(!(Buffer.isBuffer(content)||content instanceof Uint8Array)||content.byteLength<1||content.byteLength>maxBytes)throw new Error('Upload size is outside malware scanner limits');
  const data=Buffer.from(content);
  return new Promise((resolve,reject)=>{
   const socket=connect({host,port});let response='';let finished=false;
   const finish=(error,result)=>{if(finished)return;finished=true;socket.destroy();if(error)reject(error);else resolve(result);};
   socket.setTimeout(timeoutMs,()=>finish(new Error('ClamAV scan timed out')));
   socket.on('error',()=>finish(new Error('ClamAV scanner is unavailable; upload blocked')));
   socket.on('close',()=>{if(!finished)finish(new Error('ClamAV scanner closed without a result; upload blocked'));});
   socket.on('data',chunk=>{
    response+=chunk.toString('ascii');
    if(response.length>4096)return finish(new Error('ClamAV response exceeded protocol limit'));
    if(!response.includes('\n'))return;
    const line=response.split('\n',1)[0].trim();
    if(/\bFOUND$/.test(line))return finish(null,{status:'infected'});
    if(/\bOK$/.test(line))return finish(null,{status:'clean'});
    return finish(new Error('ClamAV returned an invalid scan result; upload blocked'));
   });
   socket.on('connect',()=>{
    try{
     socket.write(Buffer.from('zINSTREAM\0','ascii'));
     for(let offset=0;offset<data.length;offset+=chunkBytes){const part=data.subarray(offset,Math.min(offset+chunkBytes,data.length));const size=Buffer.alloc(4);size.writeUInt32BE(part.length);socket.write(size);socket.write(part);}
     socket.write(Buffer.alloc(4));
    }catch{finish(new Error('ClamAV stream failed; upload blocked'));}
   });
  });
 }});
}
