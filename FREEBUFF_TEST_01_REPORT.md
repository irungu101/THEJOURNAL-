# TEST 01 — PROJECT UNDERSTANDING REPORT

Project: Integrated Digital Publishing, Creator Management and Monetisation Platform
Directory: `C:\Users\irung\creator-platform`
Date: 2026-12-16
Mode: Inspection only (plus this report file)

---

## 1. Project understanding

### 1.1 What is the platform designed to do?
It is a **single-creator publication platform** (not multi-tenant SaaS). One publication owner and optional trusted publication managers publish articles, run a reader community (comments), manage newsletter subscribers and campaigns, create promotions for books/products/events, and sell **memberships** and **individual article purchases** through Paystack. Readers register with email and password and read free, registered, metered, member-only, or paid articles.

### 1.2 How does a reader register and log in?
- Frontend route `/register` (`ReaderAuthPage`) and `/login` call `authApi.register()` / `authApi.login()`, which first fetch `GET /api/v1/auth/csrf/` and then `POST /api/v1/auth/register/` or `/auth/login/` with `X-CSRFToken`, using `credentials: 'include'`.
- Backend `RegistrationView` creates a `User` with `role=READER` (role is hard-coded; client role fields ignored), validates the password with Django validators, starts a Django session, and returns the profile. `LoginView` authenticates by email and starts a session (`remember_me=false` sets session expiry to browser close). Throttled at 10/hour.
- Session is a server-set `HttpOnly` `sessionid` cookie; CSRF cookie is readable by JS. No tokens are stored in browser storage.
- Password reset: `POST /api/v1/auth/password-reset/` and `/confirm/` exist on the backend and are wired in `ForgotPasswordPage`/`AccountActionPage`. (Note: `docs/backend-foundation.md` still says password recovery is "informational" — documentation drift.)

### 1.3 How is a reader different from a publication manager?
- **Role** (`User.role`) is one of `READER`, `CREATOR`, `ADMIN`. Only `READER` accounts can purchase memberships/articles (`IsReaderAccount` in payment views) and post comments (`IsReaderOrReadOnly`). Only `CREATOR`/`ADMIN` can be managers.
- **Studio access is not granted by role alone.** It requires an active `PublicationManager` record (`is_publication_manager()`), or Django superuser status. An active primary owner (`is_primary_owner=True`) has extra rights: grant/revoke secondary managers, initiate ownership transfer. `ADMIN`/`CREATOR` without a `PublicationManager` row cannot access Studio endpoints.
- Frontend: `RequireStudioManager` checks `user.isPublicationManager === true` (from `/auth/me/`). This is a UX guard only; the API enforces permissions.

### 1.4 How does an article become published?
- Studio (`/studio/articles/new`, `/studio/articles/:id/edit`) calls `POST/PATCH /api/v1/creator/articles/` (`IsCreatorOrAdmin` = active publication manager).
- `ArticleCreateSerializer`/`ArticleUpdateSerializer` validate: published/scheduled articles need non-empty `content`; scheduled needs future `scheduled_at`; non-FREE access needs `preview_boundary`; paid access types (`METERED_PREVIEW`, `ONE_TIME_PURCHASE`, `MEMBER_OR_PURCHASE`) need a price in a Paystack-supported currency above minimum.
- Publishing sets `status=PUBLISHED` and `published_at=now()` in `Article.save()` (or serializer update). Unpublishing clears `published_at`.
- **Scheduled** articles set `status=SCHEDULED`; they become public only when `python manage.py publish_scheduled_articles` runs. No scheduler is configured in the repo.
- Public visibility: `Article.objects.publicly_accessible()` = published with `published_at <= now`. Content is filtered by `get_visible_content(user)` (preview up to `preview_boundary`, full for entitled users or managers/author).

