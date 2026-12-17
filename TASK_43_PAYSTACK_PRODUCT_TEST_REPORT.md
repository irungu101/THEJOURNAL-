# Task 43 — First Controlled Paystack Product Test Report

Date: 2026-12-17

Scope: perform and verify one controlled Paystack TEST MODE payment for the isolated test product "Task 42 Digital Guide" (KES 450.00), then verify real webhook delivery, signature validation, transaction matching, exactly-once fulfilment, reader history, payment-return page, Studio finance/transaction records, and duplicate-webhook protection.

Test mode only. No real charges. No Supabase writes or migrations. No commit or push.

## Status summary

| # | Check | Status | Summary |
|---|---|---|---|
| 1 | Actual Paystack webhook delivery | PASS | Paystack delivered `charge.success` to the public webhook URL; Django returned HTTP 200 at 13:19:32. |
| 2 | HMAC-SHA512 signature validation | PASS | Real webhook signature was accepted; an invalid signature returns HTTP 401; focused signature tests passed. |
| 3 | Transaction status and reference matching | PASS | Payment and order are SUCCESSFUL; internal and external references match the Paystack transaction reference. |
| 4 | Exactly-once product order fulfilment | PASS | One order, one payment, and one active product entitlement exist for the transaction. |
| 5 | Reader product-order history | PASS | Reader orders API returns the successful order with amount, status, and digital delivery URL. |
| 6 | Product payment-return page | PASS | Verify endpoint returns `successful` with the order; frontend route exists and logs show successful verification. |
| 7 | Studio finance and transaction records | PASS | Finance summary includes the KES 450.00 product payment; creator transaction list includes the payment. |
| 8 | Duplicate webhook protection | PASS | Idempotent handling keeps one order, one payment, and one entitlement; focused concurrency tests passed. |
| 9 | Paystack Test Mode webhook URL registration | BLOCKED | Registration cannot be inspected from this environment; user confirmed it is set. |
| 10 | Visual verification of product return page | PASS | Desktop and mobile screenshots show "Your order is confirmed", product name, amount, and digital product button; no console or network errors. |

## Environment used

- Isolated Django: `127.0.0.1:8001`, settings `config.task41_postgres_settings`.
- Isolated database: PostgreSQL `creator_task41` on `127.0.0.1:55432`.
- Relay: `127.0.0.1:8787`, forwarding only `POST /api/v1/payments/webhook/`.
- Tunnel: `https://unnecessary-adjust-sole-princeton.trycloudflare.com`.
- Public webhook URL: `https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`.
- Frontend: `http://localhost:5174`.
- Paystack keys: test mode prefixes confirmed (`pk_test_`, `sk_test_`); no secret values printed or stored in this report.

## Test transaction

- Product: Task 42 Digital Guide (product id 2, digital, delivery URL `https://example.test/downloads/task42-guide`).
- Price: KES 450.00, quantity 1.
- Reader: `reader@example.com` (reader id 2).
- Payment reference: `PRD-20261217101430-0c5c850d8143b936`.
- Paystack checkout reference returned to browser: `PRD-20261217101430-0c5c850d8143b936`.
- Checkout request sent only `product_id` and `quantity`; amount was set by the server.
- Payment receipt received in Paystack TEST MODE for KES 450.00.

## 1. Actual Paystack webhook delivery

Result: PASS.

Evidence:

- Django request log shows `POST /api/v1/payments/webhook/` returned HTTP 200 at `2026-12-17 13:19:32`.
- The payment's `confirmed_at` is `2026-12-17 10:19:32.364255+00:00`, matching the webhook time.
- The order's `purchased_at` is the same timestamp.
- No manual webhook simulation was used for this verification.

## 2. HMAC-SHA512 signature validation

Result: PASS.

Evidence:

- The real Paystack webhook was accepted with HTTP 200, so its `X-Paystack-Signature` matched the server-side HMAC-SHA512 digest.
- A test request to the same endpoint with an invalid signature returned HTTP 401 with `{"detail": "Webhook signature is invalid."}`.
- Signature verification is constant-time and runs before JSON parsing and database access.
- Focused tests passed: `PaystackWebhookSignatureTests` and `PaystackWebhookEndpointTests`.

## 3. Transaction status and reference matching

Result: PASS.

Evidence:

- Payment transaction id 12:
  - status: `SUCCESSFUL`
  - internal reference: `PRD-20261217101430-0c5c850d8143b936`
  - external reference: `PRD-20261217101430-0c5c850d8143b936`
  - amount: `450.00 KES`
  - provider fees: `13.05 KES`
  - confirmed at: `2026-12-17 10:19:32.364255+00:00`
- Product order id 6:
  - status: `SUCCESSFUL`
  - transaction reference: `PRD-20261217101430-0c5c850d8143b936`
  - amount: `450.00 KES`
  - purchased at: `2026-12-17 10:19:32.364255+00:00`
- The internal reference, external reference, and Paystack transaction reference all match.

