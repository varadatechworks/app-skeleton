import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';

const text=(value,max=256)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const bytes=value=>Buffer.isBuffer(value)?value:Buffer.from(value);
const b64url=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const parseB64url=value=>{
 if(typeof value!=='string'||! /^[A-Za-z0-9_-]+$/.test(value))throw new Error('Malformed token');
 const decoded=Buffer.from(value,'base64url');
 if(decoded.toString('base64url')!==value)throw new Error('Malformed token');
 return decoded;
};
const equalText=(a,b)=>{
 if(typeof a!=='string'||typeof b!=='string')return false;
 const left=Buffer.from(a),right=Buffer.from(b);
 return left.length===right.length&&timingSafeEqual(left,right);
};

/** HS256 access-token service with strict issuer/audience/time checks and key rotation by kid.
 * Roles are deliberately not embedded: the principal resolver reloads active roles from the database.
 */
export function createJwtService({keys,activeKid,issuer,audience,accessTokenSeconds=600,clock=()=>Date.now(),clockToleranceSeconds=30}){
 if(!keys||typeof keys!=='object'||!text(activeKid,80)||!text(issuer,200)||!text(audience,200)||!Object.hasOwn(keys,activeKid))throw new Error('JWT configuration is incomplete');
 const keyring=new Map(Object.entries(keys));
 for(const [kid,secret] of keyring)if(!text(kid,80)||typeof secret!=='string'||Buffer.byteLength(secret)<32)throw new Error('Every JWT signing key must contain at least 32 bytes');
 if(!Number.isSafeInteger(accessTokenSeconds)||accessTokenSeconds<60||accessTokenSeconds>1800||!Number.isSafeInteger(clockToleranceSeconds)||clockToleranceSeconds<0||clockToleranceSeconds>120)throw new Error('JWT lifetime policy is invalid');
 const audienceMatches=aud=>Array.isArray(aud)?aud.includes(audience):aud===audience;
 return Object.freeze({
  issueAccessToken({subject,tenantId,tokenVersion=0,expiresInSeconds=accessTokenSeconds}){
   if(!text(subject,200)||!text(tenantId,200)||!Number.isSafeInteger(tokenVersion)||tokenVersion<0||!Number.isSafeInteger(expiresInSeconds)||expiresInSeconds<60||expiresInSeconds>accessTokenSeconds)throw new Error('Invalid access-token subject or lifetime');
   const now=Math.floor(clock()/1000);
   const header={alg:'HS256',typ:'JWT',kid:activeKid};
   const payload={iss:issuer,aud:audience,sub:subject,tid:tenantId,ver:tokenVersion,iat:now,nbf:now,exp:now+expiresInSeconds,jti:randomUUID()};
   const input=b64url(header)+'.'+b64url(payload);
   const signature=createHmac('sha256',keyring.get(activeKid)).update(input).digest('base64url');
   return input+'.'+signature;
  },
  verify(token){
   if(typeof token!=='string'||token.length<40||token.length>16384)throw new Error('Invalid access token');
   const parts=token.split('.');if(parts.length!==3)throw new Error('Invalid access token');
   let header,payload;
   try{header=JSON.parse(parseB64url(parts[0]).toString('utf8'));payload=JSON.parse(parseB64url(parts[1]).toString('utf8'));}catch{throw new Error('Invalid access token');}
   if(!header||Array.isArray(header)||header.alg!=='HS256'||header.typ!=='JWT'||!text(header.kid,80)||!payload||Array.isArray(payload))throw new Error('Invalid access token');
   const secret=keyring.get(header.kid);if(!secret)throw new Error('Invalid access token');
   const expected=createHmac('sha256',secret).update(parts[0]+'.'+parts[1]).digest();
   let received;try{received=parseB64url(parts[2]);}catch{throw new Error('Invalid access token');}
   if(received.length!==expected.length||!timingSafeEqual(received,expected))throw new Error('Invalid access token');
   const now=Math.floor(clock()/1000),tol=clockToleranceSeconds;
   if(payload.iss!==issuer||!audienceMatches(payload.aud)||!text(payload.sub,200)||!text(payload.tid,200)||!text(payload.jti,100)||!Number.isSafeInteger(payload.ver)||payload.ver<0||!Number.isSafeInteger(payload.iat)||!Number.isSafeInteger(payload.exp)||payload.exp<=payload.iat||payload.exp-payload.iat>accessTokenSeconds||payload.iat>now+tol||payload.exp<=now-tol||(payload.nbf!==undefined&&(!Number.isSafeInteger(payload.nbf)||payload.nbf>now+tol)))throw new Error('Invalid or expired access token');
   return Object.freeze({subject:payload.sub,tenantId:payload.tid,tokenVersion:payload.ver,issuedAt:payload.iat,expiresAt:payload.exp,tokenId:payload.jti,issuer:payload.iss,audience:payload.aud});
  }
 });
}

