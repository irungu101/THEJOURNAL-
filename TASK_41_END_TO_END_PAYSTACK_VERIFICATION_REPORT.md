# Task 41 — Isolated PostgreSQL Payment Environment and End-to-End Checkout Verification Report

Date: 2026-12-17

## Status summary

| Scenario | Status | Evidence / reason |
|---|---|---|
| Review Task 40 changes and migrations | PASS | Models, services, payment views, webhook, frontend checkout/return/finance pages and all three migrations inspected. |
| Isolated local PostgreSQL database | PASS | Temporary PostgreSQL 17.12 cluster on `127.0.0.1:55432`, database `creator_task41`, separate from Supabase. |
| Migration forward | PASS | All migrations applied to isolated PostgreSQL database. |
| Migration reverse | PASS | `memberships 0004`, `products 0002`, `events 0002` reversed successfully. |
| Migration forward again | PASS | All three migrations reapplied successfully. |
| Django system checks | PASS | `manage.py check` reported no issues. |
| Migration consistency | PASS | `makemigrations --check --dry-run` reported no changes. |
| PostgreSQL row-lock behaviour | PASS | Second transaction waited 0.506s for `SELECT ... FOR UPDATE` lock. |
| Concurrent product stock reservations | PASS | Two simultaneous buyers for one unit: exactly one pending order, one out-of-stock rejection. |
| Concurrent event ticket purchases | PASS | Two simultaneous buyers for one ticket: exactly one pending order, one sold-out rejection. |
| Duplicate webhook processing | PASS (simulated signed webhook) | Concurrent duplicate product and ticket webhooks activated once, created one entitlement, issued tickets once and calculated settlement once. |
| Paystack test credentials | BLOCKED (Phase 1 ready) | All four Paystack variables are still unset in `backend/.env`. Required names, test-mode prefixes and rules are confirmed; no values were displayed. |
| Paystack webhook relay | PASS | Loopback-only relay on `127.0.0.1:8787` accepts only `POST /api/v1/payments/webhook/`, forwards the raw body and signature headers to Django on port 8000, and rejects all other paths and methods. |
| Cloudflared availability | PASS | Version `2026.12.1` found at `C:\Program Files (x86)\cloudflared\cloudflared.exe`. Tunnel was not started. |
| Actual Paystack test notification | BLOCKED (Phase 2 ready) | Relay is prepared and locally tested. Cloudflare tunnel is not started and no test webhook URL is registered yet. |
| Phase 3 Paystack test transactions | NOT STARTED | Waiting for the user to enter test credentials and start the tunnel. |
| Owner article workflow in browser | BLOCKED | Stopped at missing Paystack test credentials as required. |
| Digital product checkout in browser | BLOCKED | Stopped at missing Paystack test credentials. Automated backend tests pass. |
| Physical product order in browser | BLOCKED | Stopped at missing Paystack test credentials. Automated backend tests pass. |
| Creator-owned event ticket checkout in browser | BLOCKED | Stopped at missing Paystack test credentials. Automated backend tests pass. |
| External-organiser event ticket checkout in browser | BLOCKED | Stopped at missing Paystack test credentials. Automated backend tests pass. |
| Free product and free event in browser | BLOCKED | Browser verification stopped at missing Paystack test credentials. Automated backend tests pass. |
| Financial controls in browser | BLOCKED | Browser verification stopped at missing Paystack test credentials. Automated backend tests pass. |
| Browser desktop/mobile verification | BLOCKED | No Task 41 browser session was started. |
| Automated backend tests on PostgreSQL | PASS | 301 tests ran, 1 skipped, 0 failed. |
| Automated backend tests on SQLite | PASS | 301 tests ran, 3 skipped, 0 failed. |
| Frontend lint, tests, build | PASS | Lint 0 warnings/0 errors; 30 files / 129 tests passed; production build passed. |
| Real payment / live database write / Supabase migration / commit / push | NONE | No real payment, live write, live migration, credential change, commit or push was made. |

## 1. Database environment