### 1.5 How are premium articles purchased?
- Reader clicks "Purchase article" on `ArticleAccessPanel` → `POST /api/v1/payments/article/initialize/` with `{article_id}`.
- Backend (`IsReaderAccount`): `create_pending_article_purchase_payment()` locks the article, checks it is published and purchasable, checks the reader does not already have access or a pending purchase, reads price/currency from the DB, creates a pending `ArticlePurchase` + `PaymentTransaction` (`ART-...` internal reference), calls Paystack initialize with callback `FRONTEND_URL/article-payment/return`, stores `external_reference`.
- Browser redirects to `https://checkout.paystack.com/...` (URL validated on both sides).
- On return, `/article-payment/return` validates the reference format, then `POST /api/v1/payments/article/verify/`. Backend calls Paystack verify, checks status `success`, reference, amount (subunits), currency, customer email, confirms the transaction and activates the `ArticlePurchase` and an `Entitlement` atomically.
- Signed `charge.success` webhook at `/api/v1/payments/webhook/` runs the same service. Replays are idempotent.

### 1.6 How are membership payments verified?
- `/membership` shows active plans from `GET /api/v1/memberships/plans/`. Reader logs in and clicks "Continue to payment" → `POST /api/v1/payments/membership/initialize/` with `{plan_id}`.
- Backend validates plan/price/currency/Paystack keys, creates a pending `PaymentTransaction` (`MEM-...`), initializes Paystack with callback `FRONTEND_URL/membership/payment/return`.
- Return page `/membership/payment/return` sends the reference to `POST /api/v1/payments/verify/`. Backend (`MembershipPaymentVerifyView`) calls Paystack Verify API directly, validates status/reference/amount/currency/customer email, confirms the transaction in a lock, activates/renews a `Membership` for 30 days (monthly) or 365 days (annual), and syncs an `Entitlement`.
- Webhook `POST /api/v1/payments/webhook/` verifies signature (`Paystack-Signature` timestamped HMAC-SHA512 with `whsec_` secret + previous-secret rotation, 300s tolerance; deprecated `X-Paystack-Signature` fallback), accepts only `charge.success`, independently re-verifies with Paystack, then runs the same locked service. Unknown refs/events are acknowledged and ignored. Recurring billing is NOT implemented; plans are one-time purchases of a period.

### 1.7 What prevents an ordinary reader from accessing Studio?
- Frontend: `/studio` routes are wrapped in `RequireStudioManager`; a logged-in user without `isPublicationManager` is redirected to `/`. Unauthenticated users go to `/login`.
- Backend (real enforcement): every `/api/v1/studio/*` view uses `IsPublicationManager` → active `PublicationManager` or superuser. Creator article endpoints use `IsCreatorOrAdmin` (= same check). Promotions use `IsPromotionManager` (= same). Membership creator endpoints use `IsPublicationManager`. A `CREATOR`/`ADMIN` user without an active `PublicationManager` record gets 403. A `READER` can never have an active manager record (model validation).
- `/studio/articles/new` etc. are under the same guard.

### 1.8 Which Studio modules are complete, partial or missing?
See Section 5.

### 1.9 Five highest-priority unfinished tasks
See Section 7.

### 1.10 What risks could break the application if changed carelessly?
See Section 7 and Section 3/4 notes. Key ones: payment confirmation pipeline, Paystack signature verification, `PublicationManager` invariants, session/CSRF setup, `Article.save()`/`PaymentTransaction.save()` side effects, `Entitlement` sync, migration state.

---

## 2. Architecture discovered

