# App Skeleton security review and remediation register

**Review date:** 2026-12-05  
**Scope:** `varadatechworks/app-skeleton` source on `main` as reviewed before this remediation; reusable modules, database adapters, provider adapters, tests and deployment documentation.  
**Benchmark:** BuildPro source branch `feat/buildpro-security-hardening` and its `docs/security/SECURITY_REVIEW_AND_REMEDIATION.md`.  
**Method:** Source-level review and local automated tests. This is not a penetration test, cloud configuration audit, DAST/SAST report or security certification.

## Executive assessment

The original skeleton already had tenant/RLS examples, scoped RBAC, webhook HMAC/idempotency, audit events, object-key validation and secure adapter contracts. It did not provide a complete authentication/session security boundary, durable shared auth throttling, OTP lifecycle, end-to-end secure fetch middleware, byte-level upload validation or malware scanning. Some framework/provider examples also needed stronger host allowlisting and response limits.

This remediation adds a reusable server-side security module, PostgreSQL and D1 persistence adapters, ClamAV and secure-upload pipeline, Node/Next fetch middleware, provider host allowlisting, stricter audit/error handling, security migrations and security-specific documentation/tests.

**Status: materially hardened foundation; not production-certified.** Several controls require app-level integration and deployment evidence. Password hashing, secret-manager wiring, real D1 concurrency, SAST/DAST and external penetration testing remain outside the current source implementation.

## Findings and remediation

| ID | Severity | Finding before remediation | Change in this release | Remaining condition |
|---|---|---|---|---|
| SK-SEC-01 | High | No first-party JWT verifier/current account-role resolver or token-version check | Strict HS256 verifier, `kid`, issuer/audience/time/tenant checks; reload active user, current roles and token version from DB on each request | Consuming app must issue tokens and wire resolver to every protected endpoint |
| SK-SEC-02 | High | No durable refresh-token rotation/replay-family revocation contract | Random refresh tokens, SHA-256 digest storage, atomic rotation, replay revocation, token-version bump and Postgres/D1 stores | Run live Postgres CI and real D1 concurrency/worker tests; use revoke-all on password reset/compromise |
| SK-SEC-03 | High | No reusable OTP lifecycle or distributed auth throttle | HMAC-only one-time OTP, expiry/attempt/cooldown; atomic Postgres/D1 shared rate limits with fail-closed outage behavior | Connect approved email/SMS provider, add WAF limits and account-specific abuse monitoring |
| SK-SEC-04 | High | HTTP examples did not consistently apply headers, CORS, CSRF, request caps or rate limits | Secure fetch handler used by Next.js, exact CORS, cookie CSRF, browser headers, body limits, safe errors and server-generated correlation IDs | Wire equivalent guards into NestJS/Spring/other runtimes; review CSP and cookie settings per application |
| SK-SEC-05 | High | Upload checks relied primarily on declared MIME/key metadata; no common malware gate | File signature/MIME checks, size caps, entity/tenant ownership, unique private object keys, ClamAV INSTREAM, fail-closed scanner and rollback on metadata failure | Deploy ClamAV; verify actual object-store private ACL, encryption, signed length and signed URL policy |
| SK-SEC-06 | High | Tenant guarantees could be weakened by application wiring or permissive role/scope callbacks | Postgres RLS-protected refresh/OTP tables, token-version invalidation, D1 tenant predicates; async geography predicate now fails closed | Validate non-owner/no-BYPASSRLS behavior against real PostgreSQL; real D1 multi-tenant tests |
| SK-SEC-07 | Medium | Audit redaction missed several PII/credential classes and correlation IDs could be caller-controlled | Expanded recursive redaction, sensitive value patterns, server-generated correlation IDs, path/query sanitization and safe error codes | App-specific fields and log sinks must be reviewed; never log payloads or signed URLs |
| SK-SEC-08 | High | Webhook body size and provider transport host/response constraints were incomplete | Webhook byte ceiling, raw-body HMAC before parse, digest replay key, exact HTTPS provider host allowlists, bounded response reads and redirect rejection | Provider event semantics, timestamp windows, payment-intent binding and live sandbox reconciliation remain app-specific |
| SK-SEC-09 | Medium | Secret separation/production startup assumptions were not explicit | Startup validator checks >=32-byte independent JWT/session/OTP keys, optional distinct config-encryption key, HTTPS origins and malware scanning when uploads enabled | Integrate with managed secret store, rotate keys and verify all runtime instances use the same key ring |
| SK-SEC-10 | Medium | Password hashing and account recovery were outside the skeleton but not explicit enough | Explicit password policy helper and documented Argon2id or bcrypt cost >=12 requirement | Actual hasher, breached-password checks, recovery and MFA UX remain consuming-app responsibilities |
| SK-SEC-11 | Medium | Framework adapters could be mistaken for complete security | Secure Next/Node handler, framework wiring examples and explicit limitations | NestJS/Spring jobs, GraphQL, exports, webhooks and scheduled workers need their own authn/authz filters |
| SK-SEC-12 | Medium | Supply-chain/secret scanning and deployment security evidence were not fully represented | CI dependency audit step and expanded release/security checklists | Enable repository secret scanning/dependency alerts; add app-specific SAST/DAST, penetration test and incident drills |

## BuildPro alignment

The reference was BuildPro's `feat/buildpro-security-hardening` branch, not a claim that BuildPro itself is production-approved. That branch's own review marks SEC-01 (browser localStorage tokens) and SEC-07 (configuration-encryption key reuse) open. The skeleton deliberately avoids both patterns: browser token storage is not prescribed, and its production validator rejects reuse of JWT/session/OTP/config-encryption secrets.

See [BUILDPRO_SECURITY_ALIGNMENT.md](BUILDPRO_SECURITY_ALIGNMENT.md) for a control-by-control mapping.

## Verification performed

- Node unit, negative-path and generator tests: see `docs/VERIFICATION.md` for the latest result.
- PostgreSQL store SQL and D1 store behavior tested with adapter fakes; real PostgreSQL CI test expanded to apply migrations 0001–0005 and exercise RLS, refresh replay, OTP and shared rate limits.
- D1 migrations validated against SQLite; real Cloudflare D1 is still required for concurrency semantics.
- TypeScript declarations, Java reference compilation and JavaScript syntax checked.
- No live ClamAV, object storage, email/SMS, payment provider, WAF, production secret manager or penetration test was run in this review.

## Release decision

**Do not label a consuming application production-ready based only on this foundation.** Require successful CI (including real PostgreSQL), app-level security tests, live ClamAV/object-store validation, provider sandbox reconciliation, SAST/DAST, independent penetration testing, backup/restore and customer UAT. Track unresolved items with owner, due date, fix commit and independent retest evidence.
