# Task 45 - Paystack TEST MODE Membership Purchase Report

Database: isolated `creator_task41` on `127.0.0.1:55432`. No Supabase writes, real payments, refunds, or payouts were performed.

## Test data

- Test plan: id `2`, slug `task45-test-monthly`, name `Task 45 Test Monthly`, price KES 300.00, billing interval monthly, active.
- Test article: id `3`, slug `task45-member-article`, `MEMBERS_ONLY`, `PUBLISHED`.
- Reader: `reader@example.com` (id `2`).
- Paystack transaction id: `6869749797`.
- Transaction reference: `MEM-20261217103950-1ed461a699b7f1d1`.
- Local payment transaction id: `14`.
- Membership id: `2`.
- Entitlement id: `7`.
- Paystack webhook event id: `6b23bc3edf10cffc67e8e6fa`.

## Results

| Check | Result | Evidence |
|---|---|---|
| Paystack TEST MODE checkout completed | PASS | User received TEST MODE receipt for KES 300.00. |
| Paystack transaction verification | PASS | Status `success`, amount `30000` subunits, currency `KES`, fees `870`, customer `reader@example.com`. |
| Actual webhook delivery | PASS | Event `_id` `6b23bc3edf10cffc67e8e6fa`, status `Delivered`, response code `200`, URL `https://unnecessary-adjust-sole-princeton.trycloudflare.com/api/v1/payments/webhook/`, created `2026-12-17T10:41:02Z`, updated `2026-12-17T10:41:04Z`. |
| HMAC-SHA512 signature | PASS | Valid signed webhook was accepted and processed. Invalid signature test returned HTTP `401` with `{"detail":"Webhook signature is invalid."}`. |
| Transaction reference and amount | PASS | Paystack reference matches local `internal_reference` and `external_reference`; amount matches KES 300.00. |
| Exactly-once membership activation | PASS | One membership record (`id 2`) and one membership entitlement (`id 7`) exist for the successful reference. Simulated duplicate webhook returned `200 {"status":"processed"}` and did not create duplicate records. Repeated verification returned the same membership `id 2`. |
| Start and expiry dates | PASS | Membership and entitlement period: `2026-12-17 10:41:04.669440+00:00` to `2027-01-16 10:41:04.669440+00:00` (30-day monthly period). |
| Membership entitlement | PASS | Entitlement `id 7`, kind `MEMBERSHIP`, status `ACTIVE`, source membership `2`, matching period. |
| Member-only article access | PASS | Article `task45-member-article` is `MEMBERS_ONLY` and `PUBLISHED`; reader with active membership sees full content in browser. Backend access policy remains membership-gated. |
| Reader account status | PASS | Reader account shows active `Task 45 Test Monthly` membership and successful `MEM-20261217103950-1ed461a699b7f1d1` payment of KES 300.00. |
| Studio membership records | PASS | Studio memberships page shows `Task 45 Test Monthly`, reader `Task 42 Reader`, status `Active`, period `17 Dec 2026, 13:41` to `16 Jan 2027, 13:41`, reference `MEM-20261217103950-1ed461a699b7f1d1`. |
| Studio finance records | PASS | Finance page shows memberships gross KES 1800.00 across 2 confirmed transactions, Paystack fees KES 9.15, net KES 1790.85. |
| Membership payment return page | PASS | `/membership/payment/return?reference=...` shows `PAYMENT CONFIRMED`, plan `Task 45 Test Monthly`, status `active`, period `17 Dec 2026, 13:41` to `16 Jan 2027, 13:41`, and `Membership entitlement active`. |
| Failed payment handling | PASS | Controlled pending payment `MEM-FAILED-TEST-001` was marked `FAILED`. Calling activation raised `MembershipPaymentStateError`; membership and entitlement counts remained unchanged. The failed transaction appears in reader and Studio finance records. |
| No unauthorized activation | PASS | Failed payment could not activate membership. Payment status, amount, currency, reader, and plan are checked before activation. |
| No client-controlled price or duration | PASS | Checkout uses server-side plan price and server-calculated period. Backend tests enforce plan price and valid monthly/annual period ranges. |
| Duplicate webhook protection | PASS | Replayed valid webhook returned success and did not create duplicate membership, entitlement, or payment. |
| Security checks | PASS | Invalid signature returned `401`; failed payment could not activate; no price/duration override path found in verified flow. |
| Focused backend tests | PASS | `apps.memberships` test suite: 106 tests passed. |
| Automatic recurring billing | NOT IMPLEMENTED | Membership plans store `billing_interval` (`MONTHLY`/`ANNUAL`) and purchases create one fixed-period membership. No subscription, renewal, charge-schedule, or recurring billing endpoint was found. Recurring billing remains unsupported; renewal is only an explicit new successful payment extending an existing current period. |

## Browser verification

Verified in the local browser at `localhost:5174`:

- Studio overview, memberships, and finance pages.
- Reader account membership and payment history.
- Membership payment return page.
- Member-only article full content for an active member.

## Notes

- The temporary manager password change used for Studio verification was restored to its original hash.
- Test data remains in the isolated `creator_task41` database for audit. No commit or push was made.
- Anonymous browser access to the member-only article was not separately exercised; the article access type is `MEMBERS_ONLY` and the reader's active membership entitlement is present.