## 4. Exactly-once product order fulfilment

Result: PASS.

Evidence:

- Product orders with this reference: 1.
- Payment transactions with this internal reference: 1.
- Payment transactions with this external reference: 1.
- Active product entitlements for reader 2 / product 2: 1.
- Order status is `SUCCESSFUL` and is not duplicated.
- No duplicate stock decrement applies because the product is digital.

## 5. Reader product-order history

Result: PASS.

Evidence:

- `GET /api/v1/products/me/orders/` as `reader@example.com` returned HTTP 200.
- The successful order appears in the list:
  - id 6
  - product slug `task42-digital-guide`
  - product name `Task 42 Digital Guide`
  - product type `DIGITAL`
  - quantity 1
  - amount `450.00 KES`
  - status `SUCCESSFUL`
  - transaction reference `PRD-20261217101430-0c5c850d8143b936`
  - digital delivery URL `https://example.test/downloads/task42-guide`
  - payment fees `13.05`
  - purchased at `2026-12-17T10:19:32.364255Z`

## 6. Product payment-return page

Result: PASS.

Evidence:

- Frontend route `/product-payment/return` is implemented in `frontend/src/App.tsx` and uses `CommercePaymentReturnPage`.
- `POST /api/v1/payments/product/verify/` with the transaction reference returned HTTP 200:
  - status: `successful`
  - order id 6
  - product slug `task42-digital-guide`
  - product name `Task 42 Digital Guide`
  - product type `DIGITAL`
  - amount `450.00 KES`
  - digital delivery URL `https://example.test/downloads/task42-guide`
- Django log shows the browser called `POST /api/v1/payments/product/verify/` and received HTTP 200 immediately after the webhook, which is the return page's verification call.

## 7. Studio finance and transaction records

Result: PASS.

Evidence:

- Studio finance summary returned HTTP 200 for an authorised manager.
- Products category includes the payment:
  - gross `1700.00 KES` across 2 successful product payments
  - fees `13.42 KES`
  - net `1686.58 KES`
  - The Task 43 payment contributes `450.00 KES` gross and `13.05 KES` fees.
- Creator transaction list returned HTTP 200 and includes transaction id 12:
  - type `PRODUCT_PURCHASE`
  - status `SUCCESSFUL`
  - internal reference `PRD-20261217101430-0c5c850d8143b936`
  - external reference `PRD-20261217101430-0c5c850d8143b936`
  - amount `450.00 KES`
  - confirmed at `2026-12-17T10:19:32.364255Z`
  - reader `reader@example.com` (Task 42 Reader)

## 8. Duplicate webhook protection

Result: PASS.

Evidence:

- After the single real Paystack delivery, the database contains one order, one payment, and one active entitlement for this transaction.
- The webhook handler is idempotent: a repeated `charge.success` for an already successful payment does not create another order, payment, or entitlement.
- Focused tests passed:
  - `test_product_webhook_activates_once` in `test_commerce_payments.py`
  - `ConcurrentWebhookAndBrowserProcessingTests` in `test_payment_webhooks.py`
  - Product and ticket duplicate-webhook tests in `verify_task41_postgres.py`
- No duplicate fulfilment was observed in the isolated database.

## 9. Paystack Test Mode webhook URL registration

Result: BLOCKED.

The exact URL registered in Paystack Test Mode cannot be inspected from this environment. The user confirmed it is set. The public endpoint was verified reachable through the tunnel and returned the expected responses.

Required URL:

`https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`

## 10. Visual verification of product payment-return page

Result: PASS.

Evidence:

- Desktop viewport `1440x900`: the page shows `PAYMENT CONFIRMED`, `Your order is confirmed.`, `Task 42 Digital Guide · 1 × KES 450.00`, an `Open your digital product` button, and a `View your product orders` link.
- Mobile viewport `390x844`: the same success content renders in a single column without horizontal page overflow.
- Browser console: no application errors; only Vite connection messages and a React DevTools information message.
- Network: `POST /api/v1/payments/product/verify/` returned HTTP 200; other requests returned 200/304.
- Screenshots saved to `.tmp-task43/product-return-desktop.png` and `.tmp-task43/product-return-mobile.png`.

## Completion

Task 43 is complete. All automated, API, database, and visual checks for the controlled Paystack product payment passed except the Paystack Dashboard URL registration, which remains blocked for inspection from this environment.


Focused backend checks:

- Command: `manage.py test apps.memberships.test_payment_webhooks.PaystackWebhookSignatureTests apps.memberships.test_payment_webhooks.PaystackWebhookEndpointTests apps.memberships.test_payment_webhooks.ConcurrentWebhookAndBrowserProcessingTests apps.memberships.test_commerce_payments.CommercePaymentTests.test_product_webhook_activates_once --settings=config.test_settings`
- Result: 22 tests passed, 1 skipped.

No Supabase writes or migrations were performed. No commit or push was made. Working tree remains uncommitted.
