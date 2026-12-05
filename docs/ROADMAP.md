# Work remaining before declaring the foundation production ready

## Implemented in this security release

- JWT issuer/audience/time/tenant/token-version verification and DB-backed active-user/current-role resolution.
- Refresh-token rotation, digest-only storage, replay-family revocation, account-wide token-version invalidation.
- OTP lifecycle, PostgreSQL/D1 atomic session/OTP stores and shared HMAC-keyed auth rate limits.
- Secure fetch boundary for Node/Next, CORS/CSRF/header/body-size controls, trusted-proxy resolver and safe correlation/error handling.
- File-signature checks, entity ownership gate, private unique object keys, ClamAV INSTREAM and fail-closed upload path.
- Provider host allowlisting/response limits, payment webhook body ceiling, expanded audit redaction and security migrations.

## Remaining before production use

1. Integrate the security boundary into every consuming app API, NestJS/Spring filter, GraphQL resolver, background worker, webhook, export, scheduled job and mobile session lifecycle.
2. Implement and review the consuming app's password hasher (Argon2id or bcrypt cost >=12), recovery, MFA policy and secure browser cookie/BFF flow.
3. Configure managed secrets, JWT key rotation, configuration-encryption key separation, WAF/edge throttles, TLS/HSTS/CSP and trusted ingress IPs.
4. Deploy ClamAV and private encrypted object storage; validate real provider signed length, malware, tenant prefix and signed URL expiry behavior.
5. Run real D1 concurrency and production-like Postgres RLS/transaction tests; verify restore, audit retention and least-privilege DB roles.
6. Add app-specific SAST/DAST, secret scanning, dependency review, independent penetration testing and incident response drills.
7. Complete actual payment provider sandbox reconciliation/refund/settlement, consented notification delivery and customer UAT.

**Promotion rule:** do not copy project-specific code verbatim. Extract stable interfaces, migrations, threat model, negative tests and a working consumer example. Do not mark a control complete until integration and independent retest evidence exists.
