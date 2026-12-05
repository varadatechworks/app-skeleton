# Verification record — 2026-12-05

| Check | Result |
|---|---|
| Local Node.js `npm test` | **83 passed, 0 failed, 1 skipped**. The skipped test is the real PostgreSQL integration test, which runs in CI with its database service. |
| Security-focused test suite | **30 passed, 0 failed** covering JWT, DB-backed principal checks, token rotation/replay, OTP, distributed throttling, CORS/CSRF, request caps, secure fetch handler, file signatures, ClamAV protocol and provider host/response limits. |
| Generator dependency closure | Passed: security module, Postgres/D1 stores, ClamAV, Next/Node adapters and matching tests copied into isolated generated apps; generated tests passed. |
| Coverage | **93.99% statements, 78.91% branches, 90.92% functions** across all instrumented files. This includes test code and the skipped live-Postgres test file; it is not production application coverage. |
| Cloudflare D1 / SQLite migrations | **31 tables** after migrations 0001–0003; integrity and foreign-key checks passed. `app_users.token_version` added successfully. |
| TypeScript contracts | `tsc -p tsconfig.types.json` passed, including new security declarations. |
| Java reference | `javac -d /tmp/varada-java adapters/java/VaradaPolicies.java` passed. |
| JavaScript syntax | `node --check` passed for modules, adapters, tools and examples. |
| Real PostgreSQL migrations/RLS/security store | Integration test added to CI; **not run in this local environment**. CI applies 0001–0005 and exercises RLS, idempotency, refresh replay/token-version invalidation, OTP and shared rate limits with a non-owner `NOBYPASSRLS` role. |
| Real Cloudflare D1 concurrency | Not run; local D1 adapter tests use a controlled fake and SQLite validates migrations. |
| Live ClamAV/object storage/email/SMS/payment providers | Not run; ClamAV INSTREAM protocol was tested against local mock TCP scanners. Real service credentials and UAT are required. |
| SAST/DAST/penetration test and production deployment | Not run. |

## Security implementation summary

Added `modules/security` (JWT, current-role principal resolution, rate limiting, CORS/CSRF, headers, body caps, password policy and startup secret checks), refresh-session and OTP lifecycle, PostgreSQL/D1 persistence, secure Node/Next fetch boundary, ClamAV INSTREAM scanner, byte-signature and entity-owner upload pipeline, provider HTTPS host allowlists and bounded responses. Updated audit redaction, correlation IDs, webhook body caps, scoped-geography fail-closed behavior, migrations, generator, CI and security documentation.

**Release status:** source-level foundation hardening completed and locally verified. Do not call any consuming application production-ready until its routes, secret store, WAF, database role, object bucket, scanner, providers, monitoring and UAT are verified.
