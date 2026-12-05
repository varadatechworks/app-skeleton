const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const required=value=>typeof value==='string'&&value.length>0&&value.length<=200;
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const statement=(db,sql,args=[])=>db.prepare(sql).bind(...args);
const changes=result=>result?.meta?.changes??result?.changes??0;

/** D1-backed security store. Every tenant-owned statement is explicitly tenant-scoped. */
export function createD1SecurityStore(db){
 if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')throw new Error('Cloudflare D1 binding with batch support required');
 return Object.freeze({
  async createSession(session){
   if(!uuid(session?.id)||!uuid(session?.familyId)||!required(session?.tenantId)||!required(session?.userId)||!hash(session?.tokenHash)||!Number.isSafeInteger(session?.tokenVersion)||session.tokenVersion<0||!Number.isFinite(Date.parse(session?.expiresAt)))throw new Error('Invalid refresh session');
   const results=await db.batch([
    statement(db,`INSERT INTO skeleton_refresh_sessions(id,family_id,tenant_id,user_id,token_version,token_hash,expires_at)
      SELECT ?,?,?,?,?,?,? FROM app_users WHERE tenant_id=? AND id=? AND status='active' AND token_version=?`,[session.id,session.familyId,session.tenantId,session.userId,session.tokenVersion,session.tokenHash,session.expiresAt,session.tenantId,session.userId,session.tokenVersion]),
    statement(db,`INSERT INTO skeleton_refresh_lookup(token_hash,session_id,family_id,tenant_id)
      SELECT token_hash,id,family_id,tenant_id FROM skeleton_refresh_sessions WHERE tenant_id=? AND id=?`,[session.tenantId,session.id])
   ]);
   if(changes(results[0])!==1||changes(results[1])!==1)throw new Error('Account is inactive or session version is stale');return true;
  },
  async rotateSession({tokenHash,replacement,now}){
   if(!hash(tokenHash)||!uuid(replacement?.id)||!hash(replacement?.tokenHash)||!Number.isFinite(Date.parse(replacement?.expiresAt))||!Number.isFinite(Date.parse(now)))throw new Error('Invalid refresh rotation');
   const lookup=await statement(db,`SELECT session_id,tenant_id FROM skeleton_refresh_lookup WHERE token_hash=?`,[tokenHash]).first();if(!lookup)return {status:'invalid'};
   const old=await statement(db,`SELECT s.id,s.family_id,s.tenant_id,s.user_id,s.token_version,s.expires_at,s.consumed_at,s.revoked_at,u.status AS user_status,u.token_version AS current_version
     FROM skeleton_refresh_sessions s JOIN app_users u ON u.tenant_id=s.tenant_id AND u.id=s.user_id WHERE s.tenant_id=? AND s.id=?`,[lookup.tenant_id,lookup.session_id]).first();if(!old)return {status:'invalid'};
   if(old.consumed_at||old.revoked_at){await this.revokeFamily(old.family_id);return {status:'reused',familyId:old.family_id};}
   if(old.user_status!=='active'||old.current_version!==old.token_version){await this.revokeFamily(old.family_id);return {status:'expired'};}
   if(Date.parse(old.expires_at)<=Date.parse(now)){await statement(db,`UPDATE skeleton_refresh_sessions SET revoked_at=? WHERE tenant_id=? AND id=? AND revoked_at IS NULL`,[now,old.tenant_id,old.id]).run();return {status:'expired'};}
   const results=await db.batch([
    statement(db,`UPDATE skeleton_refresh_sessions SET consumed_at=?,replaced_by_id=? WHERE tenant_id=? AND id=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>? AND token_version=(SELECT token_version FROM app_users WHERE tenant_id=? AND id=? AND status='active')`,[now,replacement.id,old.tenant_id,old.id,now,old.tenant_id,old.user_id]),
    statement(db,`INSERT INTO skeleton_refresh_sessions(id,family_id,tenant_id,user_id,token_version,token_hash,expires_at)
      SELECT ?,family_id,tenant_id,user_id,token_version,?,?,? FROM skeleton_refresh_sessions WHERE tenant_id=? AND id=? AND consumed_at=? AND replaced_by_id=? AND revoked_at IS NULL`,[replacement.id,replacement.tokenHash,replacement.expiresAt,old.tenant_id,old.id,now,replacement.id]),
    statement(db,`INSERT INTO skeleton_refresh_lookup(token_hash,session_id,family_id,tenant_id)
      SELECT token_hash,id,family_id,tenant_id FROM skeleton_refresh_sessions WHERE tenant_id=? AND id=?`,[old.tenant_id,replacement.id])
   ]);
   if(changes(results[0])!==1){await this.revokeFamily(old.family_id);return {status:'reused',familyId:old.family_id};}
   if(changes(results[1])!==1||changes(results[2])!==1)throw new Error('Refresh rotation could not be committed');
   return {status:'rotated',session:{userId:old.user_id,tenantId:old.tenant_id,tokenVersion:old.token_version,familyId:old.family_id}};
  },
  async revokeTokenHash(tokenHash){if(!hash(tokenHash))return false;const lookup=await statement(db,`SELECT session_id,tenant_id FROM skeleton_refresh_lookup WHERE token_hash=?`,[tokenHash]).first();if(!lookup)return false;const r=await statement(db,`UPDATE skeleton_refresh_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND id=? AND revoked_at IS NULL AND consumed_at IS NULL RETURNING id`,[lookup.tenant_id,lookup.session_id]).first();return Boolean(r);},
  async revokeFamily(familyId){if(!required(familyId))return 0;const lookup=await statement(db,`SELECT tenant_id,session_id FROM skeleton_refresh_lookup WHERE family_id=? LIMIT 1`,[familyId]).first();if(!lookup)return 0;const owner=await statement(db,`SELECT user_id FROM skeleton_refresh_sessions WHERE tenant_id=? AND id=?`,[lookup.tenant_id,lookup.session_id]).first();if(!owner?.user_id)return 0;const results=await db.batch([statement(db,`UPDATE app_users SET token_version=token_version+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND id=?`,[lookup.tenant_id,owner.user_id]),statement(db,`UPDATE skeleton_refresh_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND user_id=? AND revoked_at IS NULL`,[lookup.tenant_id,owner.user_id])]);return changes(results[1]);},
  async revokeUserSessions({userId,tenantId}){if(!required(userId)||!required(tenantId))throw new Error('Verified account context required');const results=await db.batch([statement(db,`UPDATE app_users SET token_version=token_version+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND id=?`,[tenantId,userId]),statement(db,`UPDATE skeleton_refresh_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND user_id=? AND revoked_at IS NULL`,[tenantId,userId])]);if(changes(results[0])!==1)throw new Error('Account not found');return changes(results[1]);},
  async incrementRateLimit({keyDigest,windowStart}){if(!hash(keyDigest)||!Number.isSafeInteger(windowStart)||windowStart<0)throw new Error('Invalid rate-limit bucket');const row=await statement(db,`INSERT INTO skeleton_auth_rate_limits(key_digest,window_start,request_count) VALUES(?,?,1) ON CONFLICT(key_digest,window_start) DO UPDATE SET request_count=skeleton_auth_rate_limits.request_count+1 RETURNING request_count`,[keyDigest,windowStart]).first();return row?.request_count;},
  async cleanupRateLimits(beforeWindow){if(!Number.isSafeInteger(beforeWindow)||beforeWindow<0)throw new Error('Invalid cleanup window');const r=await statement(db,`DELETE FROM skeleton_auth_rate_limits WHERE window_start<?`,[beforeWindow]).run();return changes(r);},
  async issueOtp({id,tenantId,userId,purpose,digest:otpHash,expiresAt,resendAfter,now}){if(!uuid(id)||!required(tenantId)||!required(userId)||!required(purpose)||!hash(otpHash)||![expiresAt,resendAfter,now].every(x=>Number.isFinite(Date.parse(x))))throw new Error('Invalid OTP challenge');const row=await statement(db,`INSERT INTO skeleton_otp_challenges(id,tenant_id,user_id,purpose,digest,expires_at,resend_after,attempts,created_at)
    VALUES(?,?,?,?,?,?,?,0,?) ON CONFLICT(tenant_id,user_id,purpose) DO UPDATE SET id=excluded.id,digest=excluded.digest,expires_at=excluded.expires_at,resend_after=excluded.resend_after,attempts=0,consumed_at=NULL,created_at=excluded.created_at
    WHERE skeleton_otp_challenges.resend_after<=excluded.created_at RETURNING id`,[id,tenantId,userId,purpose,otpHash,expiresAt,resendAfter,now]).first();return Boolean(row);},
  async consumeOtp({tenantId,userId,purpose,digest:otpHash,now,maxAttempts}){if(!required(tenantId)||!required(userId)||!required(purpose)||!hash(otpHash)||!Number.isFinite(Date.parse(now))||!Number.isSafeInteger(maxAttempts)||maxAttempts<1)throw new Error('Invalid OTP verification');const failed=await statement(db,`UPDATE skeleton_otp_challenges SET attempts=attempts+1,consumed_at=CASE WHEN attempts+1>=? THEN ? ELSE consumed_at END
    WHERE tenant_id=? AND user_id=? AND purpose=? AND digest<>? AND consumed_at IS NULL AND expires_at>? AND attempts<? RETURNING id`,[maxAttempts,now,tenantId,userId,purpose,otpHash,now,maxAttempts]).first();if(failed)return false;const accepted=await statement(db,`UPDATE skeleton_otp_challenges SET consumed_at=? WHERE tenant_id=? AND user_id=? AND purpose=? AND digest=? AND consumed_at IS NULL AND expires_at>? AND attempts<? RETURNING id`,[now,tenantId,userId,purpose,otpHash,now,maxAttempts]).first();return Boolean(accepted);},
  async revokeOtp({id,tenantId,userId,purpose}){if(!uuid(id)||!required(tenantId)||!required(userId)||!required(purpose))return false;const r=await statement(db,`UPDATE skeleton_otp_challenges SET consumed_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND user_id=? AND purpose=? AND id=? AND consumed_at IS NULL RETURNING id`,[tenantId,userId,purpose,id]).first();return Boolean(r);}
 });
}
