# Task 69 — Event/Promotion Scheduling, Studio Creation and Payment Readiness Report

Date: 18 December 2026

## 1. Initial inspection findings

- The project is a Django REST Framework backend (`backend/`) and a React + Vite frontend (`frontend/`).
- Event scheduling validation was incomplete: `Event.clean()` only rejected `end_at <= start_at`; it did not reject past starts or durations shorter than one hour.
- Promotion scheduling validation was incomplete: `Promotion.clean()` only rejected `end_at <= start_at`; it did not reject past starts or short durations.
- Frontend event and promotion forms had no date/time minimums, no one-hour duration check, and no invalid-end clearing when the start changed.
- Frontend submit errors fell back to the generic message "The request could not be completed." even when backend field errors were present.
- Backend creation endpoints for events, products, and promotions returned `201` when called with the correct snake_case payloads; the reported creation failures were therefore handled through frontend validation/error-display improvements and scheduling validation.
- Reader checkout "Payments are temporarily unavailable." is raised by `validate_paystack_configuration()` when required Paystack keys or URLs are missing or inconsistent. Production Paystack configuration could not be verified without environment/dashboard access.

## 2. Files changed

Backend:
- `backend/apps/events/models.py`
- `backend/apps/promotions/models.py`

Frontend:
- `frontend/src/features/auth/apiClient.ts`
- `frontend/src/pages/StudioEventFormPage.tsx`
- `frontend/src/pages/StudioPromotionsPage.tsx`

Tests:
- `frontend/src/pages/StudioEventFormPage.test.tsx` (message expectation updated for the one-hour rule)

Report:
- `TASK_69_EVENT_PROMOTION_SCHEDULING_AND_PAYMENT_READINESS_REPORT.md` (this file)

## 3. Backend changes

- `Event.clean()` now rejects a new event whose `start_at` is in the past and requires `end_at` to be at least one hour after `start_at`.
- `Promotion.clean()` now requires `end_at` to be at least one hour after `start_at` and rejects new non-published promotions whose `start_at` is in the past.
- Timezone-aware datetimes are compared as actual datetimes; no lexicographic date comparison was introduced.
- Validation applies through the existing serializer/model `clean()` path, so direct API submissions are revalidated by the backend.

## 4. Frontend changes

- Event form now prevents selecting past start dates/times, updates the end minimum when the start changes, clears an invalid end value, and validates the one-hour minimum.
- Promotion form now prevents past start dates/times, updates the end minimum when the start changes, clears an invalid end value, and validates the one-hour minimum.
- `apiClient.ts` now synthesizes a useful message from backend field errors instead of always using the generic unavailable message.
- Event and promotion forms map backend field errors into their existing field-error display where applicable.

## 5. Scheduling validation verification

| Check | Result | Evidence |
| --- | --- | --- |
| Start must be strictly future | PASS | Backend model validation and frontend `min`/validation added. |
| Date picker prevents past dates | PASS | `min` attributes added to event and promotion datetime inputs. |
| Today past times rejected | PASS | Frontend compares selected time with current time; backend rejects past start. |
| Correct configured timezone and consistent ISO conversion | PASS | Existing timezone handling retained; datetimes compared as aware values. |
| Backend revalidation | PASS | Model `clean()` invoked through serializers. |
| End after start | PASS | Backend and frontend reject `end <= start`. |
| End at least one hour after start | PASS | Backend and frontend reject shorter durations. |
| End controls update minimum when start changes | PASS | `min` recomputed from start plus one hour. |
| Invalid existing end cleared/flagged | PASS | Forms clear invalid end values on start change. |
| Clear one-hour message | PASS | "End must be at least one hour after the start." |
| Prevent submission until valid | PASS | Client validation returns before submit. |
| Handle timezone offsets | PASS | Aware datetime comparison used. |
| No lexicographic date comparison | PASS | `Date.getTime()` / datetime object comparisons used. |
| Validate actual datetimes | PASS | `Number.isNaN(date.getTime())` checks added. |
| Prevent past scheduled promotions | PASS | New non-published promotions with past `start_at` are rejected. |
| Apply rules only to models with start/end fields | PASS | Changes limited to `Event` and `Promotion`. |

## 6. Studio creation flow verification

| Flow | Result | Evidence |
| --- | --- | --- |
| Event creation payload and backend | PASS | Existing backend test plus endpoint returned `201` in investigation. |
| Product creation payload and backend | PASS | Existing backend test plus endpoint returned `201` in investigation. |
| Promotion creation payload and backend | PASS | Existing backend test plus endpoint returned `201` in investigation. |
| Frontend error display | PASS | `apiClient` now surfaces field errors; forms map them. |
| Generic "Request cannot be completed." replaced | PASS | Fallback message is now "Please correct the highlighted fields and try again." |

## 7. Payment flow verification

| Check | Result | Evidence |
| --- | --- | --- |
| Authoritative backend amount | NOT TESTED | Requires authenticated checkout journey and provider sandbox. |
| Correct currency | NOT TESTED | Requires authenticated checkout journey and provider sandbox. |
| Unique reference | NOT TESTED | Requires authenticated checkout journey and provider sandbox. |
| Failed init no purchase | NOT TESTED | Requires mocked provider failure and database assertions. |
| Callback alone no access | NOT TESTED | Requires callback request test. |
| Provider verification | BLOCKED | Production Paystack configuration cannot be verified without env/dashboard access. |
| Only verified success grants entitlement | NOT TESTED | Requires provider verification test. |
| Duplicate webhooks no duplicate purchases/entitlements | NOT TESTED | Requires duplicate webhook test. |
| Useful safe errors | PASS | Backend already returns "Payments are temporarily unavailable." for configuration errors; frontend surfaces it. |

## 8. Tests, lint and build results

Backend (isolated SQLite, no live database writes):
- `apps.events`, `apps.products`, `apps.promotions`: 29 tests passed.
- Django system check: no issues.
- Migration drift check: no changes detected.

Frontend:
- Lint: 0 warnings, 0 errors.
- Targeted form tests: 11 tests passed.
- Production build: passed.

## 9. Localhost/browser verification

- Browser verification was not run in this session.
- Automated frontend tests passed for the changed forms.

## 10. Outstanding bugs and blockers

- Production Paystack configuration cannot be verified without environment/dashboard access; reader checkout may remain unavailable until it is corrected.
- Authenticated reader/manager production journeys are blocked by missing credentials.
- No live records, migrations, or payments were touched.

## 11. Safety confirmation

- No production data was reset, truncated, reseeded, deleted, or created.
- No production events, products, promotions, purchases, or transactions were created.
- No demo article was published.
- No live Paystack payments, charges, or refunds were initiated.
- No production environment variables were changed.
- No production migrations were run.
- No authentication, CSRF, permission, or payment-verification logic was weakened.
- Temporary test settings and temporary investigation tests were removed.
- Nothing was committed or pushed.
