# PROJECT MASTER REVIEW AND ROADMAP

Date: 2026-12-16
Scope: Whole-project review of the single-creator publication platform, product comparison against the uploaded pitch presentation (`creator-platform-pitch (1).pdf` / `.pptx` in `Downloads`), database and migration audit, feature matrix, security and UX review, roadmap, and one bounded build task.

Evidence labels:
- **Verified** — directly observed in source, tests, commands or the running local servers.
- **Assumption** — inferred from code/config without live confirmation.

---

## 1. Executive project assessment

The project is a single-publication, single-creator platform with a React 19 + TypeScript + Vite frontend and a Django 5.2 + DRF backend on remote Supabase PostgreSQL. It already contains a substantial, working-looking business core: session authentication, reader accounts, author/owner/manager permission model, article publishing and access control, memberships, article purchases, Paystack initialization/verification/webhooks, newsletter, promotions, reader records, comments/moderation, events and products.

The largest immediate risk is **not code quality but the live database state**. The live Supabase database is missing five checked-in migrations, and the running local backend already returns HTTP 500 on `/api/v1/articles/`, `/api/v1/events/` and `/api/v1/products/`. The verification showed the article failure is `column articles_article.price does not exist` (migration `articles.0006_article_currency_article_price` is unapplied). Therefore the public article listing and detail workflow cannot work against the configured database right now, despite passing automated tests on isolated SQLite.

The second major risk is **public-facing presentation still relying on static sample content**. Before this review, `HomePage.tsx` rendered articles from `features/articles/data.ts` instead of the backend. That has now been corrected as the bounded build task (see Section 18 and the build report). `CommunityPage.tsx` and the `ArticleParticipation` component still present sample/preview messaging even though comment APIs exist.

Strengths verified:
- Authorization for Studio is consistent: `IsPublicationManager` is used by articles, studio, memberships, promotions, events and products endpoints; owner-only operations use `IsPublicationOwnerOrSuperuser`.
- Paystack code is unusually careful: server-side price lookup, signed webhook verification, idempotent confirmation, constant-time signature comparison, strict configuration validation.
- Frontend API access is centralized in `apiClient.ts` with CSRF and error mapping; route guards are covered by tests.
- Frontend test suite and lint/build are clean.

Overall assessment: **strong core implementation, blocked go-live due to unapplied database migrations, with several unfinished Studio/public workflows and static-content leftovers.**

---

## 2. Product vision and architecture

### 2.1 Pitch reference (pages 1–8)

The uploaded presentation describes:
- **Slide 3 (curated homepage / V1 focus):** hero with latest essay, newsletter signup, featured writing, upcoming event, "Popular This Week", community highlights, support work, recent comments. Its stated V1 is: *"Publication, reading experience, accounts, newsletter, comments — nothing more, nothing less."*
- **Slide 4 (article experience):** magazine typography; free / partially-locked / premium per article; bookmark; listen/audio; reading progress; share social card.
- **Slide 5 (creator dashboard):** subscribers, monthly revenue, article views, create article/newsletter/event, manage articles/members/comments/payments, advertisements, analytics and revenue by source.
- **Slide 6 (monetisation):** premium/partial-lock articles, memberships (free/supporter/premium tiers), events & ticketing, advertising & sponsorship, M-Pesa first.
- **Slide 7 (staged architecture):** six stages — publication & audience; accounts & newsletter; membership & premium; events & tickets; advertising & sponsors; products & shop. "Where we start" is stated as publication, reading experience, accounts, newsletter, comments, publisher dashboard, premium articles, M-Pesa, analytics.
- **Slide 8:** launch in the creator's voice, Kenya-focused reading/sharing/payment.

### 2.2 Explicit scope conflict in the presentation

Page 3 limits V1 to publication, reading, accounts, newsletter and comments. Page 7 includes premium articles, M-Pesa and analytics in the "where we start" V1. These statements do not agree.

The implementation already exceeds both definitions (it includes memberships and Paystack checkout, events, products, promotions). This report does not silently resolve the conflict; Section 13 proposes a staged release that treats page 3 as the minimum public V1 and separates payments, M-Pesa, analytics and commerce into defined stages.

### 2.3 Current architecture (verified)

- Frontend: `frontend/src/App.tsx` defines all routes. Public routes are under `SiteLayout`; Studio routes are nested under `RequireStudioManager` and `StudioLayout`. Feature folders exist under `frontend/src/features/{articles,auth,events,memberships,newsletter,products,promotions,studio}`. Styling is plain CSS (`App.css`, `index.css`, page CSS files) with React Query (`lib/queryClient.ts`) and `lucide-react` icons.
- Backend: `backend/config/urls.py` mounts auth, newsletter, payments, memberships, promotions, events, products, studio and articles under `/api/v1/`, plus `/api/health/` and `/admin/`. Apps: `accounts`, `core`, `articles`, `events`, `memberships`, `products`, `promotions`, `studio`.
- One creator/publication with `PublicationManager` records; `CreatorProfile` supports publication fields but has no API/UI use yet.

---

## 3. Actual frontend architecture

Verified entry and routing:
- `frontend/src/main.tsx` mounts `<QueryClientProvider>` + `<App />`.
- `frontend/src/App.tsx`:
  - Studio: `/studio` dashboard, `/studio/articles`, `/studio/articles/new`, `/studio/articles/:id/edit`, memberships, transactions, readers `/studio/readers` and `/studio/readers/:readerId`, community, newsletter, events/new/edit, products/new/edit, promotions; placeholders for `/studio/sponsorships`, `/studio/analytics`, `/studio/settings`.
  - Public: `/`, `/articles`, `/articles/:slug`, `/events`, `/events/:slug`, `/products`, `/products/:slug`, `/offers`, `/about`, `/community`, `/membership`, `/login`, `/register`, `/forgot-password`, newsletter/action routes, `/account`, payment return routes, terms/privacy placeholders, 404.
