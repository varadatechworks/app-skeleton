-- D1 security persistence schema. Every adapter query MUST include tenant_id predicates.
ALTER TABLE app_users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0 CHECK(token_version>=0);
-- The digest-only refresh lookup is global solely to resolve an opaque token to its tenant.
CREATE TABLE IF NOT EXISTS skeleton_refresh_sessions (
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
 token_version INTEGER NOT NULL CHECK(token_version>=0), token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64),
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 consumed_at TEXT, revoked_at TEXT, replaced_by_id TEXT,
 FOREIGN KEY(tenant_id,user_id) REFERENCES app_users(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS idx_skeleton_refresh_user ON skeleton_refresh_sessions(tenant_id,user_id,revoked_at);
CREATE INDEX IF NOT EXISTS idx_skeleton_refresh_family ON skeleton_refresh_sessions(tenant_id,family_id);
CREATE TABLE IF NOT EXISTS skeleton_refresh_lookup (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64), session_id TEXT NOT NULL,
 family_id TEXT NOT NULL, tenant_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_skeleton_refresh_lookup_family ON skeleton_refresh_lookup(family_id);
CREATE TABLE IF NOT EXISTS skeleton_otp_challenges (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, purpose TEXT NOT NULL,
 digest TEXT NOT NULL CHECK(length(digest)=64), expires_at TEXT NOT NULL, resend_after TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, consumed_at TEXT,
 UNIQUE(tenant_id,user_id,purpose), FOREIGN KEY(tenant_id,user_id) REFERENCES app_users(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS skeleton_auth_rate_limits (
 key_digest TEXT NOT NULL CHECK(length(key_digest)=64), window_start INTEGER NOT NULL,
 request_count INTEGER NOT NULL CHECK(request_count>0), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(key_digest,window_start)
);
CREATE INDEX IF NOT EXISTS idx_skeleton_auth_rate_limit_window ON skeleton_auth_rate_limits(window_start);
