import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
/** HMAC SHA256 over the raw, unmodified webhook body. */
export function verifyWebhook(rawBody,signature,secret){
 if(!(typeof rawBody==='string'||Buffer.isBuffer(rawBody))||typeof signature!=='string'||!/^[a-f0-9]{64}$/i.test(signature)||typeof secret!=='string'||secret.length<16)return false;
 const provided=Buffer.from(signature,'hex'),expected=createHmac('sha256',secret).update(rawBody).digest();
 return provided.length===expected.length&&timingSafeEqual(provided,expected);
}
/** Signed payload digest, tenant and provider form a durable replay key; business writes use the same transaction client. */
export async function handleWebhook({rawBody,signature,secret,tenantId,provider,eventId,idempotencyStore,process,maxBodyBytes=1_000_000}){
 if(!(typeof rawBody==='string'||Buffer.isBuffer(rawBody))||!Number.isSafeInteger(maxBodyBytes)||maxBodyBytes<1||maxBodyBytes>10_000_000||Buffer.byteLength(rawBody)>maxBodyBytes)throw new Error('Webhook body is invalid or too large');
 if(!verifyWebhook(rawBody,signature,secret))throw new Error('Invalid webhook signature');
 if(typeof tenantId!=='string'||!tenantId||typeof provider!=='string'||!/^[a-z][a-z0-9_-]{1,49}$/.test(provider)||typeof eventId!=='string'||!eventId||eventId.length>200||typeof idempotencyStore?.runOnce!=='function'||typeof process!=='function')throw new Error('Durable idempotency adapter required');
 let parsed;try{parsed=JSON.parse(rawBody.toString());}catch{throw new Error('Webhook body must be valid JSON');}
 const digest=createHash('sha256').update(rawBody).digest('hex');
 const replayKey=JSON.stringify([tenantId,provider,digest]);
 return idempotencyStore.runOnce(replayKey,tx=>process(parsed,tx));
}
