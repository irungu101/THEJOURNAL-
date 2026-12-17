# Task 42 — Paystack Test Environment Verification Report

Date: 2026-12-17

Scope: verify the Paystack TEST MODE configuration, correct webhook signature handling, confirm isolated PostgreSQL safety, verify the webhook relay and Cloudflare Tunnel chain, run payment tests, and perform browser verification without real payments or Supabase writes.

## Status summary

| Section | Status | Summary |
|---|---|---|
| 1. Environment configuration | PASS | Required Paystack variables are present; public and secret keys use test-mode prefixes; callback URL corrected to the implemented membership return route. |
| 2. Isolated database safety | PASS | Isolated Django on `127.0.0.1:8001` uses PostgreSQL `creator_task41` on `127.0.0.1:55432`; no Supabase connection or migration was used for testing. |
| 3. Relay and tunnel verification (local chain) | PASS | Relay listens on `127.0.0.1:8787` and forwards only `POST /api/v1/payments/webhook/` to isolated Django on `127.0.0.1:8001`; tunnel forwards to the relay. |
| 3a. Paystack Test Mode webhook URL confirmation | BLOCKED | The public endpoint is reachable, but the Paystack Dashboard registration cannot be inspected from this environment. |
| 4. Test coverage | PASS | Backend, frontend, relay, and PostgreSQL concurrency tests passed. |
| 5. Browser verification | PASS | Public pages, checkout pages, payment-return success/failure states, and Studio finance/settlement pages verified on desktop and mobile. |
| Secret exposure check | PASS | No secret values found in browser requests, browser storage, frontend source/bundle, or test logs. |
| 6. Reporting | PASS | This report records results, fixes, and remaining blockers. |

## 1. Environment configuration

### Variables present (names only)

- `PAYSTACK_PUBLIC_KEY` — present; test-mode prefix `pk_test_` confirmed.
- `PAYSTACK_SECRET_KEY` — present; test-mode prefix `sk_test_` confirmed.
- `PAYSTACK_BASE_URL` — present; HTTPS `api.paystack.co`.
- `PAYSTACK_CALLBACK_URL` — present; corrected to `http://localhost:5173/membership/payment/return`.
- `FRONTEND_URL` — present.
- `DATABASE_URL` — present for normal settings (Supabase); not used by the isolated test server.

No secret values were printed, logged, copied into this report, or exposed to the frontend.

### Callback route

- Verified frontend route in `frontend/src/App.tsx`: `/membership/payment/return`.
- `.env` previously used `/payment/return`, which did not match the implemented route and would fail settings validation. It was corrected to `http://localhost:5173/membership/payment/return`.
- Other payment callbacks are explicit in the backend and match implemented frontend routes:
  - `/article-payment/return`
  - `/product-payment/return`
  - `/event-payment/return`
- The isolated browser run used `http://localhost:5174/membership/payment/return` through an environment override for the separate frontend server on port 5174.

### Webhook signature mechanism

- Paystack standard verification is now implemented: `X-Paystack-Signature` must equal the lowercase hex HMAC-SHA512 digest of the exact raw request body, using `PAYSTACK_SECRET_KEY`.
- Signature verification uses constant-time comparison and runs before JSON parsing and before any database query.
- Missing or invalid signature returns `401`; missing signing secret returns `503`.
- The previous invented timestamped `whsec_` scheme was removed. `PAYSTACK_WEBHOOK_SECRET` and `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` were removed from settings, `.env.example`, and `.env`; no separate Paystack webhook secret is required.
- Relay forwards the raw body and signature headers unchanged.

## 2. Isolated database safety

- Database engine: PostgreSQL.
- Database name: `creator_task41`.
- Host: `127.0.0.1`.
- Port: `55432`.
- Server identity confirmed from PostgreSQL: `creator_task41`, server address `127.0.0.1/32`, server port `55432`, PostgreSQL 17.12.
- Isolated Django process: `127.0.0.1:8001` using `config.task41_postgres_settings`.
- Confirmed not connected to Supabase or any remote database for testing.
- No migrations were applied to Supabase and no live data was modified.
- The normal `.env` `DATABASE_URL` still points to Supabase for normal application settings; it was not used by the isolated test server.

## 3. Relay and tunnel verification

### Relay

- Listening on `127.0.0.1:8787`.
- Target: `http://127.0.0.1:8001/api/v1/payments/webhook/`.
- Allows only `POST /api/v1/payments/webhook/`.
- Rejects other methods, other paths, query strings, and oversized bodies.
- Forwards exact raw body, `Content-Type`, `X-Paystack-Signature`, and `Paystack-Signature` when present; does not forward arbitrary headers.

Relay verification results:

- `RELAY_EXACT_BODY_AND_SIGNATURE=PASS`
- `RELAY_OTHER_SIGNATURE_FORWARD=PASS`
- `RELAY_REJECT_GET=PASS`
- `RELAY_REJECT_OTHER_PATH=PASS`
- `RELAY_REJECT_QUERY_STRING=PASS`
- `RELAY_REJECT_OVERSIZE_BODY=PASS`
- `RELAY_REJECTED_REQUESTS_NOT_FORWARDED=PASS`
- `ALL_RELAY_VERIFICATIONS=PASS`

### Cloudflare Tunnel

- Cloudflared version: `2026.12.1`.
- Command: `cloudflared tunnel --url http://127.0.0.1:8787`.
- Tunnel forwards to the relay, not directly to Django.
- Public webhook endpoint:
  `https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`

