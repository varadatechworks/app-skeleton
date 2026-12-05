# Release acceptance and UAT checklist — app-skeleton

This repository is an integration library and UI reference, **not a deployed application**. No real payment, message delivery, security certification, production hosting or customer UAT is asserted by source-only validation.

## Reproducible release gates

1. PR: Foundation CI must pass unit/negative tests, coverage, TypeScript, real PostgreSQL migrations/RLS/auth/idempotency and D1 migration validation. Protect `main` with required checks.
2. PostgreSQL: apply 0001–0005 in an isolated database. Verify tenant RLS under a non-owner, non-superuser, non-BYPASSRLS role; test concurrent refresh rotation/replay, OTP consume, idempotency and rollback.
3. D1: apply 0001–0003; test concurrent refresh rotation and OTP attempts on real Cloudflare D1. Confirm every tenant-owned query includes a server-verified tenant predicate.
4. Identity: test wrong issuer/audience, expired/tampered token, inactive user, stale role, token-version change, refresh replay, password reset, OTP brute-force/cooldown and rate-limit-store outage.
5. HTTP: test 401/403/413/429/503, exact CORS, cookie CSRF, trusted proxy spoofing, body-stream limits, headers, no-store and generic errors on every route.
6. Upload: test cross-tenant owner checks, MIME/extension spoofing, malformed/oversized files, scanner infection, ClamAV outage, private bucket policy, signed length, signed URL expiry and cleanup.
7. Providers: configure sandbox credentials in secret storage. Test consented email/SMS, timeout, 429, invalid template, opt-out and retries. Confirm provider host allowlist and bounded responses.
8. Razorpay: test checkout signature, raw-body webhook, duplicate/out-of-order event, captured amount/order match, partial refunds, fee deductions, reconciliation and settlement. Never infer success from redirect.
9. Browser/mobile: browser session cookies must be Secure/HttpOnly/SameSite with CSRF or use BFF; never localStorage bearer tokens. Expo must use secure storage and prove token rotation/background resume.
10. Operations: secret rotation, WAF limits, TLS/HSTS/CSP, DB least privilege, private/encrypted storage, backups/restore, audit retention, alerts, incident playbook and rollback.
11. Customer UAT signoff requires named tenant, environment, build SHA, evidence, known defects, responsible approver and timestamp.

## Result matrix

| Area | Repository status | Customer production/UAT status |
|---|---|---|
| Security | JWT/session/OTP/rate-limit/HTTP/upload primitives and tests | App wiring, secrets, WAF, live D1/ClamAV and independent retest required |
| PostgreSQL | RLS, session/OTP/rate-limit schema and live CI test | Real deployment role/grants/backup/restore verification required |
| D1 | Tenant-scoped security store and migrations | Cloudflare concurrency and edge tests required |
| Providers | HTTPS allowlist, timeout and response caps | Live credentials, consent and delivery tests required |
| Payments | Signature, webhook replay, refunds/reconciliation helpers | Sandbox reconciliation/refunds/settlements and business approval required |
| Admin | Responsive operations/governance templates | End-to-end accessibility and tenant data tests required |
| Deploy | CI and release checklist | No production deployment or customer signoff |

Do not label the platform or a consuming app production-ready until every applicable gate has passed and evidence is recorded.