- Auth: `AuthContext.tsx` performs a session check on mount, serializes login/register/logout mutations, clears protected query caches on user change/logout. `RequireAuth.tsx` and `RequireStudioManager.tsx` guard routes and preserve `next` return paths (`returnPath.ts`).
- API client: `features/auth/apiClient.ts` uses `fetch` with `credentials: 'include'`, fetches `/auth/csrf/` before POST/PATCH/DELETE, maps DRF field errors into `ApiError`.
- Queries: TanStack Query v5, `staleTime: 60s`, `retry: 1`, mutations not retried. Feature query files exist for articles, events, products, promotions, memberships, newsletter and studio.
- Public presentation:
  - `HomePage.tsx` now loads the lead and latest articles from `/api/v1/articles/` (changed in this review), uses API promotions for featured/card placements, and keeps static editorial hero/about/membership copy.
  - `ArticlesPage.tsx` uses API articles and categories, URL-synced search/category/page.
  - `ArticleDetailPage.tsx` uses API detail, access panel/paywall, comments (`ArticleConversation`), reading progress bar, related navigation.
  - `CommunityPage.tsx` is still a static preview using `features/articles/data.ts` and `ParticipationAction` gates.
  - `OffersPage.tsx` uses promotions API.
  - `EventsPage.tsx` / `ProductsPage.tsx` use their public APIs and have loading/error/empty states.
  - `MembershipPage.tsx` loads public plans and starts Paystack checkout for readers.
- Studio:
  - Functional pages: `StudioDashboardPage`, `StudioArticlesPage`, `StudioArticleFormPage`, `StudioMembershipsPage`, `StudioTransactionsPage`, `StudioReadersPage`, `StudioCommunityPage`, `StudioNewsletterPage`, `StudioPromotionsPage`, `StudioEventsPage`, `StudioEventFormPage`, `StudioProductsPage`, `StudioProductFormPage`.
  - Placeholders: `StudioSectionPage` for sponsorships, analytics, settings; unknown Studio routes use "unavailable".
- Dead/duplicate frontend code found:
  - `src/features/auth/AuthContext.tsx` exists at repository root (outside `frontend/`), is 646 bytes, differs from `frontend/src/features/auth/AuthContext.tsx`, and is not imported by the built app. It is stray dead code.
  - `features/articles/access.ts` contains demo entitlement helpers (`hasDemoEntitlement`, `formatArticlePrice`) not used by the live access flow.
  - `features/articles/data.ts` still holds six sample articles used by `CommunityPage`; `publishedArticles`/`featuredArticle` exports are now unused after this review.
  - Duplicate `formatArticleDate` existed in `data.ts` and `articleUtils.ts`; fixed in this review.
  - Large page components: `StudioEventFormPage.tsx` 1,045 lines, `StudioArticleFormPage.tsx` 798, `StudioPromotionsPage.tsx` 745, `StudioMembershipsPage.tsx` 732, `StudioProductFormPage.tsx` 688, `StudioNewsletterPage.tsx` 524, `ReaderAccountPage.tsx` 517.
- Tests: 26 test files, 114 tests passing (after adding `HomePage.test.tsx`). Auth, guards, article API/conversation/access/payment return, memberships, reader account, newsletter, dashboard/readers, events/products/promotions/newsletter flows are covered with mocked APIs. No tests for HomePage existed before this review; none exist for CommunityPage or public event/product pages.

---

## 4. Actual backend architecture

Apps and key code (verified):
- `accounts`: custom `User` (email login, roles READER/CREATOR/ADMIN), `CreatorProfile`, `PublicationManager` (unique active primary owner, revocation audit), `AccountActionToken`, `PublicationManagerAuditLog`. Views include register/login/logout/me, manager list/detail, ownership transfer/recovery, owner/manager invitation redemption, password reset request/confirm. Services enforce owner/superuser-only transitions atomically with row locks. Management commands: `invite_primary_owner`, `provision_publication_manager`.
- `articles`: `Category`, `Tag`, `Article` (status DRAFT/SCHEDULED/PUBLISHED/ARCHIVED; access FREE/REGISTERED/METERED_PREVIEW/ONE_TIME_PURCHASE/MEMBERS_ONLY/MEMBER_OR_PURCHASE; price/currency; preview boundary; required membership plan), `ArticleComment` (one-level replies, moderation fields). Public list/detail/comments; creator list/create/detail/update/delete; management command `publish_scheduled_articles`.
- `memberships`: `MembershipPlan`, `Membership`, `ArticlePurchase`, `PaymentTransaction`, `Entitlement`. Public plan list/detail, reader `me/*` endpoints, creator plan CRUD (soft delete via `is_active`), creator memberships/purchases/transactions lists. Payment views initialize/verify memberships and article purchases; webhook verifies signature and calls `verify_paystack_transaction`; services atomically confirm/activate with row locks and idempotency checks.
- `promotions`: `Promotion` with placement flags, safe URL/path validation, public list/click-redirect counters, Studio CRUD.
- `events`: `Event`, `TicketType`; Studio list/detail/ticket endpoints; public published-only list/detail with active tickets.
- `products`: `Product`; Studio list/detail; public published-only list/detail; filters for status/type/availability/featured/search.
- `studio`: `NewsletterDraft`, `NewsletterSubscriber`, `NewsletterActionToken`, `NewsletterCampaign`, `NewsletterDelivery`; views for dashboard, readers and history, comment moderation, newsletter drafts/campaigns/subscribers/export. Newsletter service creates single-use hashed tokens, sends individual emails synchronously, records accepted/failed deliveries.
- `core`: `/api/health/` runs `SELECT 1`.

Architectural duplication / weaknesses:
- Cover-image validation is duplicated three times: `ArticleCoverImageField` (`articles/serializers.py`), `EventCoverImageField` (`events/serializers.py`), `ProductCoverImageField` (`products/serializers.py`).
- Pagination classes are repeated across articles, boot memberships, studio, promotions, events and products (each defines its own `PageNumberPagination`). Names and page sizes differ but patterns are shared.
- Publication status transition code (`published_at` set/clear + slug generation) is duplicated in `Event.save` and `Product.save`, and similar logic exists in `Article.save`/serializer.
- `Article.is_accessible_to` treats all locked access types as visible so a preview can show; `has_full_content_access` and `get_visible_content` carry the real access rules. This is deliberate but subtle and repeated in `Article.permissions` and serializers.
- Newsletter sending runs inside the HTTP request; a large list or slow SMTP can make campaign send slow/time out. Documented in `docs/newsletter.md`.
- No service layer for promotions/events/products; logic lives in model `save`/`clean` and serializers. Acceptable at current size but repeated.
- Error shape from DRF differs for some validation errors (list vs string) but frontend `getErrorDetails` handles first item.

---

## 5. Database and migration status

CRITICAL: the backend connects to remote Supabase PostgreSQL. No migration was applied, no schema/data was changed, no credentials were read or printed, and no test accounts were created. Verification used `manage.py showmigrations --plan` (read-only) and public GET requests only.

Verified migration state on the configured live database (2026-12-16):

