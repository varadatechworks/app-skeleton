# Integrating skeleton modules securely

## Generate a project

```bash
node tools/create-app.mjs --list
node tools/create-app.mjs --project secure-marketplace --modules identity,authorization,geo,notifications,reporting,admin,security,storage,payments --adapters postgres,node-http,storage,providers --db postgres --ui next-admin --out /tmp
node tools/create-app.mjs --project secure-edge-app --modules identity,authorization,security,storage --adapters d1,node-http,storage --db d1 --out /tmp
```

The generator resolves transitive module dependencies and copies selected adapters, migrations, templates and matching tests. `--db postgres|d1` includes the security dependencies and migrations. Generated projects still need application-specific routes, UI, DB/provider configuration and UAT.

## Secure HTTP boundary (Node / Next.js)

```js
import { createJwtService, createPrincipalResolver, createAuthRateLimiter, resolveClientAddress } from './modules/security/index.mjs';
import { createPgSecurityStore } from './adapters/postgres/security-store.mjs';
import { createSecureFetchHandler } from './adapters/node-http/secure-handler.mjs';

const securityStore = createPgSecurityStore(pgPool);
const jwt = createJwtService({ keys: jwtKeyRing, activeKid, issuer, audience });
const verifyPrincipal = createPrincipalResolver({ jwt, loadPrincipal: ({userId, tenantId}) => userRepository.loadActiveMembership({userId, tenantId}) });
const rateLimiter = createAuthRateLimiter({ store: securityStore, keySecret: rateLimitSecret, limit: 10, windowSeconds: 60 });

export const POST = createSecureFetchHandler({
  verifyPrincipal, authorize: accessPolicy.authorize, feature: 'orders', action: 'create', allowedMethods: ['POST'],
  handler: async (request, actor) => Response.json(await orderService.create(actor, await request.json())),
  allowedOrigins: ['https://app.example.com'], production: true,
  rateLimiter, resolveClientKey: (request, context) => resolveClientAddress({remoteAddress: context.socketRemoteAddress, forwardedFor: request.headers.get('x-forwarded-for'), trustedProxyAddresses}),
  maxBodyBytes: 1_000_000, permissionsPolicy: 'camera=(self), microphone=(), geolocation=(self)'
});
```

`context.socketRemoteAddress` must come from the actual server socket or trusted ingress integration. Do not derive it from a client-supplied forwarded header. The handler requires a verified principal and a boolean authorization result; it adds security headers and no-store responses, enforces body limits, and returns generic errors. Cookie auth additionally requires `expectedOrigin` in the allowlist and a CSRF cookie/header pair.

`adapters/nextjs/index.mjs` exports `createNextRoute` as a wrapper over the same secure boundary. If a Next deployment cannot supply a trusted socket client key, place rate limiting at the ingress or provide a trusted adapter; do not guess the IP from headers.

## Refresh sessions and OTP

```js
import { createRefreshSessionManager } from './modules/security/sessions.mjs';
import { createOtpManager } from './modules/security/otp.mjs';
const sessions = createRefreshSessionManager({ store: securityStore, issueAccessToken: claims => jwt.issueAccessToken(claims) });
const otp = createOtpManager({ store: securityStore, rateLimiter, secret: otpSecret, send: consentedOtpDelivery });
```

Call `sessions.revokeAll({userId,tenantId})` after password reset, credential compromise or account-wide security changes. It increments the DB token version and revokes refresh sessions. The consuming app supplies the password hasher (Argon2id or bcrypt cost >=12), password reset workflow, OTP delivery and action-specific MFA policy.

## Private uploads and malware scan

```js
import { createClamAvScanner } from './adapters/storage/clamav.mjs';
import { createSecureUploadService } from './modules/storage/secure-upload.mjs';
const scanner = createClamAvScanner({host: process.env.CLAMAV_HOST, port: 3310, enabled: true});
const uploads = createSecureUploadService({storage: privateObjectStore, scanner, authorize: entityPolicy, record: documentRepository.insert});
```

The storage adapter must implement private writes, create-only semantics (`ifNoneMatch`), object deletion for rollback, tenant-prefixed keys and short-lived signed downloads. Only `status:'clean'` permits persistence. A production app must block uploads when ClamAV is disabled or unavailable.

## Database and provider setup

- PostgreSQL: apply `sql/postgres/0001_core.sql` through `0005_security_sessions.sql` to a new database. Runtime role must be non-owner and `NOBYPASSRLS`; tenant transactions use `SET LOCAL app.tenant_id` on the same connection.
- D1: apply `sql/d1/0001_core.sql`, `0002_payments.sql`, `0003_security.sql`. D1 has no RLS; every tenant-owned query must bind tenant ID from verified principal. Use `adapters/d1/security-store.mjs` for atomic auth/session and OTP operations.
- Provider HTTP clients: `adapters/providers/http.mjs` requires explicit exact host allowlists, rejects redirects and caps response bytes. Credentials remain server-only.
- Payment: verify HMAC over raw bytes, cap body size, resolve provider/tenant from endpoint configuration, and use durable idempotency inside the same transaction as business effects. Confirm captured amount/order with provider before fulfillment.

## Verification

Run `npm test`, `npm run coverage`, `tsc -p tsconfig.types.json`, Java reference compilation and D1 migrations. CI runs a real PostgreSQL role/RLS/refresh/OTP/rate-limit/idempotency test. Passing these library checks does not replace app-specific integration, penetration, mobile, accessibility or customer UAT.
