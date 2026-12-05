# Security architecture, controls and production gates

**Status: security-hardened reusable foundation; not a security certification or a complete identity provider.** Controls below are implemented as modules/adapters and tests. Each consuming application must wire them into every route, job, upload, payment and administrative operation, configure its infrastructure, and pass its own security/UAT tests.

## Implemented controls

| Area | Foundation implementation | Required integration rule |
|---|---|---|
| Authentication | `modules/security/index.mjs`: HS256 JWT verification, `kid` key rotation, issuer/audience, `iat`/`nbf`/`exp`, bounded lifetime, subject, tenant and token-version checks | Use server-generated tokens. Keep signing keys in a secret manager. Roles are not trusted from JWT claims. |
| Current identity and RBAC | `createPrincipalResolver` reloads active user, tenant membership, token version and current roles from the database on every request. Existing `authorization` and `tenant` modules deny by default. | Do not construct `verified:true` actors from request body, query parameters, headers or client storage. Use a verified principal resolver. |
| Sessions | `modules/security/sessions.mjs`: 48-byte random refresh tokens, SHA-256 digests at rest, atomic single-use rotation, replay-family revocation and logout/revoke-all | `adapters/postgres/security-store.mjs` and `adapters/d1/security-store.mjs` implement persistence. Password reset/compromise must call `revokeAll`; this bumps the user token version and revokes all refresh sessions. |
| OTP / MFA step-up | `modules/security/otp.mjs`: cryptographic six-digit OTP, HMAC-only persistence, five-minute default expiry, five attempts, resend cooldown, one-time consume | Deliver through a consented provider; never log or persist the plaintext code. Use the shared rate limiter for send and verify. The consuming app must decide which actions require MFA. |
| Authentication throttling | `createAuthRateLimiter`; PostgreSQL/D1 stores use atomic shared counters keyed by HMAC digests, not raw IPs. Store outages fail closed with 503. | Also configure edge/WAF throttling for login, OTP, password reset and public endpoints. Clean expired buckets on a schedule. |
| Trusted proxy handling | `resolveClientAddress` trusts forwarded hops only when the TCP peer is on the configured exact-IP allowlist | Configure only actual ingress peers. Ensure ingress overwrites forwarded headers. Never trust arbitrary `X-Forwarded-For`. |
| HTTP boundary | `adapters/node-http/secure-handler.mjs` and `adapters/nextjs/index.mjs`: auth, permission checks, CORS, cookie CSRF, security headers, bounded streamed request bodies, safe errors and server-generated correlation IDs | Use the secure handler for fetch-compatible routes. Other frameworks must wire equivalent guards/interceptors. Rate-limited routes must supply a socket-derived client-key resolver. |
| CORS / CSRF | Exact origin allowlist; wildcard rejected; production requires HTTPS origins. Cookie-authenticated mutations require same-origin plus constant-time double-submit token. | Prefer bearer auth for native/mobile APIs or Secure/HttpOnly/SameSite cookies with CSRF for browser sessions. Never keep bearer/refresh tokens in `localStorage`. |
| Browser headers | `nosniff`, frame denial, referrer and same-origin camera/geolocation permissions policy, COOP/CORP, no-store; production HSTS. CSP is opt-in/report-only until tuned. | Enable CSP report-only, review violations, then enforce. Enable HSTS only when all served traffic is HTTPS; `includeSubDomains` is opt-in. |
| Uploads | `modules/storage/secure-upload.mjs`: size cap, byte-signature/MIME match, private object write, unique object key, entity/tenant authorization, ClamAV scan before persistence, cleanup on metadata failure | Use `adapters/storage/clamav.mjs`; scanner failure or `skipped` status blocks upload. Configure private/encrypted buckets, signed URL expiry, lifecycle, object versioning and tenant prefixes. |
| Tenant isolation | PostgreSQL RLS enabled/forced on tenant tables; refresh and OTP rows are tenant-RLS protected. D1 store includes tenant predicates on every tenant-owned query. | Runtime DB role must not own tables, be superuser or have `BYPASSRLS`. The digest-only refresh lookup and HMAC rate-limit buckets are intentionally global and contain no plaintext credentials/user IDs. |
| Payments | Raw-body HMAC verification, body-size ceiling, signed-payload digest replay key scoped by server tenant/provider, durable `runOnce` contract, explicit HTTPS provider host allowlists and bounded provider responses | Resolve tenant/provider from endpoint configuration, not webhook body. Run business effects and replay marker in one durable transaction. Verify capture state/amount/order server-side. |
| Audit and errors | Expanded recursive redaction for credentials, tokens, payment and personal data; server-generated correlation IDs; safe external errors; query strings removed from request telemetry | Persist append-only audit events. Never log raw request bodies, OTPs, auth headers, secrets, presigned URLs or document contents. |
| Authorization edge cases | Geography containment callback must return literal `true`; async/promise truthiness cannot grant scoped access | Recheck resource ownership and geography in service/repository queries, not just menus. |