| App | Applied | **Unapplied** |
|---|---|---|
| accounts | 0001_initial, 0002_creatorprofile_is_publication_owner, 0003_publicationmanager | **0004_publicationmanagerauditlog_accountactiontoken** |
| articles | 0001_initial, 0002_create_initial_categories, 0003_article_required_membership_plan, 0004_articlecomment, 0005_articlecomment_parent | **0006_article_currency_article_price** |
| events | none | **0001_initial** |
| memberships | 0001_initial, 0002_alter_paymenttransaction_options, 0003_paymenttransaction_related_article_and_more | none |
| products | none | **0001_initial** |
| promotions | 0001_initial | none |
| studio | none | **0001_initial** |
| Django built-ins | admin, auth, contenttypes, sessions all applied | none |

Consequences verified live:
- `GET /api/v1/articles/` → **500**, Django error `column articles_article.price does not exist` (missing `articles.0006`).
- `GET /api/v1/events/` → **500** (missing `events.0001` table).
- `GET /api/v1/products/` → **500** (missing `products.0001` table).
- `/api/v1/categories/`, `/api/v1/memberships/plans/` (empty `[]`), `/api/v1/promotions/` (empty results) → 200.
- Newsletter tables (`studio.0001`: subscribers, drafts, campaigns, deliveries, tokens) do not exist on the live database; any live newsletter subscribe/Studio newsletter call will fail server-side.
- Password reset, invitations and manager auditing (`accounts.0004`: `AccountActionToken`, `PublicationManagerAuditLog`) are unavailable until the migration is applied; existing manager creation code also writes audit rows, so manager management endpoints can fail on the live database.

Migration consistency check (`makemigrations --check --dry-run --settings=config.test_settings`) says "No changes detected", meaning every model change has a migration file. It does **not** mean the file is applied.

### Safe deployment plan (not executed)

1. Take a verified Supabase backup / point-in-time recovery snapshot and record the restore point. Export a logical dump if available.
2. Test every pending migration on a disposable PostgreSQL database or staging Supabase project, not only SQLite. Run the full backend suite and the PostgreSQL-gated row-lock tests there.
3. Review migration dependencies: `accounts.0004`, `articles.0006`, `studio.0001`, `events.0001`, `products.0001`. `articles.0006` depends on `articles.0003`; `events.0001` and `products.0001` depend on the user migration via settings swappable dependency. Recommended order: `accounts.0004` → `articles.0006` → `studio.0001` → `events.0001` → `products.0001`. Use a single `manage.py migrate` against the reviewed database after a dry-run plan (`showmigrations --plan`).
4. Announce a short maintenance window; stop workers/servers that write during migration.
5. Apply migrations, then `manage.py check`, `manage.py showmigrations` (confirm `[X]`), and smoke-test `/api/health/`, `/api/v1/articles/`, `/api/v1/events/`, `/api/v1/products/`, auth and newsletter endpoints.
6. For production throttling, create the shared cache table after independent verification: `manage.py createcachetable creator_platform_throttle_cache` (documented in `docs/manager-access.md`; not created by any migration).
7. Keep rollback limited: Django migrations here are additive; restore from backup only if a migration fails or data is damaged. Do not reset the database.

---

## 6. Feature completion matrix

Status definitions: COMPLETE AND VERIFIED; IMPLEMENTED BUT NOT FULLY VERIFIED; PARTIALLY IMPLEMENTED; UI PLACEHOLDER; BACKEND ONLY; FRONTEND ONLY; NOT IMPLEMENTED; BLOCKED BY INFRASTRUCTURE OR DATABASE.

