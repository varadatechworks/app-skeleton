-- Auth/session security primitives. Apply after 0001_core.sql.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0 CHECK(token_version>=0);
-- Refresh rows and OTP challenges are tenant-RLS protected. The digest-only lookup table
-- intentionally has no RLS so an opaque refresh token can be routed before tenant context
-- is known; it contains no user ID or plaintext credential and is accessed only by the
-- server-side security-store adapter. Rate-limit keys are HMAC digests, never raw IPs.
CREATE TABLE IF NOT EXISTS skeleton_refresh_sessions (
 id UUID PRIMARY KEY, family_id UUID NOT NULL, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
 token_version INTEGER NOT NULL CHECK(token_version>=0), token_hash CHAR(64) NOT NULL UNIQUE,
 expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 consumed_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ, replaced_by_id UUID,
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,user_id) REFERENCES app_users(tenant_id,id),
 FOREIGN KEY(tenant_id,replaced_by_id) REFERENCES skeleton_refresh_sessions(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS idx_skeleton_refresh_user ON skeleton_refresh_sessions(tenant_id,user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_skeleton_refresh_family ON skeleton_refresh_sessions(tenant_id,family_id);
ALTER TABLE skeleton_refresh_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE skeleton_refresh_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS skeleton_refresh_tenant ON skeleton_refresh_sessions;
CREATE POLICY skeleton_refresh_tenant ON skeleton_refresh_sessions USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

CREATE TABLE IF NOT EXISTS skeleton_refresh_lookup (
 token_hash CHAR(64) PRIMARY KEY, session_id UUID NOT NULL, family_id UUID NOT NULL, tenant_id TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_skeleton_refresh_lookup_family ON skeleton_refresh_lookup(family_id);

CREATE TABLE IF NOT EXISTS skeleton_otp_challenges (
 id UUID PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, purpose TEXT NOT NULL,
 digest CHAR(64) NOT NULL, expires_at TIMESTAMPTZ NOT NULL, resend_after TIMESTAMPTZ NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), consumed_at TIMESTAMPTZ,
 UNIQUE(tenant_id,user_id,purpose), FOREIGN KEY(tenant_id,user_id) REFERENCES app_users(tenant_id,id)
);
ALTER TABLE skeleton_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE skeleton_otp_challenges FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS skeleton_otp_tenant ON skeleton_otp_challenges;
CREATE POLICY skeleton_otp_tenant ON skeleton_otp_challenges USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

CREATE TABLE IF NOT EXISTS skeleton_auth_rate_limits (
 key_digest CHAR(64) NOT NULL, window_start BIGINT NOT NULL, request_count INTEGER NOT NULL CHECK(request_count>0),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(key_digest,window_start)
);
CREATE INDEX IF NOT EXISTS idx_skeleton_auth_rate_limit_window ON skeleton_auth_rate_limits(window_start);
-- Runtime grants must be least-privilege: session/OTP tables need SELECT/INSERT/UPDATE;
-- refresh_lookup needs SELECT/INSERT; rate-limit buckets need SELECT/INSERT/UPDATE/DELETE for
-- bounded cleanup. Do not grant TRUNCATE/DDL; the runtime role must not own tenant tables
-- and must not have BYPASSRLS. Keep the digest-only lookup table inaccessible to app users.
