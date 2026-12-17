# Task 40 — Owner Workflow Verification and Complete Paystack Test-Mode Integration Report

Date: 2026-12-17

## Status summary

| Area | Status | Notes |
|---|---|---|
| Existing payment architecture audit | PASS | Existing HMAC-SHA512 webhook, rotation, verification, locking and idempotency inspected and preserved. |
| Owner login, session restoration, identity, Studio access, navigation, logout, refresh, Back/Forward | PASS | Verified in the existing local browser against the running servers. User entered the password manually. |
| Owner article create/edit/publish/unpublish in browser | BLOCKED | Live Supabase writes require explicit approval; covered by automated tests only. |
| Article pricing, checkout, entitlement and price-snapshot behaviour | PASS (automated) | Existing flow preserved; price snapshot and webhook idempotency tested. |
| Digital product checkout and reader retrieval | PASS (automated) | Paid and free paths implemented; live browser flow BLOCKED by pending migrations and missing test credentials. |
| Physical product orders, stock reservation and fulfilment status | PASS (automated) | Reservation, oversell, expiry release, duplicate guard, Studio status management tested. Shipping/tracking are manual and not implemented as automated shipping. |
| Event ticket checkout, ticket issuance and external-organiser settlement | PASS (automated) | Creator and external events, free/paid tickets, oversell, sales window, settlement fields and manual payout recording tested. |
| Membership regression | PASS (automated) | Existing membership tests pass; no recurring billing was added or claimed. |
| Currency and fee handling | PASS (specified limits) | KES default, USD allowed by existing validation; customer-funded fees disabled because Paystack does not permit automatic fee pass-through for Kenyan merchants. |
| Security tests | PASS (automated) | Invalid signatures/replay covered by existing tests; new commerce tests cover tamper, mismatch, oversell, cross-user, stock release, duplicate activation and webhook idempotency. |
| Browser checkout journeys and layouts | BLOCKED | Pending migrations, no test Paystack credentials, and no approved test database for writes. |
| Automated backend tests | PASS | 301 tests, 3 skipped, 0 failed. |
| Frontend lint, tests, build | PASS | Lint 0 warnings/0 errors; 30 files / 129 tests passed; production build passed. |
| Migrations | PENDING (tested locally) | Created and tested forward, reverse and forward again on an isolated SQLite DB; not applied to live Supabase. |
| Real payment / live writes / commits / pushes | NONE | No real payment, live database write, live migration, credential change, commit or push was performed. |

## 1. Existing payment architecture audit

Inspected the existing implementation rather than assuming it was correct:

- `PaymentTransaction` in `backend/apps/memberships/models.py` is the shared payment ledger.
- Existing Paystack helper in `backend/apps/memberships/paystack.py`:
  - Backend-only secret-key requests to Paystack.
  - Subunit amount conversion and supported-currency validation.
  - Direct transaction verification.
  - Webhook HMAC-SHA512 signature verification with timestamp freshness checks, current and previous webhook secrets for rotation, and legacy fallback handling.
- Existing webhook endpoint: `POST /api/v1/payments/webhook/` (`apps.memberships.payment_urls.paystack_webhook`).
- Existing article and membership payment views, verification endpoints, CSRF/session authentication, server-authoritative pricing, locking and idempotent confirmation.
- Existing frontend article/membership checkout and return pages.
- Environment handling already keeps `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` and previous secret server-side; no Vite secret variable was introduced.

Conclusion: extend the existing ledger and services. Do not create a second Paystack integration.

## 2. Owner browser verification

Use of existing servers: `http://localhost:5173` and `http://localhost:8000` (no duplicate servers started).

Verified in the existing browser tab:

- User manually signed in at `/login`; password was never requested, stored, printed, captured or written.
- `/api/v1/auth/me/` returned HTTP 200 for `gichoberobert@gmail.com`, id `1`, role `ADMIN`, `is_platform_owner: true`, `is_primary_owner: true`, `is_publication_manager: true`.
- Studio dashboard loaded real API data.
- Studio articles list and create-article form loaded.
- Existing article edit page loaded read-only.
- Refresh preserved the authenticated session.
- Article appeared on the public homepage and Studio list.
- Browser Back/Forward between edit and list worked while signed in.
- Mobile navigation drawer showed `PLATFORM OWNER`, owner email, Creator Studio, Reader account and Log out.
- Logout succeeded; `/auth/me/` then returned 401; reload stayed logged out; `/studio` redirected to `/login?next=%2Fstudio`.