| Area / feature | Status | Evidence / notes |
|---|---|---|
| Publication — homepage | PARTIALLY IMPLEMENTED | `HomePage.tsx` now loads lead/latest from `/api/v1/articles/` (tests pass); hero/about copy static; pitch sections "Popular This Week", upcoming event, community highlights, recent comments missing. Live API 500 blocks real data. |
| Article listing | BLOCKED BY INFRASTRUCTURE OR DATABASE | `ArticlesPage.tsx` + `ArticleListView` implemented/tested; live `/api/v1/articles/` 500 due `articles.0006` unapplied. |
| Article detail | BLOCKED BY INFRASTRUCTURE OR DATABASE | `ArticleDetailPage.tsx` + `ArticleDetailView` implemented; live blocked by same missing `price` column. |
| Categories & tags | IMPLEMENTED BUT NOT FULLY VERIFIED | `Category`/`Tag` models and endpoints; categories live 200; no tag management UI/API (tags created only via fixture/Studio existing-tag selection). |
| Article create/edit, drafts | IMPLEMENTED BUT NOT FULLY VERIFIED | Studio article list/form + creator API + backend tests; live DB broken for article queries. |
| Publishing, scheduling, archival | IMPLEMENTED BUT NOT FULLY VERIFIED | Status transitions in API; `publish_scheduled_articles` command exists; **no scheduler configured**; live DB blocked. |
| Article previews | IMPLEMENTED BUT NOT FULLY VERIFIED | `preview_boundary` + visible-content logic; backend tests; live blocked. |
| Cover images | IMPLEMENTED BUT NOT FULLY VERIFIED | Editorial library paths + hosted URLs; no file upload storage. |
| Article access modes | IMPLEMENTED BUT NOT FULLY VERIFIED | Six modes in `Article.AccessType`; backend access logic and tests; live blocked by migration. |
| Premium article purchases | IMPLEMENTED BUT NOT FULLY VERIFIED | Initialize/verify endpoints + `ArticleAccessPanel` + return page + tests; live blocked by article schema and unconfigured Paystack keys (prior report evidence). |
| Reading progress | PARTIALLY IMPLEMENTED | `ReadingProgress.tsx` shows a visual progress bar only; no persistence/history. |
| Bookmarks / reading library | UI PLACEHOLDER | `ReaderAccountPage` `placeholderSections` says bookmarks/library not available; no backend model/API. |
| Reading history | UI PLACEHOLDER | Not collected; `ReaderAccountPage` placeholder. |
| Audio / listening | NOT IMPLEMENTED | No model, endpoint, player or pitch feature. |
| Sharing / social cards | NOT IMPLEMENTED | No share controls or OG/social-card metadata beyond page title. |
| Registration, login, logout, session restore | COMPLETE AND VERIFIED (live session flow blocked by no credentials) | `AuthContext`, `ReaderAuthPage`, `SiteHeader`; backend `apps.accounts` tests (46, 1 skip) and frontend `AuthContext`/`AuthGuards` tests pass; logged-out browser checks verified later reports. No authenticated live test possible. |
| Password recovery | IMPLEMENTED BUT NOT FULLY VERIFIED | Backend endpoints/serializers and `ForgotPasswordPage`/`AccountActionPage` exist with tests; `accounts.0004` unapplied on live DB; `docs/backend-foundation.md` still says recovery is informational (outdated). |
| Account management / profile editing | UI PLACEHOLDER | `ReaderAccountPage` settings placeholder; no profile update API. |
| Creator onboarding / owner invitations | BACKEND ONLY | Management command `invite_primary_owner`, invitation endpoints, `AccountActionPage` redemption UI; no Studio admin UI; live migration missing. |
| Manager invitations | BACKEND ONLY | `provision_publication_manager` command + redeem endpoint/UI; no invite UI; live migration missing. |
| Ownership and manager permissions | IMPLEMENTED BUT NOT FULLY VERIFIED | `PublicationManager` model/services + API; backend tests; no Studio manager administration UI; live audit-token migration unapplied. |
| Reader profiles | PARTIALLY IMPLEMENTED | Read-only account page with membership/purchase/transaction history; no editing. |
| Comments | IMPLEMENTED BUT NOT FULLY VERIFIED | `ArticleConversation` + `ArticleCommentListCreateView`/serializer; backend tests and frontend conversation tests pass; live blocked by article schema. |
| Replies | IMPLEMENTED BUT NOT FULLY VERIFIED | One-level replies enforced in serializer; tests in `ArticleConversation.test.tsx`. |
| Comment moderation | IMPLEMENTED BUT NOT FULLY VERIFIED | Studio community page + `StudioCommunityCommentModerateView`; live article join may fail while article schema lacks columns. Notice text on page incorrectly says submission not enabled. |
| Community discussions | UI PLACEHOLDER | `CommunityPage.tsx` uses sample articles and `ParticipationAction` gate ("preview until reader accounts are connected"); no discussion API beyond article comments. |
| Membership plans | IMPLEMENTED BUT NOT FULLY VERIFIED | Model/API/Studio page/tests; live public plans returns `[]` (no active plans). |
| Membership purchases | BLOCKED BY INFRASTRUCTURE OR DATABASE | Backend/services/tests and `MembershipPage` implemented; `PAYSTACK_*` keys not configured per prior report; live plans empty. |
| Entitlements | IMPLEMENTED BUT NOT FULLY VERIFIED | `Entitlement` model, sync services, reader API; tested in isolation. |
| Paystack integration | IMPLEMENTED BUT NOT FULLY VERIFIED | `paystack.py` with strict config, init, verify, webhook signature; tests mock provider; no live payment attempted. |
| Webhooks | IMPLEMENTED BUT NOT FULLY VERIFIED | Signature/timestamp/config validation and idempotent processing in `payment_views.py`; tests in `test_payment_webhooks.py`; needs public HTTPS endpoint and secrets for live. |
| Transactions | IMPLEMENTED BUT NOT FULLY VERIFIED | Studio transactions page + backend lists; tests; live schema applied for memberships. |
| Revenue reporting | IMPLEMENTED BUT NOT FULLY VERIFIED | `StudioDashboardView` monthly successful unrefunded sums by currency; dashboard frontend test; no historical period selection. |
| Article pricing | IMPLEMENTED BUT NOT FULLY VERIFIED | Price/currency fields validated against Paystack minimums; live blocked by `articles.0006`. |
| Advertising | NOT IMPLEMENTED | No ad models/placements; pitch mentions sponsored articles/newsletters/events. |
| Promotions | COMPLETE AND VERIFIED | Model, validation, public list/click tracking, Studio CRUD/tests; live endpoint returns 200 with empty results. |
| Sponsorship | UI PLACEHOLDER | `/studio/sponsorships` uses `StudioSectionPage`; no backend. |
| Events management | IMPLEMENTED BUT NOT FULLY VERIFIED | `apps.events` + Studio pages + tests (10 backend, 10 frontend); live 500 due `events.0001` unapplied. |
| Tickets | IMPLEMENTED BUT NOT FULLY VERIFIED | Ticket type CRUD/active toggle in Studio; public display only; **no ticket purchase/checkout/quantity decrement**. |
| Products / merchandise | IMPLEMENTED BUT NOT FULLY VERIFIED | `apps.products` + Studio pages + tests (9 backend, 10 frontend); live 500 due `products.0001` unapplied. **No product checkout**. |
| Newsletter subscriptions | IMPLEMENTED BUT NOT FULLY VERIFIED | Public subscribe/confirm/unsubscribe endpoints + `NewsletterForm`/action page + tests; live `studio.0001` unapplied; local email console backend. |
| Newsletter drafting | IMPLEMENTED BUT NOT FULLY VERIFIED | Studio draft CRUD UI/API; live table missing. |
| Newsletter delivery | IMPLEMENTED BUT NOT FULLY VERIFIED | Synchronous send with per-delivery status/unsubscribe tokens; tested; live needs SMTP/SES credentials and `studio.0001`. |
| Subscriber management | IMPLEMENTED BUT NOT FULLY VERIFIED | Studio list/filter/add/remove/export; live table missing. |
| Notifications | NOT IMPLEMENTED | No in-app/email notification system beyond newsletter/account action emails. |
| Analytics | PARTIALLY IMPLEMENTED | Dashboard summary + promotion view/click counters; `/studio/analytics` placeholder; no article view/read-time/audience analytics storage. |
| Publication settings | UI PLACEHOLDER | `/studio/settings` placeholder; `CreatorProfile` fields have no API/UI. |
| Dashboard reporting | IMPLEMENTED BUT NOT FULLY VERIFIED | `StudioDashboardView` + `StudioDashboardPage` tests; live depends on applied tables/empty data. |
| Scheduled publishing | IMPLEMENTED BUT NOT FULLY VERIFIED | `publish_scheduled_articles` command; no cron/scheduler in repo. |
| Background tasks | NOT IMPLEMENTED | No Celery/queue; newsletter sends inside request. |
| Studio — Dashboard | IMPLEMENTED BUT NOT FULLY VERIFIED | Backend view + frontend tests. |
| Studio — Articles | IMPLEMENTED BUT NOT FULLY VERIFIED | Live blocked by article schema. |
| Studio — Memberships | IMPLEMENTED BUT NOT FULLY VERIFIED | Backend plan CRUD/membership list + page. |
| Studio — Readers | IMPLEMENTED BUT NOT FULLY VERIFIED | List/detail/history APIs + pages/tests. |
| Studio — Transactions | IMPLEMENTED BUT NOT FULLY VERIFIED | API/page; live applied schema. |
| Studio — Community | IMPLEMENTED BUT NOT FULLY VERIFIED | Moderation page/API/tests; live article join schema issue. |
| Studio — Newsletter | IMPLEMENTED BUT NOT FULLY VERIFIED | Drafts/subscribers/campaigns UI/API/tests; live table missing. |
| Studio — Promotions | COMPLETE AND VERIFIED | Live API 200; tests. |
| Studio — Events | IMPLEMENTED BUT NOT FULLY VERIFIED | Live 500 due unapplied migration. |
| Studio — Products | IMPLEMENTED BUT NOT FULLY VERIFIED | Live 500 due unapplied migration. |
| Studio — Analytics | UI PLACEHOLDER | `/studio/analytics` coming soon. |
| Studio — Settings | UI PLACEHOLDER | `/studio/settings` coming soon. |
| Studio — Manager administration | BACKEND ONLY | Manager list/create/revoke/transfer endpoints + Django admin; no Studio UI. |

