import {createHmac,randomInt,randomUUID} from 'node:crypto';

const purposes=new Set(['registration','login','password_reset','mfa_step_up','sensitive_action']);
/** One-time OTPs are HMAC-hashed at rest, expire quickly and are consumed atomically. */
export function createOtpManager({store,send,rateLimiter,secret,clock=()=>Date.now(),ttlSeconds=300,resendCooldownSeconds=60,maxAttempts=5}){
 for(const method of ['issueOtp','consumeOtp','revokeOtp'])if(typeof store?.[method]!=='function')throw new Error('Durable OTP store is incomplete');
 if(typeof send!=='function'||typeof rateLimiter?.consume!=='function'||typeof secret!=='string'||Buffer.byteLength(secret)<32||!Number.isSafeInteger(ttlSeconds)||ttlSeconds<60||ttlSeconds>600||!Number.isSafeInteger(resendCooldownSeconds)||resendCooldownSeconds<30||resendCooldownSeconds>600||!Number.isSafeInteger(maxAttempts)||maxAttempts<3||maxAttempts>10)throw new Error('OTP policy is invalid');
 const otpDigest=({tenantId,userId,purpose,code})=>createHmac('sha256',secret).update([tenantId,userId,purpose,code].join('\0')).digest('hex');
 async function throttle(tenantId,userId,purpose,action){const result=await rateLimiter.consume({key:`${tenantId}:${userId}`,scope:`otp:${action}:${purpose}`});if(!result.allowed)throw new Error('Too many verification attempts; try again later');}
 return Object.freeze({
  async issue({tenantId,userId,purpose,destination}){
   if(!tenantId||!userId||!purposes.has(purpose)||typeof destination!=='string'||destination.length>320)throw new Error('OTP request invalid');
   await throttle(tenantId,userId,purpose,'send');
   const code=String(randomInt(0,1_000_000)).padStart(6,'0'),id=randomUUID(),now=clock();
   const saved=await store.issueOtp({id,tenantId,userId,purpose,digest:otpDigest({tenantId,userId,purpose,code}),expiresAt:new Date(now+ttlSeconds*1000).toISOString(),resendAfter:new Date(now+resendCooldownSeconds*1000).toISOString(),now:new Date(now).toISOString()});
   if(saved!==true)throw new Error('A verification code was recently sent; try again later');
   try{await send({destination,code,purpose});}catch{await store.revokeOtp({id,tenantId,userId,purpose});throw new Error('Verification message could not be sent');}
   return Object.freeze({status:'sent',expiresAt:new Date(now+ttlSeconds*1000).toISOString()});
  },
  async verify({tenantId,userId,purpose,code}){
   if(!tenantId||!userId||!purposes.has(purpose)||typeof code!=='string'||!/^[0-9]{6}$/.test(code))throw new Error('Invalid or expired verification code');
   await throttle(tenantId,userId,purpose,'verify');
   const accepted=await store.consumeOtp({tenantId,userId,purpose,digest:otpDigest({tenantId,userId,purpose,code}),now:new Date(clock()).toISOString(),maxAttempts});
   if(accepted!==true)throw new Error('Invalid or expired verification code');
   return true;
  }
 });
}
