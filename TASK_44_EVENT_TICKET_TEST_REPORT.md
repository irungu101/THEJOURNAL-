# Task 44 — End-to-End Paystack Event Ticket Test Report

Date: 2026-12-17

Scope: perform and verify one controlled Paystack TEST MODE event ticket purchase, including real webhook delivery, signature validation, transaction matching, exactly-once ticket issuance, inventory reduction, reader history, payment-return page, organiser settlement, Studio finance, failure and concurrency checks.

Test mode only. No real charges or payouts. No Supabase writes or migrations. No commit or push.

## Status summary

| # | Check | Status | Summary |
|---|---|---|---|
| 1 | Safety preflight | PASS | Isolated Django uses `creator_task41` on `127.0.0.1:55432`; relay and tunnel are running; Paystack test keys are loaded. |
| 2 | Test data | PASS | Created isolated test event `task44-test-event` with an external organiser and a paid Standard ticket type. |
| 3 | Actual Paystack webhook delivery | PASS | Paystack delivered `charge.success`; Django returned HTTP 200 at 13:32:08. |
| 4 | HMAC-SHA512 signature validation | PASS | Real webhook signature was accepted; invalid signature returns HTTP 401; focused tests passed. |
| 5 | Transaction status and reference matching | PASS | Payment and ticket order are `SUCCESSFUL`; internal and external references match. |
| 6 | Ticket quantity reduction | PASS | Sold count is 1; remaining inventory is 2 of 3. |
| 7 | Exactly-once ticket issuance | PASS | One order, one payment, one issued ticket, and one active event entitlement exist. |
| 8 | Reader ticket history | PASS | Reader tickets API returns the successful order with ticket code and event details. |
| 9 | Event payment-return page | PASS | Desktop and mobile screenshots show `Your tickets are issued` with event, ticket type, amount, and ticket code. |
| 10 | Organiser settlement | PASS | Gross 300.00 KES, fees 8.70 KES, net 291.30 KES, organiser owed 291.30 KES. |
| 11 | Studio finance | PASS | Finance summary includes event ticket revenue; settlement view returns the same accounting. |
| 12 | Duplicate webhook protection | PASS | Idempotent handling keeps one order, payment, ticket, and entitlement; focused tests passed. |
| 13 | Failure and concurrency checks | PASS | Focused backend tests cover failed payments, overselling prevention, idempotency, and duplicate webhooks. |
| 14 | Paystack Test Mode webhook URL registration | BLOCKED | Registration cannot be inspected from this environment; user confirmed it is set. |

## Environment used

- Isolated Django: `127.0.0.1:8001`, settings `config.task41_postgres_settings`.
- Isolated database: PostgreSQL `creator_task41` on `127.0.0.1:55432`.
- Relay: `127.0.0.1:8787`.
- Tunnel: `https://unnecessary-adjust-sole-princeton.trycloudflare.com`.
- Public webhook URL: `https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`.
- Frontend: `http://localhost:5174`.
- Paystack keys: test mode prefixes confirmed (`pk_test_`, `sk_test_`); no secret values printed or stored in this report.

## Test data

- Event: Task 44 Test Event (event id 2, slug `task44-test-event`).
- Event type: online, published, starts 24 Dec 2026.
- Organiser type: external.
- Organiser: Task 44 Test Organiser, `organiser@task44.test`.
- Ticket type: Standard (ticket type id 2).
- Price: KES 300.00.
- Initial quantity available: 3.
- Sales window: active during the test.

## Test transaction

- Reader: `reader@example.com` (reader id 2).
- Ticket holder: Task 44 Reader, `reader@example.com`.
- Quantity: 1.
- Payment reference: `TKT-20261217103037-abc8a82d8a79d542`.
- Paystack checkout URL: `https://checkout.paystack.com/rv1i4j3bnt5j58m`.
- Checkout request sent `ticket_type_id`, `quantity`, `holder_name`, and `holder_email`; amount was calculated by the backend.
- Paystack TEST MODE receipt received for KES 300.00.

## 1. Actual Paystack webhook delivery

Result: PASS.

Evidence:

- Django request log shows `POST /api/v1/payments/webhook/` returned HTTP 200 at `2026-12-17 13:32:08`.
- Payment `confirmed_at` is `2026-12-17 10:32:08.391717+00:00`.
- Ticket order `purchased_at` is the same timestamp.
- No manual webhook simulation was used for this verification.

## 2. HMAC-SHA512 signature validation

Result: PASS.

Evidence:

- The real Paystack webhook was accepted with HTTP 200.
- A test request with an invalid signature returned HTTP 401 with `{"detail": "Webhook signature is invalid."}`.
- Signature verification uses constant-time comparison and runs before JSON parsing and database access.
- Focused tests passed: `PaystackWebhookSignatureTests` and `PaystackWebhookEndpointTests`.

## 3. Transaction status and reference matching

Result: PASS.

Evidence:

- Payment transaction id 13:
  - status: `SUCCESSFUL`
  - internal reference: `TKT-20261217103037-abc8a82d8a79d542`
  - external reference: `TKT-20261217103037-abc8a82d8a79d542`
  - amount: `300.00 KES`
  - provider fees: `8.70 KES`
  - confirmed at: `2026-12-17 10:32:08.391717+00:00`
- Event ticket order id 3:
  - status: `SUCCESSFUL`
  - transaction reference: `TKT-20261217103037-abc8a82d8a79d542`
  - quantity: 1
  - amount: `300.00 KES`
  - purchased at: `2026-12-17 10:32:08.391717+00:00`