---

## 7. Security assessment

Verified strengths:
- **Authentication:** Django session auth; HttpOnly session cookie; `SameSite=Lax`; Secure cookies when `DEBUG=False` (`config/settings.py`); CSRF middleware enabled; CSRF-protected register/login/logout/newsletter confirm; frontend fetches token before writes.
- **Studio authorization:** `RequireStudioManager` requires `isPublicationManager === true`; backend `IsPublicationManager` checks active manager or superuser; `is_primary_owner` only for active manager `is_primary_owner`. Manager records require `CREATOR`/`ADMIN` roles. Owner transfer/recovery restricted to owner or superuser; personal self-revocation allowed only for non-primary active manager with exact body `{"is_active": false}`.
- **Manager state integrity:** `PublicationManager.save` and services use transactions/row locks, block deleting manager records, block deactivating primary owner, enforce unique primary owner; `User.save` prevents disabling an active manager or changing primary owner's role directly.
- **Article access:** server computes `has_full_content_access` and `get_visible_content`; preview boundary limits locked content; comments require full content access; purchase/entitlement resolution checks active records and current payment success.
- **Payments:** server determines plan/article price and currency; validates Paystack minimums; verifies transaction with Paystack on initialize-return and webhook; webhook validates exact raw body HMAC with timestamp tolerance and key rotation; duplicate confirmations are idempotent and conflicting external references rejected; failed/refunded transactions cannot be reactivated; reader verification endpoints scope transactions to the authenticated reader.
- **Throttling:** scoped DRF throttles configured for login, registration, sensitive account actions, invitation redemption, password reset, newsletter subscribe/action. `RATE_LIMIT_CACHE_BACKEND` uses locmem in DEBUG and DB cache otherwise.
- **Input safety:** promotion URLs/internal paths validated; editorial cover image fields allow only local editorial path pattern or credential-free http(s) URLs; comment reply hierarchy validated.
- **Tests:** 280 backend tests pass on isolated SQLite (3 skipped row-lock/PostgreSQL tests); security-related cases include unauthorized Studio rejection, cross-event ticket scoping, spoofed `published_at` ignored, SKU uniqueness, webhook signature, duplicate payments, invitation/ownership flows.

Gaps / risks:
1. **Live migration gap weakens otherwise correct security controls:** `accounts.0004` is unapplied, so password-reset tokens, invitations and manager audit logs cannot work on the configured database; manager actions may fail. No code bypass found, but operational security is incomplete.
2. **Production email not configured** (default SMTP requires `EMAIL_HOST`; local uses console backend). Password recovery, invitations, newsletter confirmation/campaigns cannot deliver until SMTP is configured.
3. **No live credentials were available**, so authenticated Studio and reader flows, CSRF turns in a real session, and permission checks in a browser could not be verified. Automated tests cover them with isolated data.
4. **Payments are not live-ready:** Paystack keys were not set per the earlier capabilities report; no live keys, webhook URL or HTTPS tunnel tested. `PAYSTACK_WEBHOOK_SECRET` must be a `whsec_` value.
5. **Production cache table** `creator_platform_throttle_cache` must be created after migrations for shared rate-limiting; otherwise DB cache backend will error or be unavailable in production (`CACHES` points to a DB table not created by migrations).
6. **Scheduled command** `publish_scheduled_articles` needs an external scheduler; until configured, scheduled articles never publish.
7. **Minor:** `/admin/` remains enabled (appropriate for superuser recovery but must be protected in production); local `DEBUG=True` and `ALLOWED_HOSTS=localhost,127.0.0.1` are development-only. No evidence of weakened CORS/CSRF settings.
8. **Frontend route guards are convenience, not authorization:** all protected data still relies on backend checks, which are present.

No authentication, ownership, payment or permission code was modified in this review.

---

## 8. User experience assessment

Public site:
- Visual system is coherent and editorial: warm ivory background, deep plum buttons, Playfair Display serif headings with DM Sans body (`index.css`, `App.css`), editorial photo component with captions/credits, consistent header/footer. This matches the intended premium publication feel.
- Homepage now has honest loading/error/empty states for the lead essay and reads real articles; the "fictional sample" captions are gone. Remaining pitch homepage sections (popular, upcoming event, community highlights, recent comments, subscriber count) are absent.
- Article pages have strong hierarchy (lead image, metadata, reading time, aside, comments, related navigation, paywall panel, payment-return pages). Live article pages are currently broken because of the database migration, not UI code.
- Community page is visibly unfinished: it calls itself a preview, uses sample stories, and `ParticipationAction` buttons lead to a participation gate/sign-in. This conflicts with the actual comment capability on article pages.
- `ReaderAccountPage` is functional for memberships/purchases/payments but visibly lists four "not available yet" sections.
- Footer still says "Demonstration site", "Social links coming soon", "Privacy policy coming soon" / "Terms coming soon" (placeholder legal pages exist).
- Events/Products/Offers pages have clean states and responsive CSS, but event/product pages note that checkout is not available.

Studio:
- Navigation is clear and grouped with icons and a "Soon" marker for unfinished sections. Dashboard, articles, memberships, transactions, readers, community, newsletter, promotions, events and products have consistent page structure, loading/error/empty states, confirmation for destructive actions, and working form validation (verified by tests).
- Problems observed in source/UI copy:
  - `StudioCommunityPage` says "Comment submission is not enabled yet" although article comments are implemented; its article link uses `href={`/articles/${comment.articleTitle}`}` (title, not slug) which will produce a wrong URL.
  - `StudioSectionPage` placeholders for sponsorships, analytics and settings are generic ("Not implemented"), which is acceptable short-term but makes Studio feel incomplete for a daily creator workflow.
  - Very large form pages increase maintenance risk and make future changes slower.
  - No creator UI for publication settings, profile/account management, manager administration, password change, or adding staff; these depend on a developer today, which conflicts with creator independence in the pitch.
  - Event start/end inputs are browser-local wall-clock time converted to UTC; the stored timezone is used for display only, not for interpreting input (documented limitation in Task 33 report).