- Used installed PostgreSQL 17 tools from `C:\Program Files\PostgreSQL\17\bin`.
- The existing local PostgreSQL service on port 5432 required a password that was not available, so it was not used.
- Created a temporary isolated cluster with `initdb` in the system temp folder, listening only on `127.0.0.1:55432` with trust authentication for local testing.
- Created dedicated database `creator_task41`.
- Server version: `PostgreSQL 17.12 on x86_64-windows`.
- The temporary cluster was stopped and its data/log files were removed after verification.
- No Supabase connection was used for Task 41 database tests. No live or development records were modified.

## 2. Migration results

Migrations reviewed:

- `backend/apps/products/migrations/0002_product_digital_delivery_url_product_stock_quantity_and_more.py`
- `backend/apps/events/migrations/0002_event_organizer_email_event_organizer_name_and_more.py`
- `backend/apps/memberships/migrations/0004_paymenttransaction_provider_fees_and_more.py`

Dependency review:

- `memberships 0004` correctly depends on `memberships 0003`, `events 0002` and `products 0002`.
- `products 0002` depends on `products 0001` and the user model.
- `events 0002` depends on `events 0001` and the user model.
- No missing or circular migration dependencies were found.

Isolated PostgreSQL results:

1. `manage.py check`: PASS.
2. `manage.py migrate`: all migrations applied: PASS.
3. `manage.py migrate memberships 0003`: `memberships 0004` reversed: PASS.
4. `manage.py migrate products 0001`: `products 0002` reversed: PASS.
5. `manage.py migrate events 0001`: `events 0002` reversed: PASS.
6. `manage.py migrate`: all three migrations reapplied: PASS.
7. `manage.py makemigrations --check --dry-run`: `No changes detected`: PASS.

Database constraints and indexes observed on PostgreSQL:

- Unique references: `PaymentTransaction.internal_reference`, `PaymentTransaction.external_reference`, `ProductOrder.transaction_reference`, `EventTicketOrder.transaction_reference`, `IssuedTicket.code`.
- Unique ticket issuance: `unique_issued_ticket_per_order_index` on `(order_id, ticket_index)`.
- Unique settlement per event: `EventSettlement.event` one-to-one unique index.
- Foreign keys exist for reader, product, event, ticket type, order and payment relationships.
- Check constraints exist for positive integer fields (`quantity >= 0`, `ticket_index >= 0`), but database checks allow zero; service validation enforces minimum 1.
- Observation: reservation queries filter on `status` and `reservation_expires_at`, and `PaymentTransaction` filters on `transaction_type`, but there are no dedicated composite indexes for those query patterns. This is a performance concern, not a correctness failure found in Task 41.

## 3. Paystack test configuration

Actual backend settings variable names inspected in `backend/config/settings.py`:

- `PAYSTACK_PUBLIC_KEY`
- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_BASE_URL`
- `PAYSTACK_WEBHOOK_SECRET`
- `PAYSTACK_WEBHOOK_SECRET_PREVIOUS`
- `PAYSTACK_CALLBACK_URL`

Current local configuration status:

- `PAYSTACK_PUBLIC_KEY`: unset.
- `PAYSTACK_SECRET_KEY`: unset.
- `PAYSTACK_WEBHOOK_SECRET`: unset.
- `PAYSTACK_WEBHOOK_SECRET_PREVIOUS`: unset.
- `PAYSTACK_BASE_URL`: unset; code default is `https://api.paystack.co`.
- No Paystack key or `VITE_*PAYSTACK*` value exists in frontend source.

Required local configuration before continuing:

1. Set `PAYSTACK_PUBLIC_KEY` to a Paystack **test** public key (`pk_test_...`).
2. Set `PAYSTACK_SECRET_KEY` to the matching Paystack **test** secret key (`sk_test_...`). Keep it backend-only.
3. Set `PAYSTACK_WEBHOOK_SECRET` to the Paystack test webhook signing secret (`whsec_...`).
4. Leave `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` empty unless rotating webhook secrets.
5. Keep `PAYSTACK_BASE_URL` as `https://api.paystack.co` (or leave unset to use the default).
6. Keep `FRONTEND_URL` at `http://localhost:5173` for local browser testing. `PAYSTACK_CALLBACK_URL` defaults to `http://localhost:5173/membership/payment/return`; article, product and event checkouts pass their own allowed return paths.
7. For actual Paystack test webhook delivery, configure an HTTPS tunnel that exposes only `POST /api/v1/payments/webhook/` to the isolated backend. Do not expose Django admin, PostgreSQL, or other development endpoints.