Public endpoint checks through the tunnel:

| Check | Result |
|---|---|
| `GET` webhook path | `405` from relay |
| `POST` other path | `404` from relay |
| `POST` webhook with missing signature | `401` from Django |
| `POST` webhook with valid HMAC-SHA512 signature and unknown reference | `200 {"status":"ignored"}` from Django |

The quick-tunnel hostname is temporary. If the tunnel restarts, the hostname changes and the Paystack Test Mode webhook URL must be updated.

### Paystack Dashboard confirmation

BLOCKED: the exact URL configured in Paystack Test Mode could not be inspected from this environment. The local public endpoint is verified reachable, but the user must confirm or set the test-mode webhook URL in the Paystack Dashboard to:

`https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`

## 4. Test coverage

### Backend focused payment/webhook tests

Command:

`manage.py test apps.memberships.test_payment_webhooks apps.memberships.test_commerce_payments apps.memberships.test_payment_verification apps.memberships.test_payments --settings=config.test_settings`

Result: **79 tests passed, 2 skipped**.

Coverage includes:

- Valid Paystack HMAC-SHA512 webhook signatures.
- Invalid signatures and wrong signing secrets.
- Altered request bodies.
- Missing signature headers.
- Missing signing configuration.
- Duplicate webhook delivery and idempotency.
- Successful and failed transaction verification.
- Membership and article purchase regressions.
- Product and event ticket checkout/verification regressions.

### Full backend test suite

Command: `manage.py test --settings=config.test_settings`

Result: **302 tests passed, 3 skipped**.

### PostgreSQL concurrency and webhook verification

Command: `python scripts/verify_task41_postgres.py` against `creator_task41` on `127.0.0.1:55432`.

Results:

- `DATABASE=creator_task41`
- `ROW_LOCK_WAIT_SECONDS=0.508`
- `CONCURRENT_PRODUCT_CHECKOUT=PASS`
- `CONCURRENT_TICKET_CHECKOUT=PASS`
- `DUPLICATE_PRODUCT_WEBHOOK=PASS`
- `DUPLICATE_TICKET_WEBHOOK=PASS`
- `ALL_POSTGRES_VERIFICATIONS=PASS`

### Frontend checks

- `npm run build`: PASS.
- `npm run lint`: PASS, 0 warnings and 0 errors.
- `npm test`: **129 tests passed** across 30 test files.
- Focused payment-return tests: **9 tests passed** across membership and article return pages.

### Code fixes made during verification

- Replaced the invented timestamped `whsec_` webhook scheme with standard Paystack HMAC-SHA512 verification using `PAYSTACK_SECRET_KEY` and `X-Paystack-Signature`.
- Updated backend tests and verification scripts to sign raw bodies with the test secret key.
- Corrected `PAYSTACK_CALLBACK_URL` in `.env` to `/membership/payment/return`.
- Removed unused `PAYSTACK_WEBHOOK_SECRET` and `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` configuration.
- Fixed frontend product payment verification mapping so the product return success page displays the product name, product type, and delivery details correctly.

## 5. Browser verification

Browser checks were performed against the isolated frontend on `http://localhost:5174` proxying to isolated Django on `http://127.0.0.1:8001`, using the isolated `creator_task41` database and test-only seeded records.

### Pages verified

- Public Products page: PASS.
- Public Events page: PASS.
- Product checkout page as a logged-in reader: PASS.
- Event ticket checkout page as a logged-in reader: PASS.
- Membership payment-return success and failure states: PASS.
- Article payment-return success and failure states: PASS.
- Product payment-return success and failure states: PASS; product name display bug found and fixed, then re-verified.
- Event ticket payment-return success and failure states: PASS.
- Studio Finance page as an authorised manager: PASS.
- External-organiser settlement panel as an authorised manager: PASS.

### Layout checks

- Desktop viewport `1440x900`: pages rendered correctly.
- Mobile viewport `390x844`: product checkout, membership return, and Studio Finance pages rendered without horizontal page overflow. Tables use their own horizontal scroll container where needed.

### Console, network, and secret checks

- Browser console showed only expected `401` responses for `/api/v1/auth/me/` before login; no unexpected application errors.
- Network requests to isolated APIs returned `200` for public pages, checkout data, payment verification, financial summary, product orders, ticket orders, events, and settlement.
- Browser resource URLs and browser storage contained no secret patterns.
- Frontend source and production bundle contained no Paystack secret key or webhook secret patterns.
- Temporary test logs contained no secret values.

## 6. Remaining blockers and next action

1. **BLOCKED — Paystack Test Mode webhook URL confirmation:** open the Paystack Dashboard in Test Mode and confirm the webhook URL is exactly:
   `https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`
   If the Cloudflare quick tunnel was restarted, use the new `trycloudflare.com` hostname with the same path.
2. **No real payment was initiated.** This task prepared and verified the safe test environment only.
3. **Isolated test stack currently running:**
   - PostgreSQL `creator_task41` on `127.0.0.1:55432`.
   - Isolated Django on `127.0.0.1:8001` using `config.task41_postgres_settings`.
   - Relay on `127.0.0.1:8787` targeting `127.0.0.1:8001`.
   - Isolated frontend on `http://localhost:5174`.
   - Cloudflare Tunnel forwarding to `127.0.0.1:8787`.
4. **Next action:** after confirming the Paystack Test Mode webhook URL, run the approved Paystack test-mode transaction checks against the isolated stack. Do not use the normal Supabase-backed server for test writes.
