# Reusable payment module — secure onboarding contract

The `payments` module is intended for commerce applications such as bookings, services, construction orders, print quotations and corporate gifting. **Do not enable live payments by merely selecting this module.**

## Secure reuse flow

1. Create a server-verified, expiring quote using integer minor units. Persist an immutable quote snapshot and tenant-bound payment intent.
2. Create a provider order server-side. Credentials and provider host configuration remain in the secret manager; never expose key secrets to browser/mobile clients.
3. Treat client checkout results as pending assertions. Verify provider signature, query captured status server-side, and match provider order, internal intent, amount and currency before fulfillment.
4. Receive signed webhooks using the unaltered raw request bytes. Enforce a body ceiling, verify HMAC before parsing, resolve provider/tenant from endpoint configuration, and use durable atomic `runOnce` idempotency inside the business transaction.
5. The current generic webhook replay key is SHA-256 of the signed body scoped by server-resolved tenant/provider. A duplicate body is suppressed even if a caller changes its event ID. Validate provider-specific event-ID/timestamp semantics and payment-intent correlation in the consuming app.
6. Process refunds using server-side authorization, partial/refund balance guards and maker-checker where required. Provider refund calls need idempotency keys and status verification.
7. Reconcile internal transactions/refunds/ledger/settlements against provider records. Surface fees, chargebacks, partial settlements, mismatches and outstanding payouts.

## Provider transport and webhook security

`adapters/providers/http.mjs` requires an explicit exact HTTPS hostname allowlist, rejects URL credentials and redirects, applies a timeout, and caps streamed response bytes. Do not allow untrusted request fields to select a provider URL. The Razorpay and Resend adapters use fixed provider hosts; Twilio uses a fixed HTTPS endpoint and bounded response reader.

`modules/payments/index.mjs` verifies HMAC over raw bytes and rejects oversized or invalid JSON payloads. `idempotencyStore.runOnce` must use a persistent unique key and an atomic transaction that includes all business side effects. An in-memory map or read-then-insert is not safe across workers.

## Persistence

`sql/postgres/0002_payments.sql` and `sql/d1/0002_payments.sql` provide new-app payment tables. PostgreSQL tenant RLS is enabled; D1 requires explicit verified tenant predicates on every query. These are starter schemas, not safe retroactive migrations.

## QA gates

Positive/negative signatures, oversized body, malformed JSON, duplicate/replayed payload, concurrent deliveries, out-of-order events, captured amount mismatch, partial/full capture, full/partial refund, fee deductions, refund retries, provider outage, reconciliation mismatch, chargeback, tenant isolation and maker-checker tests. Use official provider sandbox credentials before live credentials. Never infer success from browser redirects.