Per Task 41 instructions, work stopped at this point because test credentials are missing. No live credentials were used or requested.

## 4. Webhook results

Simulated signed webhook tests on PostgreSQL: PASS.

- Concurrent duplicate product webhook delivery: both requests returned HTTP 200; product order activated once; one entitlement created; provider fee stored once.
- Concurrent duplicate event ticket webhook delivery: both requests returned HTTP 200; ticket order activated once; two tickets issued once; one event entitlement created; settlement gross and fees calculated once.
- Existing webhook tests cover invalid signatures, stale timestamps, previous-secret rotation, malformed bodies, unknown references, provider mismatch, provider outage, replay and duplicate delivery. These passed on PostgreSQL.

Actual Paystack test notification: BLOCKED.

- No Paystack test credentials are configured.
- No HTTPS tunnel was created.
- No real Paystack test webhook was received or verified.

## 5. Owner article workflow

BLOCKED.

- Task 41 browser workflow was not started because Paystack test credentials are missing and the task requires stopping at that point.
- The existing Task 40 read-only owner login/session/Studio verification remains historical evidence only; Task 41 did not repeat or extend it.
- Automated tests cover article purchase price snapshots, webhook idempotency and existing article access modes, but live browser draft creation, editing, preview, publishing, homepage visibility, direct URL access, paid checkout, entitlement, editing published content and unpublishing were not performed in Task 41.

## 6. Product checkout

Automated backend verification: PASS.

- Digital paid and free product checkout, entitlement creation, reader order visibility and digital delivery URL visibility after success are covered by tests.
- Physical product checkout, delivery details, stock reservation, failed/expired reservation release, overselling prevention, fulfilment status update and Studio order listing are covered by tests.
- PostgreSQL concurrent stock test confirmed one unit cannot be reserved by two buyers at the same time.
- PostgreSQL duplicate webhook test confirmed single fulfilment and single entitlement.

Browser verification: BLOCKED.

- Digital product creation and purchase in browser: BLOCKED.
- Physical product creation and order in browser: BLOCKED.
- Free product in browser: BLOCKED.

Repair made during review:

- `frontend/src/pages/ProductDetailPage.tsx` now requires phone for physical delivery, matching the backend validation.

## 7. Event ticket checkout

Automated backend verification: PASS.

- Creator-owned and external-organiser events, ticket types, quantities, sales windows, free/paid tickets, ticket issuance, reader ticket history, Studio ticket orders and external settlement records are covered by tests.
- PostgreSQL concurrent ticket test confirmed one available ticket cannot be sold to two buyers at the same time.
- PostgreSQL duplicate webhook test confirmed tickets are issued once and settlement is recalculated once.

Browser verification: BLOCKED.

- Creator-owned event ticket checkout in browser: BLOCKED.
- External-organiser event ticket checkout in browser: BLOCKED.
- Free event ticket in browser: BLOCKED.

## 8. Financial verification

Automated backend verification: PASS.

- Gross sales, provider fees, net receipts, refunds, pending and failed transaction totals are returned by the financial summary endpoint.
- Revenue is separated by category: memberships, article purchases, products and event tickets.
- External-organiser settlement records show gross, fees, net, amount owed, decision, commission and recorded manual payout reference/amount/date.
- Currency is kept separate per currency; no conversion is applied.
- Reader order and ticket endpoints are reader-scoped; Studio finance, order and settlement endpoints require publication-manager permission.
- Automated tests confirm readers receive 403 on Studio financial/settlement endpoints.

Browser Studio finance verification: BLOCKED.

Customer-paid transaction fees:

- Paystack automatic customer fee pass-through is not available for this Kenyan merchant account. The surcharge remains disabled. No hidden price increase was added.

## 9. Security results

Automated security tests: PASS.

Covered:

- Invalid webhook signatures and modified raw bodies.
- Stale/replayed webhook timestamps.
- Duplicate webhook delivery and concurrent webhook/browser verification.
- Amount mismatch, currency mismatch and invalid references.
- Cross-user verification and order access rejection.
- Price manipulation rejection.
- Unpublished/out-of-stock products and closed/sold-out ticket sales.
- Concurrent product stock and ticket purchase protection on PostgreSQL.
- Duplicate entitlement and duplicate ticket prevention.
- Platform-owner/manager-only financial access.

Repairs made during Task 41 review:

1. Removed nullable `select_related()` joins from `select_for_update()` queries in membership, article, product and event payment services. PostgreSQL rejected these with `FOR UPDATE cannot be applied to the nullable side of an outer join`; SQLite tests did not expose the problem.
2. Removed nullable `select_related()` joins from locked account action token queries in `backend/apps/accounts/views.py`.
3. Removed nullable author join from locked comment moderation query in `backend/apps/studio/views.py`.
4. Added missing verification-error handling in successful-payment product and event verification branches in `backend/apps/memberships/payment_views.py`.
5. Added local PostgreSQL test settings and verification script:
   - `backend/config/task41_postgres_settings.py`
   - `backend/scripts/verify_task41_postgres.py`

## 10. Browser verification

BLOCKED for all Task 41 browser scenarios:

- Owner login: BLOCKED.
- Studio navigation: BLOCKED.
- Article publishing: BLOCKED.
- Checkout: BLOCKED.
- Payment return: BLOCKED.
- Purchase history: BLOCKED.
- Studio finance: BLOCKED.
- Product orders: BLOCKED.
- Event tickets: BLOCKED.
- Logout: BLOCKED.
- Desktop and mobile layouts: BLOCKED.
- Browser console and network inspection: BLOCKED.

Reason: Task 41 requires stopping at section 3 when Paystack test credentials are missing. Existing servers on ports 8000 and 5173 were not restarted, duplicated or used for writes.

## 11. Automated test results

PostgreSQL command:

```bash
cd backend && DJANGO_SETTINGS_MODULE=config.task41_postgres_settings .venv/Scripts/python.exe manage.py test apps.accounts apps.articles apps.studio apps.memberships apps.promotions apps.events apps.products --verbosity=1
```

Result: **301 tests ran, 1 skipped, 0 failed.**

SQLite command:

```bash
cd backend && DJANGO_SETTINGS_MODULE=config.test_settings .venv/Scripts/python.exe manage.py test apps.accounts apps.articles apps.studio apps.memberships apps.promotions apps.events apps.products --verbosity=1
```

Result: **301 tests ran, 3 skipped, 0 failed.**

PostgreSQL concurrency script:

```bash
cd backend && DJANGO_SETTINGS_MODULE=config.task41_postgres_settings .venv/Scripts/python.exe scripts/verify_task41_postgres.py
```

Result:

- `ROW_LOCK_WAIT_SECONDS=0.506`
- `CONCURRENT_PRODUCT_CHECKOUT=PASS`
- `CONCURRENT_TICKET_CHECKOUT=PASS`
- `DUPLICATE_PRODUCT_WEBHOOK=PASS`
- `DUPLICATE_TICKET_WEBHOOK=PASS`
- `ALL_POSTGRES_VERIFICATIONS=PASS`

Frontend checks:

- `npm run lint`: 0 warnings, 0 errors.
- `npx vitest run`: 30 files, 129 tests passed.
- `npm run build`: TypeScript and Vite production build passed.

## 12. Outstanding limitations

- No real Paystack test transaction was completed or verified.
- No actual Paystack test webhook notification was received.
- No Task 41 browser checkout, return, purchase history, Studio finance or mobile/desktop layout verification was performed.
- Live Supabase migrations remain unapplied; Task 40 migrations are still pending for any approved test/production database.
- Reservation queries lack dedicated composite indexes on `(status, reservation_expires_at)` and `PaymentTransaction.transaction_type`; add them in a future migration if query volume requires it.
- Database check constraints allow zero quantity; service validation enforces minimum 1.
- Event settlement aggregates successful orders for one event; mixed-currency ticket types on the same event are not prevented or converted.
- Shipping/tracking, automated refunds, ticket check-in UI, organiser automatic payouts, recurring membership billing and email receipts remain unimplemented as reported in Task 40.
- Customer-paid Paystack fees remain disabled because the merchant market does not support that feature.