### Frontend (`frontend/`, React 19 + TypeScript + Vite 8 + React Query)
- `src/main.tsx` → `App.tsx` (React Router 7 `BrowserRouter`) inside `QueryClientProvider`.
- Routing: public site under `SiteLayout`; authenticated reader routes `/account`, `/membership/payment/return`, `/article-payment/return` under `RequireAuth`; `/studio/*` under `RequireStudioManager` + `StudioLayout`.
- Feature folders: `features/auth` (context, guards, API client with CSRF helper), `features/articles` (API, queries, access UI, editor), `features/memberships` (API, queries, Paystack URL validation, return reference parsing), `features/newsletter`, `features/promotions`, `features/studio` (typed API client for dashboard/readers/community/newsletter).
- API layer: `apiClient.ts` uses `fetch` with `credentials: 'include'`; state-changing calls fetch `/auth/csrf/` then send `X-CSRFToken`. Base URL `/api/v1`, Vite dev proxy to `127.0.0.1:8000`.
- Tests: Vitest + Testing Library + jsdom in `src/**/*.test.ts(x)`, setup in `src/test/setup.ts`.
- Pages: Home, Articles, Article detail, Offers, About, Community, Membership, Login/Register, ForgotPassword, Account actions (reset/setup), Newsletter actions, Reader account, payment return pages, Studio pages (Dashboard, Articles list/form, Memberships, Transactions, Readers list/detail, Community, Newsletter, Promotions, Section placeholder).

### Backend (`backend/`, Django 5.2 + DRF 3.18 + psycopg 3 + Supabase Postgres)
- `config/settings.py`: strict env validation (SECRET_KEY, DATABASE_URL with TLS `sslmode`, ALLOWED_HOSTS, FRONTEND_URL/HTTPS, Paystack callback URL match). DRF default auth `SessionAuthentication`, default permission `IsAuthenticated`. Scoped throttles. CORS/CSRF restricted to `FRONTEND_URL` (plus loopback alias in DEBUG). Secure cookies when `DEBUG=False`.
- URL map:
  - `/admin/`
  - `/api/v1/auth/` → accounts
  - `/api/v1/newsletter/` → studio newsletter public endpoints
  - `/api/v1/payments/` → paystack init/verify/webhook
  - `/api/v1/memberships/` → plans + reader `me/` + creator endpoints
  - `/api/v1/promotions/` → public + creator + click redirect
  - `/api/v1/studio/` → dashboard, readers, community moderation, newsletter ops, drafts
  - `/api/v1/` → categories, tags, articles, comments, creator articles
  - `/api/health/` → DB health check
- Apps: `accounts` (custom `User`, `CreatorProfile`, `PublicationManager`, `AccountActionToken`, `PublicationManagerAuditLog`), `articles` (`Category`, `Tag`, `Article`, `ArticleComment`), `memberships` (`MembershipPlan`, `Membership`, `ArticlePurchase`, `PaymentTransaction`, `Entitlement`), `promotions` (`Promotion`), `studio` (newsletter draft/subscriber/token/campaign/delivery), `core` (health).
- Migrations checked in for all apps. `studio` has only newsletter models (no events/products/sponsorships/analytics/settings models).
- Test settings (`config/test_settings.py`) use in-memory SQLite, MD5 password hasher, locmem email.

### Data model highlights
- Single creator: `CreatorProfile.is_publication_owner` unique; `PublicationManager.is_primary_owner` unique partial constraint; only one primary owner; primary owner must be `CREATOR` and active.
- Entitlements unify access: `Entitlement` linked to `Membership` or `ArticlePurchase`; `is_active_at()` re-checks source state and dates.
- Payments use `PaymentTransaction` with `internal_reference` = Paystack reference; unique `external_reference`; amount/currency/type/relations stored server-side.

---

## 3. Authentication and permission flow

- Registration (always READER), login, logout, `/me/` (AllowAny but returns 401 when anonymous), CSRF bootstrap. All POSTs CSRF-protected (`csrf_protect` decorators + DRF SessionAuthentication for others).
- Throttling scopes: login/registration/sensitive/invitation/password-reset/newsletter.
- Owner bootstrap: Django superuser invites via `invite_primary_owner` management command (or `POST /auth/owner-invitations/` superuser-only), single-use hashed token with expiry, email link to `/setup-account#purpose=owner&token=...`; redemption creates CREATOR user + primary `PublicationManager` + audit log.
- Secondary manager: superuser provisions via `provision_publication_manager` command; new account created inactive with unusable password, redeemed via `/manager-invitations/redeem/` to set password and activate + grant manager. Existing active creator/admin can be granted by owner/superuser via `/auth/managers/`.
- Manager listing: any active manager. Grant/revoke: primary owner or superuser. Self-revoke: a secondary manager may PATCH `{is_active: false}` on their own row. Ownership transfer: primary owner (or superuser recovery endpoint) to an active CREATOR manager. Audit log records owner invitation/bootstrap/transfer/recovery and manager activate/revoke.
- User.save() blocks deactivation of an account with active manager access and changing a primary owner's role away from CREATOR. PublicationManager.save()/delete() block deleting audit history and direct primary-owner changes.
- Frontend guards: `RequireAuth` (redirects to login with return path), `RequireStudioManager` (401/unauth → login; non-manager → `/`). Backend permissions are the real boundary (see 1.7).

