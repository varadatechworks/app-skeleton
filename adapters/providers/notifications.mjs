import {createServerHttpTransport} from './http.mjs';
async function limitedText(response,maxBytes){if(!response.body)return '';const reader=response.body.getReader(),chunks=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){reader.cancel().catch(()=>{});throw new Error('Provider response exceeded size limit');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}return Buffer.concat(chunks,total).toString('utf8');}
/** Server-side Resend email provider. Dispatch only after explicit consent check. */
export function createResendEmail({apiKey,from,send=createServerHttpTransport({allowedHosts:['api.resend.com']})}){
 if(!apiKey||!from||typeof send!=='function')throw new Error('Resend config required');
 return {channel:'email',async send({recipient,subject,content}){if(typeof recipient!=='string'||recipient.length>320||!/^\S+@\S+\.\S+$/.test(recipient)||typeof subject!=='string'||!subject||subject.length>200||/[\r\n]/.test(subject)||typeof content!=='string'||!content||content.length>100_000)throw new Error('Email payload invalid');const r=await send('https://api.resend.com/emails',{headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},body:{from,to:[recipient],subject,text:content}});if(!r.id)throw new Error('Email provider reference missing');return {reference:r.id};}};
}
/** Twilio Messaging REST API; host is fixed and credentials are server-only. */
export function createTwilioSms({accountSid,authToken,from,fetchImpl=globalThis.fetch}){
 if(!/^AC[a-f0-9]{32}$/i.test(accountSid||'')||!authToken||!from||typeof fetchImpl!=='function')throw new Error('Twilio config required');
 return Object.freeze({channel:'sms',async send({recipient,content}){
  if(typeof recipient!=='string'||!/^\+[1-9][0-9]{6,14}$/.test(recipient)||typeof content!=='string'||!content||content.length>1600)throw new Error('Invalid SMS payload');
  const url='https://api.twilio.com/2010-04-01/Accounts/'+accountSid+'/Messages.json',body=new URLSearchParams({To:recipient,From:from,Body:content}).toString(),auth='Basic '+Buffer.from(accountSid+':'+authToken).toString('base64');
  const response=await fetchImpl(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{authorization:auth,'content-type':'application/x-www-form-urlencoded'},body});
  const text=await limitedText(response,100_000);if(!response.ok)throw new Error('SMS provider rejected request ('+response.status+')');
  let data;try{data=JSON.parse(text);}catch{throw new Error('SMS provider response invalid');}if(!data.sid)throw new Error('SMS provider reference missing');return {reference:data.sid};
 }});
}
