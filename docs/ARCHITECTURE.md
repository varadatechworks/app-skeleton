# Architecture and security composition model

```mermaid
flowchart TD
  A[Client / mobile / partner] --> B[HTTPS ingress / WAF]
  B --> C[Secure route boundary]
  C --> D[JWT validation / OTP / rate limit / CSRF]
  D --> E[Database-backed principal + current roles]
  E --> F[Feature + action + tenant + geography authorization]
  F --> G[Domain service / transaction]
  G --> H[Postgres RLS or D1 tenant predicates]
  G --> I[Append-only audit + outbox]
  G --> J[Payment / messaging / private storage adapters]
  J --> K[ClamAV / provider host allowlist / idempotency]
```

## Trust boundaries

- The client never supplies trusted `userId`, `tenantId`, roles, geography assignments, price or payment status. A server-verified principal and database lookup supply these values.
- JWTs carry identity/tenant/token-version claims, not role grants. `createPrincipalResolver` reloads account status and current roles per request; a role change, account disable or token-version bump invalidates stale access.
- Refresh/OTP persistence and shared rate limits are durable. No process-local map is acceptable for multi-replica auth state.
- Tenant authorization is checked at service and repository boundaries. PostgreSQL RLS is forced on tenant tables; D1 has no RLS, so every tenant-owned query must carry a verified tenant predicate.
- The only intentionally global auth tables are the digest-only refresh lookup (to find tenant before refresh validation) and HMAC rate-limit buckets. Neither stores plaintext credentials or user IDs.
- Uploads are private by default: verify owner/tenant, inspect bytes, malware-scan, write private object, then commit metadata. A `skipped` scanner result is not clean.
- Payment and provider adapters run server-side, use explicit host allowlists, raw-body HMAC verification and durable idempotency. Browser redirects are never payment evidence.

## Composition choices

`authorization/simple` suits small admin/customer/operator portals; `authorization/scoped` adds multiple functional roles plus geography ownership. Geography and functional responsibility remain independent. A field-report permission does not grant access to another district.

`admin` offers operations (Jnapanam-like) and governance (SST-like) navigation presets. `notifications` supports email, SMS, WhatsApp, push and in-app, with consent and dry-run. `reporting` uses allowlisted aggregates; never execute user SQL.

The secure fetch handler can be used by Node/Next-compatible handlers. NestJS, Spring Boot and background jobs must install equivalent authentication, authorization, rate-limit and audit filters. The library does not automatically secure every framework endpoint.

**Avoid genericizing everything:** booking capacity, product inventory, community donations, wedding vendors, cut sizes and print-production routing belong to domain modules. Promote a feature only after multiple consumers demonstrate a stable contract.