---

## 4. Payment and membership flow

- Paystack client `apps/memberships/paystack.py`: validates key mode match (`pk_test/sk_test` or live), `api.paystack.co` HTTPS only, no redirects, response size/timeout limits, authorization URL host check `checkout.paystack.com`, amount → subunits with per-currency minimums (NGN/USD/GHS/ZAR/KES/XOF), reference regex.
- Services (`services.py`): all confirmation/activation/refund/entitlement sync inside `transaction.atomic()` with `select_for_update()`. Validates stored amount/currency/type/relation against verified provider data before marking `SUCCESSFUL`. Membership activation enforces period length bounds. Article purchase activation creates/updates `ArticlePurchase` + `Entitlement`. Refund paths update purchase/entitlement/transaction. Idempotent on repeated verify/webhook.
- Webhook: `csrf_exempt`, POST-only, JSON content type, size limits (1 MB), signature verification before JSON parse.
- Reader read-only endpoints under `/api/v1/memberships/me/{memberships,purchases,transactions,entitlements}/` return only the caller's records. Frontend `/account` displays them.
- Paystack tests mock the provider. No live transactions executed.

---

## 5. Studio feature completion assessment

| Module | Status | Evidence |
| --- | --- | --- |
| Overview / Dashboard | Complete | `StudioDashboardView` + `StudioDashboardPage` (counts, MTD revenue by currency, recent readers/transactions/community). |
| Articles list + create/edit | Complete | Full CRUD, status actions (publish/schedule/archive/restore/delete), filters, pricing, preview boundary, cover image library/hosted URL, tags, categories. |
| Memberships (plans + members) | Complete | Plan CRUD (soft-deactivate), creator memberships list, reader detail histories. |
| Transactions | Complete | Creator transactions list (`CreatorPaymentTransactionListView`) + `StudioTransactionsPage`. No refund/cancel action UI or API for managers (Paystack refunds are service-only, not exposed). |
| Readers | Complete | List/search/filter + detail with memberships, purchases, transactions, entitlements. |
| Community moderation | Complete | Comment list/filter/search + moderate (publish/hide with note). |
| Newsletter | Complete (synchronous) | Drafts, subscribers list/add/remove/export CSV, campaign send with per-recipient delivery records. No async queue, bounce handling, or resend. |
| Promotions | Complete | Creator CRUD via API + `StudioPromotionsPage`; public placement endpoints and click tracking. |
| Events | Missing | Route renders `StudioSectionPage` "coming soon"; no models/API. |
| Products | Missing | Same placeholder; no models/API. |
| Sponsorships | Missing | Same placeholder; no models/API. |
| Analytics | Missing | Same placeholder; no models/API. |
| Publication Settings (profile/site settings) | Missing | Same placeholder; `CreatorProfile` model exists but no API/UI. |
| Account management UI (managers/ownership) | Partial | Backend API + commands exist; no frontend UI for inviting managers, transfer, or revoking. |

---

## 6. Tests discovered and actual results