Not performed in the live browser:

- Article create/edit/save/publish/unpublish were **BLOCKED** because that would write to the live Supabase database without explicit approval. Automated tests cover these behaviours.

## 3. Payment architecture changes

Preserved the existing Paystack integration and session/CSRF model (no JWT, no duplicate payment system):

- Extended `PaymentTransaction`:
  - New transaction types `PRODUCT_PURCHASE` and `EVENT_TICKET`.
  - `provider_fees` to store verified Paystack fees when supplied.
  - Nullable links to separate `ProductOrder` and `EventTicketOrder` records.
  - Default currency moved to KES for new records (existing explicit currencies preserved).
- New backend endpoints under `/api/v1/payments/`:
  - `product/initialize/`, `product/verify/`.
  - `event/initialize/`, `event/verify/`.
- Existing `/membership/initialize/`, `/membership/verify/` and `/article/initialize/`, `/article/verify/` remain.
- Existing webhook now dispatches verified `charge.success` events to article, membership, product-order and event-ticket confirmation services.
- Direct verification and webhook confirmation both feed idempotent service functions that lock records and activate exactly once.
- Callback URL allow-list extended for `/product-payment/return` and `/event-payment/return`.
- Failed/abandoned verification releases product/ticket reservations; pending reservations expire after 30 minutes.

## 4. Article checkout

- Existing article purchase flow preserved.
- Backend remains authoritative for article price and currency.
- Article purchase snapshots price/currency so later owner price changes do not alter existing purchase records; tested.
- Owner create API now defaults currency to KES while preserving existing currency validation and the existing ORM test expectation.
- Free paid-flow articles remain accessible without checkout; paid and members-only modes preserved.
- Article webhook idempotency and signature/replay protections covered by existing tests and new snapshot/webhook test.
- Live browser article create/edit/publish/unpublish and checkout are **BLOCKED** by no-live-write rule and missing test Paystack credentials.

## 5. Digital product checkout

- Product model supports digital delivery URL; owner sets free/paid price, currency and delivery URL.
- Paid checkout:
  1. Backend authenticates reader.
  2. Loads product server-side and validates published/available state and stock rules.
  3. Creates pending `ProductOrder` and Paystack transaction.
  4. Redirects to Paystack authorization URL.
  5. Verifies directly with Paystack and via signed webhook.
  6. Activates order, creates entitlement and makes delivery URL visible only after successful fulfilment.
- Free digital product fulfils immediately without Paystack and grants digital access.
- Reader account displays product orders and digital access links for successful digital orders.
- Return page `/product-payment/return` calls the backend verification endpoint and never trusts redirect parameters.
- Live browser flow is **BLOCKED** pending test Paystack credentials and approved test DB/migrations.

## 6. Physical product orders

- Physical products support stock quantity, price, currency and availability.
- Checkout requires delivery details (recipient, address, city, country; optional phone/line 2/region/postal code).
- `ProductOrder` stores quantity, unit price, amount, currency, delivery details, transaction reference, status and fulfilment status.
- Stock is reserved by counting active pending orders plus verified successful orders during a 30-minute reservation window; physical stock decrements only at verified activation under database locking.
- Failed or expired pending orders release reservations; duplicate pending checkout is guarded; overselling and out-of-stock checkout are rejected.
- Studio can list orders and update fulfilment status for successful physical orders (`PROCESSING`, `SHIPPED`, `COMPLETED`) via `/api/v1/studio/product-orders/`.
- Shipping labels, carrier integration and tracking are **not implemented**; the UI states fulfilment is managed manually.

## 7. Event ticket checkout