No visual redesign was requested or performed beyond the homepage wiring. A real browser check with authenticated Studio was not possible; accessibility/responsiveness of Studio pages therefore remains unverified live and only exercised through tests/build.

---

## 9. Technical debt and duplication

| Item | Location | Impact / recommended action |
|---|---|---|
| Cover-image field duplicated 3× | `articles/serializers.py`, `events/serializers.py`, `products/serializers.py` | Move to a shared serializer helper/field if a fourth use appears; not urgent. |
| Pagination classes repeated | `articles/views.py`, `memberships/views.py`, `studio/views.py`, `promotions/views.py`, `events/views.py`, `products/views.py` | Consolidate shared pagination base if API consistency work starts. |
| Publication status/slug logic repeated | `Event.save`, `Product.save`, `Article.save`/serializers | Extract a shared mixin only when changing behaviour; avoid risky refactor now. |
| Static sample dataset still in bundle | `features/articles/data.ts` (six sample articles) used by `CommunityPage`; exports `publishedArticles`, `featuredArticle` now unused | Remove or repurpose once CommunityPage is API-driven; keep for tests only if needed. |
| Stray duplicate auth file at repo root | `src/features/auth/AuthContext.tsx` | Dead code outside frontend build; delete in a cleanup change after confirming no tooling references it. |
| Duplicate date formatter | Fixed in this review (`data.ts` copy removed; `ArticleCard`/`FeaturedArticle` now import from `articleUtils.ts`) | Regression test added for homepage; other components already used `articleUtils`. |
| Demo helpers in production module | `features/articles/access.ts`: `hasDemoEntitlement`, `formatArticlePrice`, `getPreviewContent` | Unused by live flow; remove after checking tests/imports. |
| Oversized page components | See Section 3 | Extract form subcomponents/validation hooks per page when that page next changes. |
| Duplicate `StudioPagination` vs local pagination classes | `StudioPagination` in `studio/views.py`; separate classes in other apps | Low priority; unify when API conventions are revisited. |
| No shared API error/state component | Many pages repeat loading/error/retry markup | Optional design-system pass; not needed for correctness. |
| `formatArticleDate` / `articleUtils` vs `data.ts` types | `features/articles/data.ts`, `articleUtils.ts`, `types/article.ts` | Data model has both API snake_case and sample camelCase types; sample dataset is a leftover from prototype. |
| Mixed page-level CSS and global CSS | `App.css`, page CSS files, `StudioLayout.css` | Works, but increases cascade risk; avoid global rewrites. |

---

## 10. Critical defects

1. **CRITICAL — Live database is behind the code.** Five migrations are unapplied (Section 5). Verified live failures: `/api/v1/articles/` 500 (`column articles_article.price does not exist`), `/api/v1/events/` 500, `/api/v1/products/` 500. Any live reader article page, Studio article page, event/product page or newsletter action will fail. **Blocked by operating rule:** must not be fixed by applying migrations from this session.
2. **HIGH — Public homepage and Community page relied on static sample data.** Homepage fixed in this review; `CommunityPage` still uses static samples and preview messaging, and `ArticleParticipation` still says responses are not connected. Users see sample content on a page that should reflect the publication.
3. **HIGH — Live deployment blockers for email/payments/scheduling:** SMTP not configured, Paystack keys not set, no scheduler for `publish_scheduled_articles`, production throttle cache table not created. No code change can replace these credentials/operations.
4. **MEDIUM — Studio analytics, sponsorships, publication settings and manager administration missing/placeholder.** Creator independence is incomplete.
5. **MEDIUM — No checkout for events tickets or products.** They are catalogue/management only; public pages state checkout is unavailable. Ticket quantity is not decremented.
6. **MEDIUM — `StudioCommunityPage` article link uses article title instead of slug**, producing broken links; and its notice contradicts the implemented comment capability.
7. **MEDIUM — Password recovery documentation is stale** (`docs/backend-foundation.md` claims it is informational) while backend + frontend endpoints exist; after migration 0004 is applied, the flow should be re-tested and docs updated.
8. **LOW — Stale root `src/` duplicate** and unused sample exports; dead code confusion.
9. **LOW — No frontend tests for public Events/Products pages, CommunityPage, or Studio Newsletter beyond one send test.** Existing tests mock API calls; backend tests cover isolated business logic.

---

## 11. Infrastructure limitations

- Backend target database is remote Supabase PostgreSQL with TLS required by `config/settings.py`; migrations are not applied (Section 5). Live data must be treated as read-only.
- Local servers: frontend at `http://localhost:5173/` (Vite, proxy `/api` → `http://127.0.0.1:8000`), backend at `http://127.0.0.1:8000/`. Both were already running and were not restarted.
- Vite proxy uses `DJANGO_API_TARGET` or `http://127.0.0.1:8000` (`frontend/vite.config.ts`). Frontend has no separate env file; `VITE_API_BASE_URL` defaults to `/api/v1`.
- No media storage configured: images are editorial static assets or hosted URLs (`docs/article-publishing.md`).
- Email: local console backend; production SMTP env variables exist but credentials/provider are external (`docs/manager-access.md`, `docs/newsletter.md`).
- Payments: Paystack only; no M-Pesa integration despite the pitch. Paystack requires live/test keys and a public HTTPS webhook endpoint; not configured in this environment per earlier report.
- Rate limiting: locmem in DEBUG; production DB cache requires `createcachetable`.
- Scheduled publishing: management command only; no cron/worker/queue in repo. Newsletter campaign sending is synchronous and has no retry queue/bounce handling.
- Testing: isolated SQLite via `config.test_settings`; PostgreSQL row-lock tests are skipped on SQLite (3 skips). Browser viewport/auth limitations: no manager credentials; test accounts prohibited in Supabase.
- No production deployment configuration (ASGI/WSGI files exist, but no Dockerfile/CI/static serving configuration found).

---

## 12. Features missing from the original vision