### Frontend tests (Vitest)
Command run: `cd frontend && npm.cmd run test`
Result: **FAILED, exit code 1**
- Test files: 20 passed, 1 failed (21 total). Tests: 86 passed.
- Failure: `src/components/common/RouteScrollManager.test.tsx` — suite failed at import/render with
  `TypeError: Cannot read properties of null (reading 'useRef')` and `Invalid hook call` warning, pointing to `RouteScrollManager.tsx:14` (`useRef` called while React dispatcher null). This indicates a React/renderer mismatch or duplicate React copy in the test environment (not a product-code assertion failure). Not fixed (inspection only).

Test files present: `RouteScrollManager.test.tsx`, `AuthGuards.test.tsx`, `AuthContext.test.tsx`, `QalaDeskWidget.test.tsx`, `SiteHeader.test.tsx`, `NewsletterForm.test.tsx`, `ArticleConversation.test.tsx`, `ArticleAccessPanel.test.tsx`, `ArticleDetailPage.test.tsx`, `articleApi.test.ts`, `AccountActionPage.test.tsx`, `ArticlePaymentReturnPage.test.tsx`, `MembershipPage.test.tsx`, `MembershipPaymentReturnPage.test.tsx`, `ReaderAccountPage.test.tsx`, `ReaderAuthPage.test.tsx`, `NewsletterActionPage.test.tsx`, `StudioArticleFormPage.test.tsx`, `StudioNewsletterPage.test.tsx`, `StudioOperationsPages.test.tsx`, `queryClient.test.ts`.

### Backend tests (Django `manage.py test` with `config.test_settings` — in-memory SQLite)
Command run: `cd backend && .venv/Scripts/python.exe manage.py test apps.accounts apps.core apps.articles apps.memberships apps.promotions apps.studio --settings=config.test_settings`
Result: **PASSED, exit code 0**
- `Ran 261 tests in 6.403s` — `OK (skipped=3)`. 3 skips are the PostgreSQL row-lock concurrency tests that skip on SQLite (per docs).
- Test files: `apps/accounts/tests.py` (46), `apps/articles/tests.py` (96), `apps/articles/tests_scheduling.py` (1), `apps/memberships/tests.py` (27), `test_payments.py` (21), `test_payment_verification.py` (25), `test_payment_webhooks.py` (24), `apps/promotions/tests.py` (10), `apps/studio/tests.py` (9), `apps/core/tests.py` (2).

No lint, build, or server start was run (not required and servers must not be touched).

---

## 7. Five highest-priority recommendations (and risks)

1. **Fix the failing frontend test suite (`RouteScrollManager.test.tsx`, invalid hook call).** A duplicate/mismatched React install or test config issue causes one suite to fail before running. Verify dependency dedupe / Vitest setup before adding UI work so regressions are visible.
2. **Configure scheduled publishing and operational jobs.** `publish_scheduled_articles` only runs manually; without a production scheduler/cron, scheduled articles never go public. Also create the DB throttle cache table in production (`createcachetable creator_platform_throttle_cache`) and verify SMTP/Paystack env in deployment.
3. **Complete or explicitly defer the placeholder Studio modules** (Events, Products, Sponsorships, Analytics, Publication Settings) and add a frontend UI for manager/ownership management that already exists in the backend. Avoid leaving navigation entries that lead to "Coming soon".
4. **Reduce duplicated payment verification logic and side effects.** `MembershipPaymentVerifyView` and `ArticlePurchasePaymentVerifyView` duplicate large state machines; `PaymentTransaction.save()` and `Membership.save()`/`ArticlePurchase.save()` trigger activation/refund/entitlement side effects, which makes any careless change dangerous. Consolidate shared logic and keep side effects in services.
5. **Address remaining product/security gaps:** recurring billing/cancellation and manager-initiated refunds are not implemented; newsletter sending is synchronous with no retries/bounce handling; article search queries JSON `content` (`content__icontains`) which can leak paywalled words; docs are stale (password reset described as informational); cover uploads need external storage if wanted.