- Event supports creator-owned and external-organiser types.
- Owner/authorised manager sets ticket types, prices, currencies, quantities, active flag, sales windows and event publication status.
- Checkout validates published event, active ticket type, event time, sales window, remaining quantity and buyer identity.
- Backend calculates totals from server-side ticket price; free tickets issue immediately without Paystack, paid tickets require verified payment.
- Overselling prevented with database transaction/locking and reservation-aware remaining quantity.
- `EventTicketOrder` stores event/ticket snapshots, holder details, amount, currency, reference and status.
- `IssuedTicket` records are unique per order/index and ticket code; issuance runs only after verified activation and is idempotent.
- Reader account displays event ticket orders and issued ticket codes.
- Return page `/event-payment/return` calls backend verification and never trusts browser parameters.
- Live browser flow is **BLOCKED** pending test Paystack credentials and approved test DB/migrations.

## 8. External-organiser settlement records

- External events require organiser name and contact email (UI validation and backend clean checks); organiser type/name are publicly shown.
- One `EventSettlement` per external event records:
  - settlement decision (`REMIT_NET` or `PLATFORM_RETAINS`),
  - commission percentage,
  - gross ticket sales,
  - provider fees,
  - net receipts,
  - organiser amount owed,
  - manual payout reference, amount, timestamp and notes.
- Customer payments go to the main Paystack merchant account.
- No fake subaccounts and no automatic split/transfer were created.
- Studio `/api/v1/studio/events/<event_id>/settlement/` GET/PATCH supports manager-only management; financial summary exposes settlement totals and payouts.
- Payout recording is a manual bookkeeping record, not proof of an actual transfer.

## 9. Membership regression

- Existing membership plan, initialization, verification, webhook activation, entitlement, expiry and duplicate-notification tests remain in the suite and pass.
- New paid product/event confirmations capture Paystack fees when supplied; membership/article confirmations also capture fees when supplied.
- Billing interval remains plan configuration only. Recurring billing and automatic renewal are **not implemented** and are not claimed as complete.
- Live browser membership checkout regression is **BLOCKED** by missing test Paystack credentials and pending migrations.

## 10. Currency and fee handling

- KES is the default for new products, ticket types, membership plans, payment transactions and article purchase records; owner-facing product/event creation forms default to KES.
- Existing Paystack currency validation still restricts and validates supported currencies and subunit amounts; USD remains allowed only where the existing validation accepts it.
- No arbitrary exchange-rate conversion or currency conversion was added.
- Paystack fee investigation: Paystack's documented automatic customer fee pass-through is only available for Nigerian businesses; it is not available for this Kenyan merchant account. The surcharge remains disabled. No silent price increase was added.
- Owner-listed price is displayed before checkout and the backend remains authoritative.
- Provider fees are stored from verified Paystack responses when supplied; older transactions without fee data show zero until reconciled.

## 11. Security tests

Automated coverage includes:

- Existing membership webhook tests: invalid signature, old/replayed events, duplicate delivery, rotation/previous secret handling.
- New commerce tests (`backend/apps/memberships/test_commerce_payments.py`):
  - physical product server pricing, stock reservation, single activation, provider fee storage and entitlement creation;
  - overselling, price tampering, cross-user access, amount mismatch, currency mismatch;
  - failed/expired payment reservation release;
  - unpublished and out-of-stock product rejection;
  - free digital product access and reader order visibility;
  - paid event ticket overselling prevention, ticket issuance exactly once and provider fees;
  - free external-organiser tickets without Paystack keys and settlement recalculation;
  - closed ticket sales and cross-user ticket access rejection;
  - article purchase price snapshot surviving owner price change and signed webhook idempotency;
  - product webhook activation exactly once.
- Unauthorised checkout and cross-user verification are enforced with reader-only permissions and reader-scoped queries; Studio order/settlement/financial routes require `IsPublicationManager`.

## 12. Browser verification

Already completed (read-only owner workflow): see section 2.

Phase 11 checkout and layout journeys — **BLOCKED** for all live writes/payments:

- Pending migrations are not applied to live Supabase.
- `backend/.env` has no Paystack test credentials set (`PAYSTACK_PUBLIC_KEY`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` are unset).
- Test payment instruments and an approved isolated test database would be required.
- No test records were written to live Supabase and no real payment was attempted.
- Frontend checkout/return/finance screens were built and compiled but were **not visually inspected in the browser**; desktop/mobile layout of these new screens is unverified.

## 13. Automated test results

Backend command:

```bash
cd backend && DJANGO_SETTINGS_MODULE=config.test_settings .venv/Scripts/python.exe manage.py test apps.accounts apps.articles apps.studio apps.memberships apps.promotions apps.events apps.products --verbosity=1
```

Result: **301 tests ran, 3 skipped, 0 failed.**

Includes the 10 new commerce payment tests.

Frontend test command:

```bash
cd frontend && npx vitest run
```

Result: **30 test files passed, 129 tests passed, 0 failed.**

## 14. Lint and build

Command:

```bash
cd frontend && npm run lint
```

Result: **0 warnings, 0 errors.**

Build command:

```bash
cd frontend && npm run build
```

Result: **TypeScript check and Vite production build passed.** Only the existing chunk-size warning appeared.

Backend migration consistency check:

```bash
cd backend && DJANGO_SETTINGS_MODULE=config.test_settings .venv/Scripts/python.exe manage.py makemigrations --check --dry-run
```

Result: **No changes detected** (exit 0).

## 15. Database migrations pending

Created but **NOT applied to live Supabase**:

- `backend/apps/products/migrations/0002_product_digital_delivery_url_product_stock_quantity_and_more.py`
- `backend/apps/events/migrations/0002_event_organizer_email_event_organizer_name_and_more.py`
- `backend/apps/memberships/migrations/0004_paymenttransaction_provider_fees_and_more.py`

Local migration test on isolated SQLite database (`config.test_settings`, temporary file in system temp; deleted afterwards):

- Forward migrate to latest: PASS.
- Reverse memberships 0004: PASS.
- Reverse products 0002: PASS.
- Reverse events 0002: PASS.
- Forward migrate again: PASS.
- `makemigrations --check --dry-run`: PASS (no changes detected).

The migrations must be reviewed and applied to the test/production database only with explicit approval. Until then, new product/event order endpoints cannot be used against the live database because their tables/columns do not exist there.

## 16. Incomplete features

- Shipping integration, labels, carrier rates and tracking are not implemented. Manual fulfilment status only.
- Automated refunds and Paystack refund API integration are not implemented; refunded status is recorded on the ledger when set by existing/administrative operations.
- Ticket check-in workflow exists as stored `checked_in_at` field but no dedicated check-in UI/endpoint was added.
- Organiser payouts are manual records only; no automatic Paystack split, subaccount, transfer or payout execution.
- Recurring membership billing/automatic renewal is not implemented.
- Email receipts/ticket delivery emails are not implemented; readers retrieve orders/tickets from their account and return pages.
- Customer-funded Paystack fee pass-through is not available for this merchant market and remains disabled.
- Notification/reminder jobs for expiring reservations are not implemented; expiry is evaluated during checkout/verification availability calculations.

## 17. Paystack account settings requiring manual action

1. Use only Paystack **test** keys for Task 40 testing:
   - Set `PAYSTACK_PUBLIC_KEY` and `PAYSTACK_SECRET_KEY` (test mode) in `backend/.env` locally; never expose the secret key to frontend code, Vite variables, logs or reports.
2. Configure the Paystack test-mode webhook URL to point to the backend webhook endpoint:
   - `https://<backend-host>/api/v1/payments/webhook/` (locally, a public tunnel to `http://localhost:8000/api/v1/payments/webhook/`).
   - Set the matching `PAYSTACK_WEBHOOK_SECRET` (and `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` only during rotation).
3. Confirm the merchant account supports KES and any USD channel intended for use; test both currencies with Paystack test instruments.
4. Confirm Paystack test-mode webhook delivery for `charge.success` and verify the webhook signature with the test secret.
5. Confirm manual payout eligibility for the merchant account with Paystack support; manual settlement bookkeeping in this app does not itself move money.
6. After test database approval, apply the three pending migrations to the approved test database and run the blocked browser checkout/return/Studio finance journeys.

## 18. Confirmation that no real payment was made

No real payment or charge was initiated or completed. All Paystack interactions in automated tests were mocked. No live Paystack secret key existed in local backend `.env` during this task, no Paystack initialization call was made against a real account, and no customer or test payment records were written to the live Supabase database. No migrations were applied to Supabase, no live account data or credentials were changed, and no commit or push was made.