| Pitch item | Current state |
|---|---|
| Curated homepage sections: popular this week, upcoming event, community highlights, recent comments | Missing (hero, featured/latest articles, promotions, newsletter, about/community/membership sections exist). |
| Newsletter signup | Present (`NewsletterForm`), backed by API; live table missing. |
| Free / partially locked / premium articles | Implemented in backend/frontend; live article API blocked; local checkout not live-tested. |
| Bookmark / save for later | Missing (reader account placeholder). |
| Listen / audio version | Missing. |
| Reading progress remembered | Missing persistence; visual bar only. |
| Share / social card | Missing. |
| Dashboard with subscribers, monthly revenue, views, top article read time, premium purchases | Partial: readers, active memberships, articles, promotions, revenue by membership/article purchase, recent records exist; newsletter subscriber count, article views, read time and top-article analytics missing. |
| Create newsletter / event quick actions | Studio pages exist; dashboard has no quick-create actions. |
| Membership tiers (free/supporter/premium) | Plan model supports arbitrary plans, but no seeded tiers; live plans list is empty. |
| Events & ticketing sold from site | Event/ticket management exists; ticket checkout missing. |
| Advertising & sponsorship | Missing (promotions exist as creator offers, not ad slots/sponsored content). |
| M-Pesa first payments | Missing; Paystack only (card/bank). |
| Product shop | Product management + public catalogue exist; checkout missing. |
| Analytics & audience | Partial: dashboard summary only; no analytics page. |
| Publication settings / brand voice control | Missing UI/API; static copy in frontend. |
| Creator account/onboarding self-service | Backend invitation flows exist; no Studio UI for account/settings/managers. |

---

## 13. Recommended V1 scope

The presentation contradicts itself between page 3 and page 7. Recommended resolution:

**V1 (minimum viable launch, page-3 aligned plus what is already built and safe):**
1. Apply the five pending migrations with backup and staging validation (operational gate; not performed here).
2. Public publication: curated homepage (lead/latest from API — now done for articles; add an upcoming event and recent comments when ready), article listing/detail, categories/search, free/registered/partially-locked/premium access, reader comments/replies.
3. Reader accounts: register, login/logout/session, password recovery (after migration 0004), read-only account with memberships/purchases/payments.
4. Newsletter: public subscribe/confirm/unsubscribe; Studio drafts, subscriber list, single send.
5. Creator Studio core: dashboard, articles (create/edit/publish/schedule/archive), promotions, newsletter, readers, memberships/plans and transactions.
6. Make Studio community notice accurate and point article links at slugs.
7. Remove or replace remaining static sample content on Community page.

**Explicitly deferred from V1 (stage 2+):**
- Paystack live enablement (operational readiness), events/products checkout, M-Pesa, bookmarks/reading history/profile editing, audio, analytics, sponsorships/advertising, notifications, manager/owner self-service UI, product/ticket commerce.

---

## 14. Recommended subsequent release stages

- **Stage 0 — Deployment readiness (highest priority):** backup Supabase; test all pending migrations on PostgreSQL staging; apply in reviewed order; create throttle cache table; configure SMTP; verify health and public endpoints; configure scheduler for `publish_scheduled_articles`; verify full backend suite on PostgreSQL.
- **Stage 1 — Public publication finish:** add upcoming event, recent comments and community highlights to homepage from real APIs; convert CommunityPage from sample preview to real article-comment activity or simplify it to honest navigation; remove static sample data from runtime bundle.
- **Stage 2 — Creator Studio completeness:** publication settings + creator profile API/UI using `CreatorProfile`; manager invitation/revocation/ownership UI for owners; Studio community link/copy fixes; analytics summary page from real counters.
- **Stage 3 — Reader account completeness:** profile editing, bookmarks/reading library, reading history, persisted progress, password/account settings UI; update stale docs.
- **Stage 4 — Paid enablement:** configure Paystack test then live credentials and webhook; run end-to-end payment verification with a controlled test account; enable membership/article checkout; add receipts/error recovery states if needed.
- **Stage 5 — Events & products commerce:** ticket purchase (quantity decrement, order records, checkout, entitlements), product checkout/orders (physical/digital/service), availability enforcement.
- **Stage 6 — Pitch expansion:** M-Pesa/local payments, audio versions, social share cards, advertising/sponsorship placements, notifications, deeper analytics (views, read time, subscriber growth), asynchronous email queue.

---

## 15. Prioritized implementation roadmap

| Priority | Task | Depends on | Scope / acceptance |
|---|---|---|---|
| P0 | **Live migration deployment (operational)** | Supabase backup + staging validation | All five migrations show `[X]`; `/api/v1/articles/`, `/events/`, `/products/` return 200; create throttle cache table; smoke tests pass. (Not done here by rule.) |
| P1 | **Fix live deployment configuration (email/Paystack/scheduler)** | P0 | SMTP delivers test email; Paystack test keys + webhook verified; scheduled publish command scheduled; production checks clean. |
| P2 | **Studio community fixes** | None (code) | Fix article link to use slug (needs slug in serializer), correct "submission not enabled" notice; backend/frontend test. |
| P3 | **Publication settings + creator profile** | None (code); live P0 for verification | `CreatorProfile` API + Studio settings page; owner/manager can edit publication name/tagline/description/biography/site; no auth/ownership changes. |
| P4 | **Manager administration UI** | P0 + P3 context | Owner can invite/provision/revoke/transfer via existing secure backend flows; no new ownership logic. Needs product decision about invitation email/provisioning entry point. |
| P5 | **Homepage curated sections** | P0 | Add upcoming published event + recent comments (API endpoints may need small public additions); tests. |
| P6 | **Community page real connection** | P0 | Replace sample data with live recent article activity or remove preview claims; align `ArticleParticipation` with real comments. |
| P7 | **Reader account: profile edit + bookmarks/history/progress persistence** | P0 | New models/endpoints + UI, migration, tests; keep access rules untouched. |
| P8 | **Events/products checkout** | P0, P1 (Paystack) | Order/ticket records, server-side price, Paystack verification reuse, quantity handling, tests. |
| P9 | **Analytics & reporting expansion** | P0 | Article view/read tracking, subscriber/audience metrics, Studio analytics page. |
| P10 | **M-Pesa, audio, sharing, advertising/sponsorship, notifications** | Product decisions + P1/P8 | Separate epics; need provider choice and data model design before coding. |

---

## 16. Dependencies between tasks

