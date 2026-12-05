# Foundation quality and security gates

## CI

`.github/workflows/ci.yml` runs on pull requests, pushes to `main` and manual dispatch. It runs Node unit/negative-path tests, coverage, real PostgreSQL migrations/RLS/idempotency/session/OTP/rate-limit tests, TypeScript contract checks, dependency advisory audit and D1 migration/integrity validation. Require the Foundation CI status check on protected branches. CI secrets and database credentials are local ephemeral test values only.

## Security gates before merging

1. New authentication, authorization, tenant, upload, payment or provider code must include negative tests (invalid/expired/tampered token, wrong tenant, missing permission, replay, rate-limit outage, malformed/oversized body, scanner unavailable, and provider failure).
2. All dynamic SQL values are parameterized; identifiers are allowlisted. Every shared-tenant query and job is tenant-scoped. PostgreSQL runtime role must not own tables or have `BYPASSRLS`.
3. No secrets, tokens, OTPs, PII, presigned URLs or raw provider errors in logs. Use server-generated correlation IDs and redacted audit metadata.
4. External HTTP calls use HTTPS exact host allowlists, redirect rejection, timeout and bounded responses. Never let request data choose an arbitrary server-side URL.
5. Uploaded content is size-limited, signature-checked, owner/tenant-authorized and malware-scanned before it becomes downloadable.
6. Payment webhooks verify raw bytes and use a durable atomic replay marker with the business write. Checkout redirect is not evidence of capture.
7. Review migration rollback/forward compatibility and run concurrency tests for refresh rotation, approvals, webhook idempotency and refunds.

## Webhook replay invariant

`modules/payments/index.mjs` verifies HMAC against unaltered raw body bytes before JSON parsing. A durable idempotency key uses the signed raw-body SHA-256 digest scoped to the server-resolved tenant and provider. The injected `runOnce` must use a persistent unique constraint and a transaction that includes the business operation. Confirm provider event semantics and correlate provider IDs against server-owned payment intents; never trust tenant/provider selection from request JSON.

## External production evidence still required

- Secret scanning/dependency alerts enabled in repository settings; app-specific SCA/SAST/DAST and independent penetration test.
- Actual Cloudflare D1 concurrency test and deployed Postgres RLS verification under a non-owner runtime role.
- Real ClamAV, private object bucket, signed URL, encryption and lifecycle verification.
- Provider sandbox/live reconciliation, email/SMS consent, WAF limits, backup/restore and incident drills.
- Named customer UAT signoff with environment, build SHA, evidence and known defects.

This repository is a reference foundation, not a deployed or security-certified product.
