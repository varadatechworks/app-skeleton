import {timingSafeEqual} from 'node:crypto';
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const required=value=>typeof value==='string'&&value.length>0&&value.length<=200;
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
async function tenantTransaction(pool,tenantId,work){
 if(!required(tenantId)||typeof pool?.connect!=='function')throw new Error('Verified tenant and PostgreSQL pool required');
 const client=await pool.connect();let begun=false;
 try{await client.query('BEGIN');begun=true;await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);const value=await work(client);await client.query('COMMIT');begun=false;return value;}
 catch(error){if(begun)try{await client.query('ROLLBACK');}catch{}throw error;}
 finally{client.release();}
}

/**
 * Durable auth store. Refresh-token lookup is routed through a digest-only global index;
 * the actual session and OTP rows remain tenant-RLS protected. Never expose this adapter
 * directly to clients. The global rate-limit table stores only HMAC digests, never IPs.
 */
export function createPgSecurityStore(pool){
 if(typeof pool?.connect!=='function'||typeof pool?.query!=='function')throw new Error('PostgreSQL pool required');
 return Object.freeze({
  async createSession(session){
   if(!uuid(session?.id)||!uuid(session?.familyId)||!required(session?.tenantId)||!required(session?.userId)||!hash(session?.tokenHash)||!Number.isSafeInteger(session?.tokenVersion)||session.tokenVersion<0||!Number.isFinite(Date.parse(session?.expiresAt)))throw new Error('Invalid refresh session');
   return tenantTransaction(pool,session.tenantId,async client=>{
    const account=await client.query(`SELECT status,token_version FROM app_users WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[session.tenantId,session.userId]);
    if(account.rows[0]?.status!=='active'||account.rows[0]?.token_version!==session.tokenVersion)throw new Error('Account is inactive or session version is stale');
    await client.query(`INSERT INTO skeleton_refresh_sessions(id,family_id,tenant_id,user_id,token_version,token_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,[session.id,session.familyId,session.tenantId,session.userId,session.tokenVersion,session.tokenHash,session.expiresAt]);
    await client.query(`INSERT INTO skeleton_refresh_lookup(token_hash,session_id,family_id,tenant_id) VALUES($1,$2,$3,$4)`,[session.tokenHash,session.id,session.familyId,session.tenantId]);return true;
   });
  },
  async rotateSession({tokenHash,replacement,now}){
   if(!hash(tokenHash)||!uuid(replacement?.id)||!hash(replacement?.tokenHash)||!Number.isFinite(Date.parse(replacement?.expiresAt))||!Number.isFinite(Date.parse(now)))throw new Error('Invalid refresh rotation');
   const route=await pool.query(`SELECT session_id,tenant_id FROM skeleton_refresh_lookup WHERE token_hash=$1`,[tokenHash]);
   const lookup=route.rows[0];if(!lookup)return {status:'invalid'};
   return tenantTransaction(pool,lookup.tenant_id,async client=>{
    const found=await client.query(`SELECT id,family_id,tenant_id,user_id,token_version,expires_at,consumed_at,revoked_at FROM skeleton_refresh_sessions WHERE id=$1 AND tenant_id=$2 FOR UPDATE`,[lookup.session_id,lookup.tenant_id]);
    const old=found.rows[0];if(!old)return {status:'invalid'};
    if(old.consumed_at||old.revoked_at){await client.query(`UPDATE app_users SET token_version=token_version+1,updated_at=now() WHERE tenant_id=$1 AND id=$2`,[old.tenant_id,old.user_id]);await client.query(`UPDATE skeleton_refresh_sessions SET revoked_at=COALESCE(revoked_at,$3) WHERE tenant_id=$1 AND user_id=$2 AND revoked_at IS NULL`,[old.tenant_id,old.user_id,now]);return {status:'reused',familyId:old.family_id};}
    const account=await client.query(`SELECT status,token_version FROM app_users WHERE tenant_id=$1 AND id=$2 FOR SHARE`,[old.tenant_id,old.user_id]);
    if(account.rows[0]?.status!=='active'||account.rows[0]?.token_version!==old.token_version){await client.query(`UPDATE skeleton_refresh_sessions SET revoked_at=$3 WHERE tenant_id=$1 AND family_id=$2 AND revoked_at IS NULL`,[old.tenant_id,old.family_id,now]);return {status:'expired'};}
    if(Date.parse(old.expires_at)<=Date.parse(now)){await client.query(`UPDATE skeleton_refresh_sessions SET revoked_at=$2 WHERE tenant_id=$1 AND id=$3`,[old.tenant_id,now,old.id]);return {status:'expired'};}
    // Insert replacement first so the self-referencing replaced_by_id FK is valid.
    await client.query(`INSERT INTO skeleton_refresh_sessions(id,family_id,tenant_id,user_id,token_version,token_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,[replacement.id,old.family_id,old.tenant_id,old.user_id,old.token_version,replacement.tokenHash,replacement.expiresAt]);
    const changed=await client.query(`UPDATE skeleton_refresh_sessions SET consumed_at=$3,replaced_by_id=$4 WHERE tenant_id=$1 AND id=$2 AND consumed_at IS NULL AND revoked_at IS NULL RETURNING id`,[old.tenant_id,old.id,now,replacement.id]);
    if(changed.rowCount!==1)throw new Error('Refresh session changed during rotation');
    await client.query(`INSERT INTO skeleton_refresh_lookup(token_hash,session_id,family_id,tenant_id) VALUES($1,$2,$3,$4)`,[replacement.tokenHash,replacement.id,old.family_id,old.tenant_id]);
    return {status:'rotated',session:{userId:old.user_id,tenantId:old.tenant_id,tokenVersion:old.token_version,familyId:old.family_id}};
   });
  },
  async revokeTokenHash(tokenHash){
   if(!hash(tokenHash))return false;const route=await pool.query(`SELECT session_id,tenant_id FROM skeleton_refresh_lookup WHERE token_hash=$1`,[tokenHash]);const lookup=route.rows[0];if(!lookup)return false;
   return tenantTransaction(pool,lookup.tenant_id,async client=>{const r=await client.query(`UPDATE skeleton_refresh_sessions SET revoked_at=now() WHERE tenant_id=$1 AND id=$2 AND revoked_at IS NULL AND consumed_at IS NULL RETURNING id`,[lookup.tenant_id,lookup.session_id]);return r.rowCount===1;});
  },
  async revokeFamily(familyId){
   if(!required(familyId))return 0;const route=await pool.query(`SELECT tenant_id,session_id FROM skeleton_refresh_lookup WHERE family_id=$1 LIMIT 1`,[familyId]);const lookup=route.rows[0];if(!lookup)return 0;
   return tenantTransaction(pool,lookup.tenant_id,async client=>{const owner=await client.query(`SELECT user_id FROM skeleton_refresh_sessions WHERE tenant_id=$1 AND id=$2`,[lookup.tenant_id,lookup.session_id]);const userId=owner.rows[0]?.user_id;if(!userId)return 0;await client.query(`UPDATE app_users SET token_version=token_version+1,updated_at=now() WHERE tenant_id=$1 AND id=$2`,[lookup.tenant_id,userId]);const r=await client.query(`UPDATE skeleton_refresh_sessions SET revoked_at=now() WHERE tenant_id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id`,[lookup.tenant_id,userId]);return r.rowCount;});
  },
  async revokeUserSessions({userId,tenantId}){if(!required(userId)||!required(tenantId))throw new Error('Verified account context required');return tenantTransaction(pool,tenantId,async client=>{const account=await client.query(`UPDATE app_users SET token_version=token_version+1,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id`,[tenantId,userId]);if(account.rowCount!==1)throw new Error('Account not found');const r=await client.query(`UPDATE skeleton_refresh_sessions SET revoked_at=now() WHERE tenant_id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id`,[tenantId,userId]);return r.rowCount;});},
  async incrementRateLimit({keyDigest,windowStart}){if(!hash(keyDigest)||!Number.isSafeInteger(windowStart)||windowStart<0)throw new Error('Invalid rate-limit bucket');const r=await pool.query(`INSERT INTO skeleton_auth_rate_limits(key_digest,window_start,request_count) VALUES($1,$2,1) ON CONFLICT(key_digest,window_start) DO UPDATE SET request_count=skeleton_auth_rate_limits.request_count+1 RETURNING request_count`,[keyDigest,windowStart]);return r.rows[0]?.request_count;},
  async cleanupRateLimits(beforeWindow){if(!Number.isSafeInteger(beforeWindow)||beforeWindow<0)throw new Error('Invalid cleanup window');const r=await pool.query(`DELETE FROM skeleton_auth_rate_limits WHERE window_start<$1 RETURNING key_digest`,[beforeWindow]);return r.rowCount;},
  async issueOtp({id,tenantId,userId,purpose,digest:otpHash,expiresAt,resendAfter,now}){
   if(!required(id)||!required(tenantId)||!required(userId)||!required(purpose)||!hash(otpHash)||![expiresAt,resendAfter,now].every(x=>Number.isFinite(Date.parse(x))))throw new Error('Invalid OTP challenge');
   return tenantTransaction(pool,tenantId,async client=>{const r=await client.query(`INSERT INTO skeleton_otp_challenges(id,tenant_id,user_id,purpose,digest,expires_at,resend_after,attempts,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,0,$8)
    ON CONFLICT(tenant_id,user_id,purpose) DO UPDATE SET id=EXCLUDED.id,digest=EXCLUDED.digest,expires_at=EXCLUDED.expires_at,resend_after=EXCLUDED.resend_after,attempts=0,consumed_at=NULL,created_at=EXCLUDED.created_at
    WHERE skeleton_otp_challenges.resend_after<=$8 RETURNING id`,[id,tenantId,userId,purpose,otpHash,expiresAt,resendAfter,now]);return r.rowCount===1;});
  },
  async consumeOtp({tenantId,userId,purpose,digest:otpHash,now,maxAttempts}){
   if(!required(tenantId)||!required(userId)||!required(purpose)||!hash(otpHash)||!Number.isFinite(Date.parse(now))||!Number.isSafeInteger(maxAttempts)||maxAttempts<1)throw new Error('Invalid OTP verification');
   return tenantTransaction(pool,tenantId,async client=>{const found=await client.query(`SELECT id,digest,expires_at,attempts,consumed_at FROM skeleton_otp_challenges WHERE tenant_id=$1 AND user_id=$2 AND purpose=$3 FOR UPDATE`,[tenantId,userId,purpose]);const row=found.rows[0];if(!row||row.consumed_at||Date.parse(row.expires_at)<=Date.parse(now)||row.attempts>=maxAttempts)return false;
    const left=Buffer.from(row.digest,'hex'),right=Buffer.from(otpHash,'hex'),valid=left.length===right.length&&timingSafeEqual(left,right);
    if(!valid){const attempts=row.attempts+1;await client.query(`UPDATE skeleton_otp_challenges SET attempts=$2,consumed_at=CASE WHEN $2 >= $3 THEN $4 ELSE consumed_at END WHERE tenant_id=$5 AND id=$1`,[row.id,attempts,maxAttempts,now,tenantId]);return false;}
    await client.query(`UPDATE skeleton_otp_challenges SET consumed_at=$3 WHERE tenant_id=$1 AND id=$2 AND consumed_at IS NULL`,[tenantId,row.id,now]);return true;});
  },
  async revokeOtp({id,tenantId,userId,purpose}){if(!required(id)||!required(tenantId)||!required(userId)||!required(purpose))return false;return tenantTransaction(pool,tenantId,async client=>{const r=await client.query(`UPDATE skeleton_otp_challenges SET consumed_at=now() WHERE tenant_id=$1 AND user_id=$2 AND purpose=$3 AND id=$4 AND consumed_at IS NULL RETURNING id`,[tenantId,userId,purpose,id]);return r.rowCount===1;});}
 });
}
