import {createHash,randomBytes,randomUUID} from 'node:crypto';

const digest=token=>createHash('sha256').update(token).digest('hex');
const validToken=token=>typeof token==='string'&&/^[A-Za-z0-9_-]{60,100}$/.test(token);

/** Refresh-token rotation with replay-family revocation. Store.rotateSession MUST be atomic. */
export function createRefreshSessionManager({store,issueAccessToken,ttlSeconds=1209600,clock=()=>Date.now()}){
 for(const method of ['createSession','rotateSession','revokeTokenHash','revokeFamily','revokeUserSessions'])if(typeof store?.[method]!=='function')throw new Error('Durable refresh-session store is incomplete');
 if(typeof issueAccessToken!=='function'||!Number.isSafeInteger(ttlSeconds)||ttlSeconds<300||ttlSeconds>7776000)throw new Error('Refresh-session policy invalid');
 const newToken=()=>randomBytes(48).toString('base64url');
 const expires=()=>new Date(clock()+ttlSeconds*1000).toISOString();
 return Object.freeze({
  async create({userId,tenantId,tokenVersion=0}){
   if(typeof userId!=='string'||!userId||typeof tenantId!=='string'||!tenantId||!Number.isSafeInteger(tokenVersion)||tokenVersion<0)throw new Error('Verified account context required');
   const refreshToken=newToken(),session={id:randomUUID(),familyId:randomUUID(),userId,tenantId,tokenVersion,tokenHash:digest(refreshToken),expiresAt:expires()};
   await store.createSession(session);
   return Object.freeze({accessToken:await issueAccessToken({subject:userId,tenantId,tokenVersion}),refreshToken,expiresAt:session.expiresAt});
  },
  async rotate(refreshToken){
   if(!validToken(refreshToken))throw new Error('Session is invalid or expired');
   const nextToken=newToken(),replacement={id:randomUUID(),tokenHash:digest(nextToken),expiresAt:expires()};
   const result=await store.rotateSession({tokenHash:digest(refreshToken),replacement,now:new Date(clock()).toISOString()});
   if(result?.status==='reused')throw new Error('Session is invalid or expired');
   if(result?.status!=='rotated'||!result.session?.userId||!result.session?.tenantId||!Number.isSafeInteger(result.session.tokenVersion))throw new Error('Session is invalid or expired');
   return Object.freeze({accessToken:await issueAccessToken({subject:result.session.userId,tenantId:result.session.tenantId,tokenVersion:result.session.tokenVersion}),refreshToken:nextToken,expiresAt:replacement.expiresAt});
  },
  async revoke(refreshToken){if(!validToken(refreshToken))return false;return store.revokeTokenHash(digest(refreshToken));},
  async revokeAll({userId,tenantId}){if(typeof userId!=='string'||!userId||typeof tenantId!=='string'||!tenantId)throw new Error('Verified account context required');return store.revokeUserSessions({userId,tenantId});}
 });
}