## 13. Safety confirmation

- No real payment or charge was made.
- No live Paystack credentials were used.
- No live database writes were made.
- No Supabase migrations were applied.
- No live credentials or environment files were changed.
- No commit or push was made.
- The temporary isolated PostgreSQL cluster was stopped and removed after verification.

## 14. Task 41 continuation — Phase 1 and Phase 2

Date: 2026-12-17

### Phase 1 — Paystack test configuration

Actual settings inspected in `backend/config/settings.py` and `backend/apps/memberships/paystack.py`.

| Variable | Requirement | Rule confirmed by code | Current local status |
|---|---|---|---|
| `PAYSTACK_PUBLIC_KEY` | Mandatory for checkout configuration validation | Must start with `pk_test_` for test mode or `pk_live_` for live mode. Must match the secret key mode. Never exposed to readers. | UNSET |
| `PAYSTACK_SECRET_KEY` | Mandatory for Paystack API calls and legacy webhook fallback | Must start with `sk_test_` for test mode or `sk_live_` for live mode. Must match the public key mode. Backend-only. | UNSET |
| `PAYSTACK_WEBHOOK_SECRET` | Mandatory for current timestamped webhook signature validation | Must start with `whsec_`. Used for `Paystack-Signature` HMAC-SHA512 validation. | UNSET |
| `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` | Optional; rotation only | Must also start with `whsec_` when set. Accepted during webhook-secret rotation. | UNSET |
| `PAYSTACK_BASE_URL` | Optional; default is safe | Defaults to `https://api.paystack.co`. If set, code requires HTTPS, host `api.paystack.co`, port 443 or default, empty path, no query and no credentials. | UNSET (default `https://api.paystack.co`) |
| `PAYSTACK_CALLBACK_URL` | Optional; default is safe | Defaults to `FRONTEND_URL/membership/payment/return`. If set, must be the configured frontend payment-return route. Article, product and event checkouts pass their own allowed return paths. | UNSET (default used) |
| `FRONTEND_URL` | Existing non-Paystack setting needed for callbacks | Must be an HTTP(S) origin. Local default is `http://localhost:5173`. | Already configured; not changed |

Current key presence check, without values:

- `ENV_FILE_EXISTS=True`
- `PAYSTACK_PUBLIC_KEY=UNSET`
- `PAYSTACK_SECRET_KEY=UNSET`
- `PAYSTACK_WEBHOOK_SECRET=UNSET`
- `PAYSTACK_WEBHOOK_SECRET_PREVIOUS=UNSET`
- `PAYSTACK_BASE_URL=UNSET (default https://api.paystack.co)`
- `PAYSTACK_CALLBACK_URL=UNSET (default FRONTEND_URL/membership/payment/return)`

No secret value was printed, copied into source code, written to the report or added to a frontend variable.

Required entries for local test mode in `backend/.env`:

```dotenv
PAYSTACK_PUBLIC_KEY=pk_test_...
PAYSTACK_SECRET_KEY=sk_test_...
PAYSTACK_WEBHOOK_SECRET=whsec_...
PAYSTACK_WEBHOOK_SECRET_PREVIOUS=
PAYSTACK_BASE_URL=https://api.paystack.co
```

`PAYSTACK_BASE_URL` may be left blank or unset to use the same default. Keep `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` empty unless rotating webhook secrets. Do not use live keys.

### Phase 2 — Webhook relay and tunnel preparation

Webhook endpoint inspected:

- URL: `POST /api/v1/payments/webhook/`
- Current signature handling: `Paystack-Signature` with timestamped HMAC-SHA512 over `<timestamp>.<raw-body>`, checked against `PAYSTACK_WEBHOOK_SECRET` and optional previous secret, with 300-second timestamp tolerance.
- Legacy fallback: `X-Paystack-Signature` with untimestamped HMAC-SHA512 keyed by `PAYSTACK_SECRET_KEY`, accepted only when the current header is absent.
- Signature validation happens before JSON parsing and before any database query.

Relay created:

- Script: `backend/scripts/paystack_webhook_relay.py`
- Address: `127.0.0.1:8787` only. The script refuses non-loopback listen or target hosts.
- Allowed request: only `POST /api/v1/payments/webhook/` with no query string or fragment.
- Forwarded data: exact raw request body, `Content-Type`, `Paystack-Signature` and `X-Paystack-Signature` when present.
- Target: `http://127.0.0.1:8000/api/v1/payments/webhook/` by default.
- Rejections: other paths return 404; all non-POST methods return 405; query strings return 404; bodies over 1,048,576 bytes return 413; missing or invalid `Content-Length` is rejected.
- The relay does not forward arbitrary headers, cookies, admin paths, the frontend or database ports.

Relay verification script: `backend/scripts/verify_task41_relay.py`

Results against a loopback mock target:

- `RELAY_EXACT_BODY_AND_SIGNATURE=PASS`
- `RELAY_LEGACY_SIGNATURE_FORWARD=PASS`
- `RELAY_REJECT_GET=PASS`
- `RELAY_REJECT_OTHER_PATH=PASS`
- `RELAY_REJECT_QUERY_STRING=PASS`
- `RELAY_REJECT_OVERSIZE_BODY=PASS`
- `RELAY_REJECTED_REQUESTS_NOT_FORWARDED=PASS`
- `ALL_RELAY_VERIFICATIONS=PASS`

Results against the local Django server on port 8000, with the relay running on default target port 8000:

- `GET /api/v1/payments/webhook/` through relay: HTTP 405 from relay.
- `POST /api/v1/payments/verify/` through relay: HTTP 404 from relay.
- `POST /api/v1/payments/webhook/` with `Content-Type: text/plain`: HTTP 415 from Django, proving forwarding.
- `POST /api/v1/payments/webhook/` with JSON and no signature: HTTP 503 from Django because the webhook secret is not set yet. Signature validation occurs before any database query.

No database write was made during relay testing. The relay process was stopped after testing.

Cloudflared check:

- Version: `cloudflared version 2026.12.1 (built 2026-12-16T11:17 UTC)`
- Path: `C:\Program Files (x86)\cloudflared\cloudflared.exe`
- Tunnel was not started.

### Instructions to start Phase 3 preparation

1. Enter the Paystack TEST values directly in `backend/.env`. Do not paste them into chat, source code, frontend files or reports.
2. Verify key presence and test-mode prefixes without displaying values:

```powershell
Set-Location C:\Users\irung\creator-platform\backend
.\.venv\Scripts\python.exe -c "from dotenv import dotenv_values; v=dotenv_values('.env'); names=['PAYSTACK_PUBLIC_KEY','PAYSTACK_SECRET_KEY','PAYSTACK_WEBHOOK_SECRET','PAYSTACK_WEBHOOK_SECRET_PREVIOUS']; [print(n, 'SET' if (v.get(n) or '').strip() else 'UNSET', 'TEST_PREFIX' if (v.get(n) or '').strip().startswith(('pk_test_','sk_test_','whsec_')) else 'CHECK_PREFIX') for n in names]"
```

3. Start the webhook relay in one PowerShell window:

```powershell
Set-Location C:\Users\irung\creator-platform\backend
.\.venv\Scripts\python.exe .\scripts\paystack_webhook_relay.py
```

Expected line: `Webhook relay listening on http://127.0.0.1:8787 -> http://127.0.0.1:8000/api/v1/payments/webhook/ (POST only)`.

4. Start the Cloudflare Tunnel in a second PowerShell window:

```powershell
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://127.0.0.1:8787
```

5. Copy the printed `https://<random>.trycloudflare.com` URL and add the webhook path:

```text
https://<random>.trycloudflare.com/api/v1/payments/webhook/
```

6. In the Paystack Dashboard, open the **test-mode** webhook settings and set that URL as the test webhook URL. Use the test-mode `whsec_` signing secret in `PAYSTACK_WEBHOOK_SECRET`.

7. Restart the isolated Django server that uses the `creator_task41` database and the new test credentials before starting Phase 3. Do not restart or write through the existing Django server that uses the live Supabase database.

Phase 3 has not started. Transaction tests will begin only after the user confirms that the test credentials and tunnel are ready.