export class AuthenticationError extends Error{constructor(){super('Authentication required');this.name='AuthenticationError';this.status=401;this.code='UNAUTHORIZED';}}
/** Verify bearer token, then reload account, tenant membership and roles on every request. */
export function createPrincipalResolver({jwt,loadPrincipal}){
 if(typeof jwt?.verify!=='function'||typeof loadPrincipal!=='function')throw new Error('JWT verifier and principal repository required');
 return async function resolvePrincipal(request){
  const raw=request?.headers?.get?.('authorization')??request?.headers?.authorization??request?.headers?.Authorization;
  if(typeof raw!=='string'||!/^Bearer [A-Za-z0-9._-]{40,16384}$/.test(raw))throw new AuthenticationError();
  let claims;try{claims=jwt.verify(raw.slice(7));}catch{throw new AuthenticationError();}
  // Repository errors deliberately propagate as 5xx; they are not misreported as bad credentials.
  const stored=await loadPrincipal({userId:claims.subject,tenantId:claims.tenantId});
  if(!stored||stored.active!==true||stored.userId!==claims.subject||stored.tenantId!==claims.tenantId||stored.tokenVersion!==claims.tokenVersion||!Array.isArray(stored.roles))throw new AuthenticationError();
  const roles=[...new Set(stored.roles.filter(role=>typeof role==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(role)))];
  return Object.freeze({verified:true,userId:stored.userId,tenantId:stored.tenantId,roles,tokenVersion:stored.tokenVersion,displayName:stored.displayName??null});
 };
}

/** Exact-IP trusted-proxy handling. Forwarded headers are ignored unless the TCP peer is trusted. */
export function resolveClientAddress({remoteAddress,forwardedFor,trustedProxyAddresses=[]}){
 if(isIP(remoteAddress)!==4&&isIP(remoteAddress)!==6)return 'unknown';
 const trusted=new Set(trustedProxyAddresses.filter(ip=>isIP(ip)>0));
 if(!trusted.has(remoteAddress)||typeof forwardedFor!=='string'||forwardedFor.length>512)return remoteAddress;
 const hops=forwardedFor.split(',').map(x=>x.trim());
 if(!hops.length||hops.length>10||hops.some(ip=>isIP(ip)===0))return remoteAddress;
 for(let i=hops.length-1;i>=0;i--)if(!trusted.has(hops[i]))return hops[i];
 return remoteAddress;
}

/** Persistent, distributed rate limiter. The store must increment atomically and retain only HMAC digests. */
export function createAuthRateLimiter({store,keySecret,limit=10,windowSeconds=60,clock=()=>Date.now()}){
 if(typeof store?.incrementRateLimit!=='function'||typeof keySecret!=='string'||Buffer.byteLength(keySecret)<32||!Number.isSafeInteger(limit)||limit<1||limit>10000||!Number.isSafeInteger(windowSeconds)||windowSeconds<1||windowSeconds>3600)throw new Error('Shared rate-limit store and valid policy required');
 return Object.freeze({async consume({key,scope}){
  if(!text(key,512)||!text(scope,100))throw new Error('Rate-limit key invalid');
  const digest=createHmac('sha256',keySecret).update(scope+'\0'+key).digest('hex');
  const now=Math.floor(clock()/1000),windowStart=Math.floor(now/windowSeconds)*windowSeconds;
  let count;try{count=await store.incrementRateLimit({keyDigest:digest,windowStart});}catch{const error=new Error('Rate-limit service unavailable');error.code='RATE_LIMIT_STORE_UNAVAILABLE';error.status=503;throw error;}
  if(!Number.isSafeInteger(count)||count<1)throw new Error('Rate-limit store returned an invalid count');
  return Object.freeze({allowed:count<=limit,count,remaining:Math.max(0,limit-count),retryAfterSeconds:Math.max(1,windowStart+windowSeconds-now)});
 }});
}

/** Strict exact-origin CORS decision; wildcard origins are never accepted. */
export function corsDecision({origin,allowedOrigins=[],credentials=false,production=false}){
 if(!Array.isArray(allowedOrigins)||allowedOrigins.includes('*')||allowedOrigins.some(value=>{try{const parsed=new URL(value);return parsed.origin!==value||parsed.username||parsed.password||(production&&parsed.protocol!=='https:');}catch{return true;}}))throw new Error('CORS requires an explicit valid origin allowlist');
 if(origin===undefined||origin===null||origin==='')return Object.freeze({allowed:true,headers:{}});
 let parsed;try{parsed=new URL(origin);}catch{return Object.freeze({allowed:false,headers:{}});}
 if(parsed.origin!==origin||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash||(production&&parsed.protocol!=='https:')||!allowedOrigins.includes(origin))return Object.freeze({allowed:false,headers:{}});
 const headers={'access-control-allow-origin':origin,'vary':'Origin'};
 if(credentials)headers['access-control-allow-credentials']='true';
 return Object.freeze({allowed:true,headers});
}