## Secret and password policy

- Generate independent random secrets of at least 32 bytes for each JWT key, rate-limit HMAC key, OTP HMAC key and (if used) configuration-encryption key. `assertProductionSecurityConfig` rejects weak/reused keys.
- Rotate JWT keys by `kid`: deploy the new verification key to all instances, switch the active signing key, wait out the maximum access-token lifetime, then retire the old key.
- Password hashing is intentionally injected, not implemented here. Use Argon2id with reviewed parameters or bcrypt cost 12 or higher. `assertPasswordPolicy` provides a 12–128 UTF-8 byte floor/ceiling and common-password guard; add breached-password screening in the consuming identity service.
- Do not reuse JWT signing material for config encryption. Keep all credentials in managed secrets, never `.env` committed to Git, mobile bundles, logs or client JavaScript.
- Store browser refresh/access tokens in Secure/HttpOnly/SameSite cookies plus CSRF, or use a BFF. Native apps should use platform secure storage, not AsyncStorage/plain preferences.

## Database deployment rules

1. For a new PostgreSQL app, apply `0001_core.sql` through `0005_security_sessions.sql` in order. Existing production databases require a reviewed forward-only migration; do not replay the baseline.
2. For D1, apply `0001_core.sql`, `0002_payments.sql`, then `0003_security.sql`. D1 does not provide PostgreSQL RLS: every tenant query must bind tenant ID from a verified server-side principal.
3. Use a dedicated runtime DB role with only required SELECT/INSERT/UPDATE/DELETE grants. It must not own tenant tables and must not have `BYPASSRLS`. Keep migration credentials separate.
4. Set tenant context inside the same transaction/connection as protected SQL. Do not set session-level tenant state on pooled connections.
5. The digest-only `skeleton_refresh_lookup` is a global routing index required to find a tenant from an opaque refresh token. It stores only token hash, session/family IDs and tenant ID. Restrict its access to the server security-store adapter; do not expose it to customer queries.

## Deployment checklist

- [ ] Use `assertProductionSecurityConfig` at startup with distinct JWT, rate-limit, OTP and optional config-encryption secrets.
- [ ] Configure exact HTTPS origins, trusted ingress IPs and edge rate limits.
- [ ] Wire verified principal resolution and explicit permission checks to every API, background worker, export, upload, download and admin operation.
- [ ] Use PostgreSQL/D1 durable stores; never replace shared throttling/session persistence with a process-local Map.
- [ ] Configure ClamAV in production and prove scanner-down and infected-file fail-closed behavior.
- [ ] Confirm object buckets are private, encrypted, tenant-isolated and signed URLs are short-lived.
- [ ] Enable append-only audit persistence and redacted structured logs; alert on auth failures, replay, rate-limit store outage, malware and dead-letter queues.
- [ ] Run migration, RLS, concurrency, restore, penetration and external provider sandbox tests.
- [ ] Enable GitHub secret scanning/dependency alerts where available; run SCA/SAST/DAST and independent penetration testing for the deployed app.

## Explicit limitations / not claimed complete

- No password hasher, account recovery UI, identity provider, WebAuthn/TOTP authenticator or provider-specific MFA delivery is shipped. OTP lifecycle and password policy are reusable controls only.
- Secure fetch middleware is provided for Node/Next-compatible handlers. NestJS, Spring Boot and other frameworks must implement equivalent filters/guards; do not assume the UI adapter secures routes.
- The D1 security store is covered by adapter tests and migration validation, but real Cloudflare D1 concurrency/edge deployment tests are still required.
- No bucket, ClamAV service, WAF, secret manager, TLS termination, backups, alerting or production deployment is provisioned by this repository.
- No penetration test, DAST, independent audit or customer production UAT has been performed. Passing library tests is not a security certification.
