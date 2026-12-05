# Varada Techworks — App Skeleton

**An opt-in module library, not a monolith or a deployed application.** It lets you bootstrap a new Next.js / NestJS / Node.js / Expo / Spring Boot project by selecting common concepts and incorporating only the modules needed. Reference design was compared against publicly readable and connected GitHub repositories under `bv-prasanna`, `varadatechworks` and `SS-trust` (snapshot 2026-11-09).

## Fast start

Requires **Node.js 20+**; pure domain modules have no runtime dependencies.

```bash
npm test
node tools/create-app.mjs --list
node tools/create-app.mjs --project secure-marketplace --modules identity,authorization,geo,notifications,reporting,admin,security,storage,payments --adapters postgres,node-http,storage,providers --db postgres --ui next-admin --out /tmp
node tools/create-app.mjs --project secure-edge-app --modules identity,authorization,security,storage --adapters d1,node-http,storage --db d1 --out /tmp
node tools/create-app.mjs --project sample-platform --all --out /tmp
```

The generated project contains selected modules and transitive dependencies, chosen adapters/database/UI templates, local tests, manifest and integration notes. No live database, cloud account, payments, vendor keys or demo superadmin is provisioned. **Installing/selecting modules does not enforce backend security on its own**: see [integration contract](docs/INTEGRATION.md).

## Selectable modules

| Area | Main choices / submodules |
|---|---|
| Identity & authorization | User profiles, account lifecycle, **simple RBAC** or **multi-role functional + geography-scoped RBAC**, organizational/tenant isolation |
| Security | JWT issuer/audience/time/token-version checks, database-backed current roles, refresh rotation/replay revocation, OTP, shared rate limits, CORS/CSRF, security headers and request limits |
| Field data & location | Hierarchy trees, GPS/accuracy/mock-location evidence, serviceability, versioned form builder / Varadi-style surveys, geographic assignment |
| Communication | Email, SMS, WhatsApp, push, in-app; templates, consent/preferences, adapters and delivery policy |
| Administration | Jnapanam-style operational console, SST-style governance console, feature-driven menu, approval inbox |
| Reporting & CMS | Predefined KPIs, safe ad hoc aggregate reports, CSV, localized/versioned content and publishing approvals |
| Commerce | Tax, discount, dynamic pricing, quote snapshots, payment checkout signatures, webhook idempotency, refunds and reconciliation/settlement helpers |
| Cross-cutting | Audit trails, workflow, feature flags, private uploads and malware scanning, database contracts/migrations, localization, imports, observability and app-release metadata |

See [`catalog/modules.json`](catalog/modules.json) and [`docs/MODULE_CATALOG.md`](docs/MODULE_CATALOG.md) for the complete **22-module** list, support status and examples.

## Conventions

- Domain modules use pure functions or injected adapters. Domain apps supply repositories, identity/session authentication, providers and persistence.
- **Deny by default** for permission, tenant and geography checks. Current roles are reloaded from trusted persistence; no privileged role is implicitly trusted across tenant or location scope.
- Secrets are never committed; notification and payment adapters do not send real messages without explicit transports/credentials.
- Money is represented in integer minor units; coordinates are validated and stored with source, accuracy and capture time.
- PostgreSQL uses tenant RLS; D1 has no RLS, so every tenant-owned query must bind a server-verified tenant ID.
- Uploads remain private until entity ownership, byte-signature and malware-scan checks pass.
- Database integrations for PostgreSQL and Cloudflare D1 are **new-app schema starting points**, not drop-in migrations for existing applications.
- `examples/demo.mjs` exercises modules without network services. `templates/next-admin/` contains optional React/Next.js UI references, not a packaged app.

## Review and attribution

The code in this repository is a **clean reusable implementation based on observed patterns**, not a bulk copy from source products or an assertion that extracted project code can run alone. Existing project repositories remain unchanged. See also [new-project recipes](docs/NEW_PROJECT_RECIPES.md). The detailed [source audit](docs/SOURCE_AUDIT.md) distinguishes inspected branches and unverified functionality. Since this library is intended as an internal Varada reusable asset, confirm ownership and licensing before making production or third-party distributions.

## Security and readiness

This is a hardened **starter reference**, not a security-certified or production-complete backend. The reusable security module and PostgreSQL/D1 stores provide JWT/current-principal checks, refresh rotation, OTP, shared throttling, secure fetch boundaries, upload validation and malware scanning. Each consuming app must wire every API/job, use an approved password hasher, configure secrets/WAF/private storage/ClamAV, and pass app-level integration and security tests. Browser bearer tokens must not be stored in `localStorage`; use Secure/HttpOnly/SameSite cookies with CSRF or a BFF, and platform secure storage for native apps. See [security architecture](docs/SECURITY.md), [BuildPro security alignment](docs/BUILDPRO_SECURITY_ALIGNMENT.md) and [security review/remediation register](docs/SECURITY_REVIEW_2026-12-05.md).

## Build verification and publishing

See [verification results](docs/VERIFICATION.md), [quality gates](docs/QUALITY_GATES.md), and [GitHub publishing instructions](docs/PUBLISHING.md). CI runs Node tests/coverage, dependency advisory audit, real PostgreSQL RLS/session/OTP/rate-limit/idempotency checks, TypeScript contracts and D1 migration validation. Real Cloudflare D1 concurrency, live ClamAV/object storage/providers, SAST/DAST, penetration testing and consuming-app UAT remain external gates. Coverage includes instrumented tests; it is not production application coverage.

**Windows PowerShell wrapper:** `./scripts/new-app.ps1 -Project sample-app -Modules 'identity,authorization,security,notifications' -Adapters 'postgres,node-http' -Db postgres -AdminUi`.
