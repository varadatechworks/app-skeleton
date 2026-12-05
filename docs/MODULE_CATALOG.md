# Reusable module catalog

All modules contain runnable JavaScript references under `modules/<id>/`; adapters and migrations are selected separately. These are integration references, not independently deployed services.

| Module | Variants / responsibilities | Level |
|---|---|---|
| `identity` | Profile validation, lifecycle and normalized identifiers; pluggable authenticated principal | Core reference |
| `authorization` | Simple RBAC; multi-role functional + geography-scoped RBAC | Core reference |
| `tenant` | Single tenant, dedicated managed or shared tenant context; deny cross-tenant | Core reference |
| `security` | JWT/DB-backed principal, refresh rotation, OTP, shared auth throttle, CSRF/CORS, headers, body limits and production secret checks | Core reference; consuming app must wire it |
| `database` | Parameterized SQL contracts, identifier validation; PostgreSQL and D1 starter schemas | Core reference |
| `geo` | GPS coordinates/evidence, geographic hierarchy, serviceability rules | Core reference |
| `survey` | Versioned forms, dynamic question validation, targeted submission windows | Core reference |
| `notifications` | Provider registry, email, SMS, WhatsApp, push, in-app, consent and dry-run | Core reference; live delivery requires provider |
| `approvals` | Maker-checker, reviewer separation and state validation | Core reference |
| `cms` | Localized content, draft/review/published lifecycle, versions | Core reference |
| `reporting` | Allowlisted group/metric aggregations, operational metrics, CSV | Core reference |
| `admin` | Operational and governance navigation presets; permission-driven visibility | Core reference; UI reference separate |
| `audit` | Append-only audit event shape, expanded sensitive-data redaction | Core reference; persistence injected |
| `billing` | Dynamic rule precedence, discount, taxes, integer-minor-unit quotes | Core reference; regulatory review required |
| `workflow` | Named states, allowed transitions and guard policy | Core reference |
| `feature-flags` | Module visibility per tenant and role, fail-closed | Core reference |
| `storage` | Object key validation, secure byte/MIME validation, private upload and document authorization | Core reference; object storage/scan adapter required |
| `i18n` | Translation dictionary and fallback | Core reference |
| `import-export` | Bulk validation, duplicate detection and safe CSV export | Core reference |
| `observability` | Server-generated correlation IDs, safe external messages and redacted request telemetry | Core reference |
| `app-management` | APK version/release mandatory and optional policies | Core reference |
| `payments` | Checkout signatures, webhook HMAC/replay protection, refunds, reconciliation and settlement helpers | Core reference; live gateway integration required |

## Optional adapters

- `postgres`: tenant-scoped repository, RLS transaction wrapper and durable security/session/OTP/rate-limit store.
- `d1`: Cloudflare D1 query adapter plus atomic auth/session/OTP/rate-limit store; tenant predicates required because D1 has no RLS.
- `node-http`: secure Fetch API handler with auth, permission, CORS/CSRF, headers, rate limits and request-body caps.
- `nextjs`: Next.js App Router wrapper over the secure Fetch API handler.
- `storage`: ClamAV INSTREAM scanner; upload service requires private storage and owner checks.
- `providers`: server-only Resend/Twilio/Razorpay adapters using exact HTTPS host allowlists and response limits.
- `java`: dependency-free JDK policy reference.

`--ui next-admin` includes React/Next reference screens. `--db postgres|d1` includes new-app migrations. Adapters must be wired into the consuming framework and pass integration/UAT tests.