**Risks if changed carelessly:**
- Payment/service state machine: `select_for_update` locking, idempotency, amount/currency/email checks, webhook signature verification, and Paystack callbacks are tightly coupled to security invariants. Breaking any of these can grant free access or lose payments.
- `PublicationManager` / `CreatorProfile` constraints and `User.save()`/`PublicationManager.save()` guards preserve single-owner invariants. Direct DB/save changes can break owner bootstrap or lock out Studio.
- Django settings are fail-fast on secrets/URLs/TLS; changing env handling or CSRF/CORS/cookie flags can break login or expose sessions.
- Migrations are the source of truth for the shared Supabase DB; model changes without correctly reviewed migrations (or applied migrations) will break production.
- Frontend/backend field-name mapping (`apiClient`, `articleApi`, `studioApi`, types) is strict; renaming serializer fields breaks the UI quietly.
- Existing tests are comprehensive on backend (261); changing payment/article/permission code without re-running them risks regressions.

---

## 8. Files and directories inspected

- Root: directory listing; `OPENROUTER_TEST_REPORT.md`, `TEST_02_FRONTEND_IMPROVEMENT.md`.
- Docs: `docs/article-publishing.md`, `docs/backend-foundation.md`, `docs/manager-access.md`, `docs/newsletter.md`.
- Backend config: `config/urls.py`, `config/settings.py`, `config/test_settings.py`, `requirements.txt`; file lists for all apps, migrations, management commands.
- Backend `accounts`: `models.py`, `permissions.py`, `urls.py`, `views.py`, `serializers.py`, `services.py`, `onboarding.py`.
- Backend `articles`: `models.py`, `permissions.py`, `urls.py`, `views.py`, `serializers.py`.
- Backend `memberships`: `models.py`, `paystack.py`, `services.py`, `views.py`, `payment_views.py`, `payment_urls.py`, `urls.py`, `permissions.py`.
- Backend `promotions`: `models.py`, `views.py`, `urls.py`, `permissions.py`.
- Backend `studio`: `models.py`, `urls.py`, `views.py`, `serializers.py`, `newsletter.py`, `newsletter_urls.py`, `newsletter_views.py`.
- Backend `core`: `views.py`, `urls.py`.
- Frontend: `package.json`, `vite.config.ts`, `App.tsx`, `main.tsx`; `features/auth/*` (AuthContext, apiClient, authApi, RequireAuth, RequireStudioManager); `features/articles/access.ts`, `articleApi.ts`, `components/ArticleAccessPanel.tsx`; `features/memberships/paystackCheckout.ts`, `paymentReturn.ts`; `layouts/StudioLayout.tsx`; pages `StudioDashboardPage.tsx`, `StudioSectionPage.tsx`, `StudioArticlesPage.tsx`, `StudioArticleFormPage.tsx` (partial), `MembershipPage.tsx`, `MembershipPaymentReturnPage.tsx`, `ArticlePaymentReturnPage.tsx`; `features/studio/studioApi.ts`; test file inventory (`frontend/src/**/*.test.ts(x)`).

---

## 9. Commands executed and actual outcomes

| Command | Outcome |
| --- | --- |
| File inspection via read/list/search tools (no shell) | Listed root, `frontend/src` (121 files), `backend/**/*.py` (99 files), `docs` (4 files); read the files listed in Section 8. |
| `ls backend/.venv/Scripts/python.exe` | Found (`backend/.venv/Scripts/python.exe`). |
| `cd frontend && npm.cmd run test` | Exit code 1: 86 tests passed across 20 files; `RouteScrollManager.test.tsx` failed with `TypeError: Cannot read properties of null (reading 'useRef')` / invalid hook call. |
| `cd backend && .venv/Scripts/python.exe manage.py test apps.accounts apps.core apps.articles apps.memberships apps.promotions apps.studio --settings=config.test_settings` | Exit code 0: 261 tests ran, OK (3 skipped). |

No other shell commands were run. No servers were started or stopped. No migrations, installs, env edits, git operations, or database writes were performed.

---

## 10. Confirmation

Confirmed: No source files, database records, migrations, environment files, or configuration files were modified. No packages were installed. No git commits/pushes occurred. The only file created is this report: `FREEBUFF_TEST_01_REPORT.md`.
