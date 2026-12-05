# BuildPro security alignment

This crosswalk uses the source in `bv-prasanna/build-pro` branch `feat/buildpro-security-hardening` (based on `feat/buildpro-brand-ux-refresh`) and its security review register. That BuildPro branch explicitly says it is **not security-certified**; its SEC-01 (web `localStorage` tokens) and SEC-07 (configuration-encryption key reuse) remain open. This skeleton borrows the useful controls, not those open patterns.

| BuildPro hardening pattern | App Skeleton equivalent | Reuse notes / difference |
|---|---|---|
| `JwtService`: 32-byte signing key, issuer/audience, 10-minute access token, key version | `modules/security/index.mjs` `createJwtService` | HS256 with `kid` rotation, strict issuer/audience/iat/nbf/exp, tenant and token version. Roles deliberately are not trusted from token claims. |
| `JwtAuthenticationFilter`: active account/current role validation | `createPrincipalResolver` | Reloads account status, tenant membership, token version and current roles on every request. |
| `RefreshToken`: 48 random bytes, SHA-256 hash, rotation and reset revocation | `modules/security/sessions.mjs`; `adapters/postgres/security-store.mjs`; `adapters/d1/security-store.mjs` | Rotation is atomic; replay revokes the family and increments user token version. |
| `AuthRateLimitFilter`: atomic PostgreSQL minute buckets, fail closed | `createAuthRateLimiter` and Postgres/D1 stores | HMACs client key before persistence; no process-local map; 503 on store outage. Add WAF/edge rate limits in production. |
| `ClamAvDocumentScanner`: INSTREAM scanning, production fail closed | `adapters/storage/clamav.mjs` | Explicit clean result required; disabled/skipped or scanner outage never permits upload. |
| `DocumentEntityAuthorizer`: ownership for quote/order/shipment/supplier | `createSecureUploadService` and `authorizeDocumentAccess` | Generic tenant/entity authorization callback; app must implement its entity-to-owner lookup and apply it to every download and mutation. |
| Signature and size validation before document READY | `modules/storage/secure-upload.mjs` | Checks file magic bytes, MIME, size, unique object key, private storage and scan before metadata commit. |
| Exact HTTPS CORS, trusted proxies, HSTS, CSP report-only | `corsDecision`, `resolveClientAddress`, `securityHeaders`, secure fetch handler | CSP stays report-only/opt-in; HSTS `includeSubDomains` is opt-in. Configure ingress peers explicitly. |
| BCrypt cost 12 | `assertPasswordPolicy` plus injected hasher contract | Hashing is not implemented in this library; use Argon2id or bcrypt cost >=12. |
| Actuator protection and bootstrap controls | Deployment checklist and framework wiring requirements | No Spring actuator or super-admin bootstrap is shipped; protect management endpoints in each app and avoid permanent bootstrap routes. |
| S3 workload identity, private bucket, signed upload expiry | Private-storage contract and upload pipeline | Cloud identity, bucket encryption, ACL, lifecycle and signed URL expiry remain provider/deployment configuration. |
| Browser `localStorage` and config-key reuse findings in BuildPro review | Explicitly prohibited integration patterns | Use HttpOnly/Secure/SameSite cookies + CSRF or native secure storage; use a distinct config-encryption key. `assertProductionSecurityConfig` rejects key reuse when configured. |

## Source references

- BuildPro: `apps/backend/src/main/java/com/corebuild/buildpro/security/JwtService.java`, `JwtAuthenticationFilter.java`, `AuthRateLimitFilter.java`.
- BuildPro documents: `apps/backend/src/main/java/com/corebuild/buildpro/document/ClamAvDocumentScanner.java`, `DocumentEntityAuthorizer.java`, `apps/backend/src/main/resources/db/migration/V41__security_hardening.sql`, `docs/security/SECURITY_REVIEW_AND_REMEDIATION.md`.
- Skeleton: `modules/security/`, `modules/storage/secure-upload.mjs`, `adapters/postgres/security-store.mjs`, `adapters/d1/security-store.mjs`, `adapters/storage/clamav.mjs`, `adapters/node-http/secure-handler.mjs`.