- All live verification tasks depend on **P0 migrations** and, for email/payments, **P1 configuration**.
- Studio community/Publication settings/manager UI can be coded before P0, but live verification depends on P0.
- Events/products checkout depends on the corresponding migrations (`events.0001`, `products.0001`) and Paystack readiness (`P1`); it should reuse existing payment verification services rather than creating a second payment path.
- Analytics depends on event/telemetry capture design and migration; don't start before P0.
- M-Pesa must integrate with the existing `PaymentTransaction`/`Entitlement`/idempotent confirmation model; requires provider selection and credentials.
- Frontend removal of remaining sample data depends on the API workflows it replaces (homepage done; CommunityPage depends on P6).
- Any new migration must be generated, reviewed, tested on PostgreSQL staging, and deployed through the same backup/approval process; do not apply directly to Supabase from development.

---

## 17. Risks and deployment blockers

**Blockers:**
- Five unapplied migrations on live Supabase (Section 5); live article/event/product/newsletter/invitation features fail until applied.
- Paystack keys/webhook secret not configured; live payments cannot run (prior report evidence).
- SMTP not configured; invitations, password resets and newsletter emails cannot deliver outside local console.
- No scheduler for scheduled articles.
- No test accounts/credentials; authenticated browser verification was not possible in this session.
- Production throttle cache table not created.

**Risks:**
- Applying `articles.0006` adds columns that the current ORM already selects; it should be safe/additive, but must be tested on PostgreSQL first. Until applied, every live article query fails.
- `accounts.0004` adds audit and token tables; manager endpoints and commands create audit rows, so those flows are broken on live until applied. Existing auth login/logout remains functional (no dependency shown in live checks: `/api/v1/auth/me/` returns 401 as expected; login/session use base tables).
- `studio.0001` creates newsletter tables; newsletter UI/API fail live until applied.
- Synchronous newsletter send can time out on large lists; avoid sending large campaigns without provider limits.
- Large frontend bundle (630.39 kB JS, gzip 163.68 kB; existing >500 kB warning). Not a blocker; code-splitting Studio routes would reduce initial load.
- Preview browser behavior observed: React Query queries appeared `paused` in the hidden/incognito preview tab after a 500, so the homepage stayed in its loading state instead of reaching the error state during that specific check. The error/retry path is covered by the new `HomePage.test.tsx` and existing `ArticlesPage` tests; live browser visibility/focus behavior needs a normal visible browser check.
- No visual/authenticated browser check of Studio after this change; no screenshots taken.

---

## 18. Recommended restructuring actions

Only changes that solve an identified problem; no broad rewrite.

### 18.1 Completed in this review (one bounded task)

**Task: Connect the public homepage to the backend article API and remove static sample-article defaults.**

Why selected: The pitch's page 3 makes the curated homepage the centrepiece of V1. The implementation had a working `/api/v1/articles/` endpoint, query hooks and card components, but `HomePage.tsx` rendered hard-coded sample stories from `features/articles/data.ts`, and `FeaturedArticle.tsx` silently fell back to the sample featured article. This was a genuine missing public workflow and an architecture break between frontend and backend.

Acceptance criteria:
- Homepage requests articles from the existing articles API with loading, error + retry, empty and success states.
- Lead article comes from API featured flag, falling back to the first API article; remaining API articles appear in "Latest writing".
- No sample/fictional captions on the homepage; no sample fallback when the API returns no data.
- Existing article card/featured rendering and links are preserved.
- `formatArticleDate` has one implementation used by article cards and featured article.
- Automated tests cover loading, success (featured and fallback lead), error/retry and empty states.
- No backend, database, auth, payment, membership, event/product behaviour or configuration changes.

Files likely to change (actual):
- `frontend/src/pages/HomePage.tsx`
- `frontend/src/components/common/FeaturedArticle.tsx`
- `frontend/src/components/common/ArticleCard.tsx`
- `frontend/src/features/articles/data.ts`
- `frontend/src/pages/HomePage.test.tsx` (new)

Untouched: backend apps, migrations, database, auth/ownership, Paystack/memberships, articles access logic, events/products, env files, package files.

Result: implemented and verified (details and exit codes in `PROJECT_RESTRUCTURE_AND_BUILD_REPORT.md`).

### 18.2 Recommended follow-up restructuring (not done)

1. **Fix Studio community link/copy** — include `article_slug` in `StudioCommunityCommentSerializer` and use it in `StudioCommunityPage`; correct the outdated notice.
2. **Remove dead code** — delete stray root `src/features/auth/AuthContext.tsx`; remove unused demo helpers in `features/articles/access.ts`; remove unused sample exports once CommunityPage is connected. Verify no imports/tests depend on them first.
3. **Extract duplicated validation only when touched next** — shared cover-image serializer field and shared publication-status helper. Do not refactor all three apps simultaneously; keep changes small and test-backed.
4. **Split oversized Studio form pages** into form/preview/ticket/list subcomponents on their next functional change (not a cosmetic refactor now).
5. **Update stale docs** — `docs/backend-foundation.md` password recovery section and any Task reports that claim migrations are pending/applied as appropriate.
6. **API conventions** — unify pagination and error payload handling only if a new API surface needs it.

---

## Evidence index

- Settings/routes: `backend/config/settings.py`, `backend/config/urls.py`, `backend/config/test_settings.py`, `frontend/vite.config.ts`, `frontend/src/App.tsx`.
- Models/migrations: `backend/apps/*/models.py`, `backend/apps/*/migrations/0*.py`.
- Live migration plan: `manage.py showmigrations --plan` output (accounts.0004, articles.0006, events.0001, products.0001, studio.0001 unapplied).
- Live endpoint checks: `/api/health/` 200; `/api/v1/articles/` 500 (`ProgrammingError: column articles_article.price does not exist`); `/api/v1/events/` 500; `/api/v1/products/` 500; `/api/v1/categories/` 200; `/api/v1/memberships/plans/` 200 `[]`; `/api/v1/promotions/` 200 empty; `/api/v1/studio/dashboard/` 403; `/api/v1/auth/me/` 401.
- Reports reviewed: `FREEBUFF_TEST_01_REPORT.md` … `FREEBUFF_TEST_04_REPORT.md`, `FREEBUFF_ACCESS_CAPABILITIES_REPORT.md`, `OPENROUTER_TEST_REPORT.md`, `TEST_02_FRONTEND_IMPROVEMENT.md`, `TASK_33_EVENT_MANAGEMENT_REPORT.md`, `TASK_34_PRODUCTS_MANAGEMENT_REPORT.md`.
- Docs reviewed: `docs/article-publishing.md`, `docs/backend-foundation.md`, `docs/manager-access.md`, `docs/newsletter.md`.
- Tests run: see `PROJECT_RESTRUCTURE_AND_BUILD_REPORT.md` Section 4.