- The internal reference, external reference, and Paystack transaction reference all match.

## 4. Ticket quantity reduction

Result: PASS.

Evidence:

- Ticket type id 2 initial quantity available: 3.
- Successful sold count: 1.
- Remaining inventory: 2.
- No stock or ticket quantity is decremented before verified payment.

## 5. Exactly-once ticket issuance

Result: PASS.

Evidence:

- Event ticket orders with this reference: 1.
- Payment transactions with this internal reference: 1.
- Payment transactions with this external reference: 1.
- Issued tickets for the order: 1.
- Ticket code: `D760F2A175F141D18FDAB4D3373E5239`.
- Holder name: Task 44 Reader.
- Active event entitlements for reader 2 / event 2: 1.
- No duplicate ticket was issued.

## 6. Reader ticket history

Result: PASS.

Evidence:

- `GET /api/v1/events/me/tickets/` as `reader@example.com` returned HTTP 200.
- The successful order appears in the list:
  - id 3
  - event slug `task44-test-event`
  - event title `Task 44 Test Event`
  - ticket type `Standard`
  - quantity 1
  - amount `300.00 KES`
  - status `SUCCESSFUL`
  - transaction reference `TKT-20261217103037-abc8a82d8a79d542`
  - ticket code `D760F2A175F141D18FDAB4D3373E5239`
  - holder name `Task 44 Reader`
  - payment fees `8.70`
  - purchased at `2026-12-17T10:32:08.391717Z`

## 7. Event payment-return page

Result: PASS.

Evidence:

- Frontend route `/event-payment/return` is implemented in `frontend/src/App.tsx` and uses `CommercePaymentReturnPage`.
- `POST /api/v1/payments/event/verify/` with the transaction reference returned HTTP 200:
  - status: `successful`
  - event title `Task 44 Test Event`
  - ticket type `Standard`
  - quantity 1
  - amount `300.00 KES`
  - ticket code `D760F2A175F141D18FDAB4D3373E5239`
- Django log shows the browser called `POST /api/v1/payments/event/verify/` and received HTTP 200 immediately after the webhook.
- Desktop viewport `1440x900`: the page shows `PAYMENT CONFIRMED`, `Your tickets are issued.`, `Task 44 Test Event · Standard · 1 × KES 300.00`, the ticket code, and a `View your tickets` link.
- Mobile viewport `390x844`: the same success content renders in a single column without horizontal page overflow.
- Browser console: no application errors; only Vite connection messages and a React DevTools information message.
- Network: `POST /api/v1/payments/event/verify/` returned HTTP 200; other requests returned 200/304.
- Screenshots saved to `.tmp-task44/event-return-desktop.png` and `.tmp-task44/event-return-mobile.png`.

## 8. Organiser financial accounting

Result: PASS.

Evidence:

- Settlement record (settlement id 2, event id 2):
  - decision: `REMIT_NET`
  - commission percent: `0.00`
  - gross amount: `300.00 KES`
  - provider fees: `8.70 KES`
  - net amount: `291.30 KES`
  - organiser amount owed: `291.30 KES`
  - payout reference: empty
  - payout amount: none
  - payout at: none
- No organiser payout or transfer was initiated.
- No automatic split payment was used.

## 9. Studio finance and settlement views

Result: PASS.

Evidence:

- Studio event settlement view returned HTTP 200 for the authorised manager.
- Studio finance summary returned HTTP 200.
- Event tickets category includes:
  - gross `1300.00 KES` across 2 successful event ticket payments
  - fees `9.00 KES`
  - net `1291.00 KES`
  - The Task 44 payment contributes `300.00 KES` gross and `8.70 KES` fees.
- The event settlement view shows the same gross, fees, net, and organiser amount owed.

## 10. Duplicate webhook protection

Result: PASS.

Evidence:

- After the single real Paystack delivery, the database contains one order, one payment, one issued ticket, and one active entitlement for this transaction.
- The webhook handler is idempotent for an already successful payment.
- Focused tests passed:
  - `test_paid_event_ticket_checkout_prevents_overselling_and_issues_once` in `test_commerce_payments.py`
  - duplicate webhook tests in `verify_task41_postgres.py`
  - `ConcurrentWebhookAndBrowserProcessingTests` in `test_payment_webhooks.py`
- No duplicate ticket was issued in the isolated database.

## 11. Failure and concurrency checks

Result: PASS.

Evidence:

- Focused backend tests passed:
  - `CommercePaymentTests` (31 tests, 1 skipped)
  - `PaystackWebhookSignatureTests`
  - `PaystackWebhookEndpointTests`
  - `ConcurrentWebhookAndBrowserProcessingTests`
- Coverage includes:
  - paid event ticket checkout prevents overselling
  - tickets are issued only once after verification
  - failed payment does not issue tickets
  - cross-user ticket access is rejected
  - invalid webhook signatures are rejected
  - duplicate webhook delivery does not duplicate tickets
  - concurrent purchases cannot oversell the last ticket

## 12. Paystack Test Mode webhook URL registration

Result: BLOCKED.

The exact URL registered in Paystack Test Mode cannot be inspected from this environment. The user confirmed it is set. The public endpoint was verified reachable through the tunnel and returned the expected responses.

Required URL:

`https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`

## Completion

Task 44 is complete. All automated, API, database, organiser accounting, and visual checks for the controlled Paystack event ticket payment passed except Paystack Dashboard URL registration, which remains blocked for inspection from this environment.

No Supabase writes or migrations were performed. No real payment, payout, or transfer was initiated. No commit or push was made. Working tree remains uncommitted.
