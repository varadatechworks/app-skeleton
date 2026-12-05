/** Server-only HTTPS transport. Every provider host must be explicitly allowlisted. */
async function limitedText(response,maxBytes){
 if(!response.body)return '';
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){await reader.cancel();throw new Error('Provider response exceeded size limit');}chunks.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 return Buffer.concat(chunks,total).toString('utf8');
}
export function createServerHttpTransport({fetchImpl=globalThis.fetch,timeoutMs=10000,maxResponseBytes=1_000_000,allowedHosts=[]}={}){
 if(typeof fetchImpl!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>60000||!Number.isSafeInteger(maxResponseBytes)||maxResponseBytes<1||maxResponseBytes>10_000_000||!Array.isArray(allowedHosts)||!allowedHosts.length||allowedHosts.some(x=>typeof x!=='string'||! /^[a-z0-9.-]+$/.test(x)))throw new Error('Invalid provider transport policy');
 const allowed=new Set(allowedHosts.map(x=>x.toLowerCase()));
 return async function send(url,{method='POST',headers={},body}={}){
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.port&&parsed.port!=='443'||!allowed.has(parsed.hostname.toLowerCase()))throw new Error('Provider HTTPS host is not allowlisted');
  if(!['GET','POST','PUT','PATCH','DELETE'].includes(method)||!headers||typeof headers!=='object'||Object.keys(headers).some(k=>/^(host|connection|content-length|transfer-encoding|proxy-authorization)$/i.test(k)))throw new Error('Provider request is invalid');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const request={method,headers,signal:controller.signal,redirect:'error'};if(body!==undefined)request.body=JSON.stringify(body);
   const response=await fetchImpl(parsed.href,request),text=await limitedText(response,maxResponseBytes);
   if(!response.ok)throw new Error('Provider request failed ('+response.status+')');
   try{return text?JSON.parse(text):{};}catch{throw new Error('Provider response invalid');}
  }finally{clearTimeout(timer);}
 };
}