/** Cookie-authenticated unsafe methods require same-origin and a constant-time double-submit token. */
export function verifyCsrf({method,authMode='bearer',origin,expectedOrigin,cookieToken,headerToken}){
 if(!['POST','PUT','PATCH','DELETE'].includes(String(method).toUpperCase())||authMode==='bearer')return true;
 if(authMode!=='cookie'||!text(origin,512)||origin!==expectedOrigin||!text(cookieToken,256)||!text(headerToken,256))return false;
 return equalText(cookieToken,headerToken);
}

/** Baseline browser hardening headers. CSP is opt-in until each app has completed report-only tuning. */
export function securityHeaders({production=false,contentSecurityPolicy=null,cspMode='report-only',hstsMaxAge=31536000,hstsIncludeSubdomains=false,permissionsPolicy='camera=(self), microphone=(), geolocation=(self)'}={}){
 const headers={
  'x-content-type-options':'nosniff',
  'x-frame-options':'DENY',
  'referrer-policy':'strict-origin-when-cross-origin',
  'permissions-policy':permissionsPolicy,
  'cross-origin-opener-policy':'same-origin-allow-popups',
  'cross-origin-resource-policy':'same-site',
  'cache-control':'no-store'
 };
 if(typeof permissionsPolicy!=='string'||permissionsPolicy.length>512||/[\r\n]/.test(permissionsPolicy))throw new Error('Invalid permissions policy');
 if(contentSecurityPolicy){if(typeof contentSecurityPolicy!=='string'||contentSecurityPolicy.length>4096||/[\r\n]/.test(contentSecurityPolicy)||!['report-only','enforce'].includes(cspMode))throw new Error('Invalid CSP policy');headers[cspMode==='enforce'?'content-security-policy':'content-security-policy-report-only']=contentSecurityPolicy;}
 if(production){if(!Number.isSafeInteger(hstsMaxAge)||hstsMaxAge<86400||hstsMaxAge>63072000)throw new Error('Invalid HSTS max-age');headers['strict-transport-security']=`max-age=${hstsMaxAge}${hstsIncludeSubdomains?'; includeSubDomains':''}`};
 return Object.freeze(headers);
}

/** Read a Fetch API request body with a hard byte ceiling, including chunked bodies. */
export async function readBodyLimited(request,{maxBytes=1_000_000}={}){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>50_000_000)throw new Error('Invalid body limit');
 const length=request?.headers?.get?.('content-length');
 if(length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>maxBytes)){if(request?.body)request.body.cancel().catch(()=>{});throw Object.assign(new Error('Request body too large'),{status:413,code:'PAYLOAD_TOO_LARGE'});}
 if(!request?.body)return Buffer.alloc(0);
 const reader=request.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){reader.cancel().catch(()=>{});throw Object.assign(new Error('Request body too large'),{status:413,code:'PAYLOAD_TOO_LARGE'});}chunks.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 return Buffer.concat(chunks,total);
}

/** Minimal length policy; actual hashing must use Argon2id or a reviewed bcrypt adapter. */
export function assertPasswordPolicy(password){
 if(typeof password!=='string'||Buffer.byteLength(password,'utf8')<12||Buffer.byteLength(password,'utf8')>128||/^\s+$/.test(password))throw new Error('Password must contain 12–128 UTF-8 bytes');
 if(['password123!','qwerty123456','123456789012','letmein123456'].includes(password.toLowerCase()))throw new Error('Choose a less common password');
 return true;
}

/** Production startup checks prevent weak/reused secrets and permissive CORS. */
export function assertProductionSecurityConfig({jwtKeys,rateLimitSecret,otpSecret,configEncryptionSecret,configEncryptionEnabled=false,allowedOrigins,uploadsEnabled=false,malwareScanEnabled=false,trustedProxyAddresses=[]}){
 const signingKeys=jwtKeys&&typeof jwtKeys==='object'?Object.values(jwtKeys):[];
 const values=[...signingKeys,rateLimitSecret,otpSecret,...(configEncryptionSecret?[configEncryptionSecret]:[])];
 if(!signingKeys.length||values.some(x=>typeof x!=='string'||Buffer.byteLength(x)<32)||new Set(values).size!==values.length||(configEncryptionEnabled&&!configEncryptionSecret))throw new Error('Production secrets must be strong, independently generated and never reused');
 if(!Array.isArray(allowedOrigins)||!allowedOrigins.length||allowedOrigins.includes('*')||allowedOrigins.some(origin=>{try{return new URL(origin).protocol!=='https:'||new URL(origin).origin!==origin;}catch{return true;}}))throw new Error('Production CORS must use exact HTTPS origins');
 if(uploadsEnabled&&!malwareScanEnabled)throw new Error('Production uploads require malware scanning');
 if(!Array.isArray(trustedProxyAddresses)||trustedProxyAddresses.some(ip=>isIP(ip)===0))throw new Error('Trusted proxy list contains an invalid IP address');
 return true;
}

export const newCorrelationId=()=>randomUUID();
