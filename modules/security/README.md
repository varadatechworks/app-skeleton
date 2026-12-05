# Security foundation

Reusable **server-side** Node.js security primitives. This is not a complete identity provider and does not replace application-specific threat modelling.

- HS256 JWT with key IDs/rotation, issuer, audience, expiry, not-before, subject, tenant and token-version checks. Roles are deliberately reloaded from the database for every request.
- Refresh-token rotation with SHA-256 token digests, atomic single-use semantics and replay-family revocation. PostgreSQL and D1 persistence adapters are provided.
- OTP lifecycle with cryptographic six-digit codes, HMAC-only storage, short expiry, one-time consumption, cooldown and shared throttling. Persistence adapters enforce attempts and tenant scope.
- Shared PostgreSQL/D1 authentication rate limits use HMAC digests, not raw client IPs. Store outages fail closed.
- Exact-origin CORS, cookie-session CSRF checks, trusted-proxy client IP resolution, security headers and bounded request-body reads.
- Production startup checks for distinct high-entropy keys, HTTPS origins and malware scanning when uploads are enabled.

Passwords are hashed by an injected Argon2id or reviewed bcrypt adapter; this package deliberately does not implement password hashing. Never store plaintext passwords, OTPs, refresh tokens or provider secrets. For cookie sessions use Secure/HttpOnly/SameSite cookies plus the CSRF helper; do not store browser bearer tokens in localStorage.
