# Task 39 — Authentication Repair, Platform Owner Access, Data Fetching Performance and Responsive Navigation

Date: 2026-12-17

Scope: local code and isolated tests only. No live Supabase writes, no live account changes, no migrations applied, no environment secret changes, and no commits or pushes were made.

## 1. Root cause of login/logout defects

The reported problem was not only a header label defect. Several behaviours combined to produce stale or inconsistent authentication UI:

- **Logout was not idempotent.** `LogoutView` required an authenticated session. If the session had already expired, or the user clicked logout twice, the endpoint returned 401. The frontend had no consistent treatment for a confirmed unauthenticated response, so the header could remain in an authenticated-looking state until a reload.
- **No central 401 handling.** Protected API calls that returned 401 did not invalidate the in-memory user. A confirmed expired session could therefore leave the previously authenticated user visible in navigation and cached queries.
- **Concurrent session checks were not deduplicated.** Multiple `GET /auth/me/` calls could race. `AuthContext` now version-stamps requests so an older session response cannot overwrite a newer login or logout result.
- **The header did not distinguish "session still resolving" from "logged out".** It could render anonymous controls before the session check finished. It now renders a neutral placeholder while loading and does not flash Log in or Log out prematurely.
- **The previous mobile/tablet arrangement was too crowded.** The header switched at 1100px, kept too many controls at tablet width, and allowed Search, Membership and account actions to overlap or wrap. The old header also exposed Log out directly in the primary action row.
- **Platform ownership was not explicit metadata.** The backend had manager/primary-owner checks but did not expose a distinct platform-owner flag. In addition, publication-manager validation rejected a superuser as primary owner even though the live owner record is an active superuser with primary ownership.

## 2. Authentication architecture changes

Django session authentication and CSRF remain the only authentication system. No JWT or token library was added.

Backend:

- `LogoutView` is now `AllowAny` and CSRF-protected. It clears any existing session and returns 200 idempotently, including for anonymous, repeated and expired-session calls.
- `LoginView` explicitly rejects inactive accounts and returns the normal profile with the new `is_platform_owner` field.
- `UserProfileSerializer` now exposes `is_platform_owner` together with `is_publication_manager` and `is_primary_owner`.
- Existing CSRF cookie and header handling is preserved for all state-changing requests.

Frontend:

- `apiClient` now supports an unauthorized handler. A 401 on a non-`/auth/` endpoint invokes it; auth endpoints keep their own login/register error handling.
- `AuthProvider` registers that handler and clears the user and authenticated query cache on a confirmed 401. It also:
  - serializes auth mutations (login, register, logout);
  - version-stamps session checks so stale responses cannot overwrite newer auth results;
  - keeps a valid session on transient network or 5xx failures;
  - clears the user only after confirmed logout success (401 from logout is treated as already logged out);
  - silently revalidates on `pageshow` when restored from the back-forward cache, and on `visibilitychange` (throttled for normal visibility changes);
  - clears authenticated queries when the user changes or becomes null, preventing cross-user cache reuse.
- `authApi.getCurrentUser` shares one in-flight promise between concurrent callers, eliminating duplicate `/auth/me/` requests.
- `ReaderProfile` and mapping now include `isPlatformOwner`.
- `ArticleDetailPage` cache keys remain scoped by session state, and the unauthorized handler clears the authenticated cache on session loss.

## 3. Platform-owner and publication-owner permission design

Two separate responsibilities are represented without duplicating ownership systems:

- **Platform owner / developer administrator:** `is_platform_owner(user)` in `apps/accounts/permissions.py` returns true only for an authenticated active Django superuser (`is_active and is_superuser`). `IsPlatformOwner` and the existing `IsDjangoSuperuser` alias use this helper. An ordinary ADMIN or CREATOR account is not a platform owner.
- **Publication owner / primary creator:** the existing `PublicationManager` record with `is_primary_owner=True` and `is_active=True`, plus the synchronized `CreatorProfile` state, remains the publication authority. Secondary managers keep their non-primary manager permissions.
- Backend permission classes and views remain the enforcement point for sensitive actions. Platform-owner visibility in the frontend comes from backend-supplied profile metadata, not from an email check or hardcoded address.
- Active superusers are now allowed to explicitly hold primary publication ownership. This matches the existing live owner record. Non-superuser primary-owner safeguards, reader exclusion, single-active-primary constraints and manager invitations/revocations remain in place.
- Existing publication-manager audit logging and ownership-change safeguards were preserved, including recording privileged manager changes instead of silently transferring ownership.

## 4. Exact handling of `gichoberobert@gmail.com`

Read-only inspection of the live account showed:

- User id `1`, email `gichoberobert@gmail.com`, role `ADMIN`, `is_active=True`, `is_staff=True`, `is_superuser=True`.
- `CreatorProfile` id `1` has `is_publication_owner=True`.
- `PublicationManager` id `1` has `is_primary_owner=True`, `is_active=True`, `granted_by_id=1`.

With the new explicit `is_platform_owner` helper, this account already qualifies as platform owner by being an active superuser, and already holds primary publication ownership. **No live record change, password reset, duplication, migration or privilege grant was required or performed.**

Owner credentials are not present in the local test environment, so authenticated browser login with this account was not attempted. Affected browser scenarios are marked BLOCKED below.

## 5. Security improvements

- Confirmed 401 responses invalidate frontend auth state and authenticated caches instead of leaving stale privileged UI.
- Auth mutations are serialized and session checks are versioned, preventing older responses from overwriting newer login/logout outcomes.
- Logout is idempotent and CSRF-protected; repeated or expired-session logout cannot leave a stale client session.
- Public article payloads keep author email empty for anonymous readers and do not expose `is_staff`, `is_superuser` or other private account fields. Regression tests assert this.
- Platform-owner authority is an explicit active-superuser check on the backend, not all ADMIN/CREATOR roles and not frontend email logic.
- Primary-owner constraints and manager audit logging are retained.
- Public content caching uses React Query only for server-authorized data; authenticated queries are cleared on user change, and article detail cache keys include session scope.

## 6. Performance findings before and after changes

All timings below are **local development measurements** on the existing servers (`http://localhost:5173` and `http://localhost:8000`) using the live remote Supabase database read-only. They are not production measurements. The live backend is in `DEBUG=True`, and each database round trip to remote Supabase has visible network latency, which remains the dominant cost.

### Backend endpoint measurements (curl, existing local backend)

| Endpoint | Before | After | Status / response size after |
|---|---:|---:|---|
| `/api/v1/articles/` | 2.83 s, 4 queries | 2.77 s, 3 queries | 200, 754 bytes |
| `/api/v1/articles/<slug>/` | 4.00 s, 5 queries | 2.57 s curl; 2.23 s browser resource; 2 queries | 200, 930 bytes curl |
| `/api/v1/articles/<slug>/comments/` | 2.55 s, 2 queries | 2.34 s, 2 queries | 200, 468 bytes |
| `/api/v1/categories/` | 4.60 s, 7 queries (N+1) | 2.05 s, 1 query | 200, 1081 bytes |
| `/api/v1/community/discussions/` | 2.86 s, 2 queries | 2.89 s, 2 queries | 200, 448 bytes |
| `/api/v1/events/` | 2.27 s, 1 query | 2.17 s, 1 query | 200, 52 bytes |
| `/api/v1/products/` | 2.21 s, 1 query | 1.92 s, 1 query | 200, 52 bytes |
| `/api/v1/auth/me/` (anonymous) | 0.006 s, 401 | 0.0066 s curl; 10–19 ms browser; 401 | Expected anonymous session check |

### Browser journey measurements

- **Homepage:** 4 API requests observed: articles list (2771 ms), two promotion placements (2095 ms each, in parallel), and `/auth/me/` (19 ms, expected 401). The main hero and article content rendered; no duplicate requests were observed.
- **Articles listing:** 2 API requests observed: `/categories/` and `/articles/?page=1`; no duplicate article list request.
- **Direct article detail:** `/auth/me/` completed in 10 ms; article detail started at 410 ms and completed at 2644 ms (2233 ms resource duration), after which the article H1 and content were available. Comments and the related-article list started only after detail completed (at about 2673 ms) and finished later (about 5.0 s and 5.3 s); they did not block the main article content, but they remain secondary client-side requests.
- **Hover/focus prefetch:** article cards and the featured article now prefetch article detail on pointer hover or keyboard focus using `usePrefetchArticle`, with the same session-scoped query key and React Query's `staleTime` of 60 seconds, so clicks reuse an in-flight/fresh detail request without duplicate requests.
- **Studio dashboard and authenticated session restoration:** BLOCKED because no owner/reader credentials are available locally. No synthetic live account was created.

Remaining bottleneck: remote database round-trip latency per query. Reductions came from removing N+1 queries, avoiding the category count query for nested article categories, and using `select_related` / `prefetch_related`; query count is now 1 for categories, 2 for public article detail and 3 for article listing in regression tests. No database index or migration was added because the observed bottlenecks were query count and remote round trips, not a missing index.

## 7. API endpoints and database queries improved

- **Categories list/detail:** `CategoryListCreateView` / category detail annotate `public_article_count` in one query. `CategorySerializer` uses the annotated value; nested article categories use a compact `ArticleCategorySerializer` without the count query. Result: 7 queries to 1 for category listing.
- **Public article detail:** `ArticleDetailView` uses `select_related("author", "category", "required_membership_plan")` and `prefetch_related("tags")`. Result: 5 queries to 2.
- **Public article list:** list queryset uses related-object loading for author/category and avoids unnecessary work. Result: 4 queries to 3.
- **Creator/manager article list and detail:** querysets use `select_related` and tag prefetching.
- **Serializer payload:** nested article categories no longer calculate and return unused article counts; public author email remains blank for anonymous readers.
- **Frontend fetching:** in-flight `/auth/me/` deduplication; article detail prefetch on hover/focus; article detail no longer needs to refetch the full article list before rendering its content; existing pagination on collection endpoints was preserved (`page`/`page_size`, count/next/previous), while the small categories endpoint remains an unpaginated compact list.

## 8. Header and responsive navigation changes

`SiteHeader.tsx` was rewritten and `App.css` updated:

- **Desktop:** larger breakpoint change to 1280px; logo identity stays clear; navigation links use tighter consistent padding without overlap; Search, account actions and Become a member stay on one line with no awkward wrapping. Logged-out desktop shows Log in and Become a member.
- **Account menu:** authenticated users get an Account button opening a popover with identity, role label (Platform owner / Publication owner / Publication manager / Reader account), Studio only for authorized publication managers, Reader account, and Log out. The popover closes on outside click, Escape, route change or user change.
- **Tablet (768–1280px):** desktop navigation collapses into the accessible menu toggle while Search, Log in and compact Become a member remain usable; no overlapping controls and no horizontal overflow.
- **Mobile (≤760px):** primary header shows logo, Search and menu toggle. The drawer contains every destination, account identity/options or Log in, and Become a member. It uses focus management, Escape-to-close with focus return, closes on navigation, and avoids horizontal scrolling.
- **Auth state accuracy:** no Log out is rendered for logged-out visitors; while auth is resolving a neutral placeholder is shown; auth errors are shown once in the header with a retry action where appropriate.
- Existing light-purple navigation identity is preserved.

## 9. Files changed

Backend:

- `backend/apps/accounts/permissions.py`
- `backend/apps/accounts/serializers.py`
- `backend/apps/accounts/views.py`
- `backend/apps/accounts/models.py`
- `backend/apps/accounts/services.py`
- `backend/apps/articles/serializers.py`
- `backend/apps/articles/views.py`
- `backend/apps/accounts/tests.py`
- `backend/apps/articles/tests.py`

Frontend:

- `frontend/src/features/auth/apiClient.ts`
- `frontend/src/features/auth/authTypes.ts`
- `frontend/src/features/auth/authApi.ts`
- `frontend/src/features/auth/AuthContext.tsx`
- `frontend/src/features/articles/articleQueries.ts`
- `frontend/src/components/common/ArticleCard.tsx`
- `frontend/src/components/common/FeaturedArticle.tsx`
- `frontend/src/components/common/SiteHeader.tsx`
- `frontend/src/App.css`
- `frontend/src/components/common/SiteHeader.test.tsx`
- `frontend/src/features/auth/AuthContext.test.tsx`
- `frontend/src/features/auth/AuthGuards.test.tsx`
- `frontend/src/features/articles/components/ArticleAccessPanel.test.tsx`
- `frontend/src/features/articles/components/ArticleConversation.test.tsx`
- `frontend/src/pages/ArticlePaymentReturnPage.test.tsx`
- `frontend/src/pages/CommunityPage.test.tsx`
- `frontend/src/pages/MembershipPage.test.tsx`
- `frontend/src/pages/MembershipPaymentReturnPage.test.tsx`
- `frontend/src/pages/ReaderAccountPage.test.tsx`
- `frontend/src/pages/ReaderAuthPage.test.tsx`

No migration files were created (`makemigrations --check --dry-run`: no changes detected).

## 10. Backend tests

Command:

`DJANGO_SETTINGS_MODULE=config.test_settings .venv/Scripts/python.exe manage.py test apps.accounts apps.articles apps.studio apps.memberships apps.promotions apps.events apps.products --verbosity=1`

Result: **291 tests passed, 3 skipped, 0 failed.**

New/updated backend regression coverage includes:

- Profile field contract now includes `is_platform_owner`.
- Platform-owner flag is true only for the active superuser and false for primary owner, secondary manager, creator, reader and ordinary ADMIN.
- Active superuser can explicitly hold primary publication ownership; existing role/primary safeguards still pass.
- Repeated and unauthenticated logout returns 200 idempotently.
- Query-count regressions: category list and detail each 1 query with annotated count; public article detail 2 queries; public article list 3 queries.
- Public article responses have empty author email for anonymous readers and do not expose `is_staff`, `is_superuser` or the author's real email address.

## 11. Frontend tests

Command: `npx vitest run`

Result: **30 test files passed, 129 tests passed, 0 failed.**

Coverage added/updated includes:

- Logged-out header shows Log in and Become a member, never Log out.
- Loading state does not flash anonymous controls; resolved state does not flash Log in.
- Account menu shows Reader account and Log out; Studio appears only for publication managers; role labels distinguish platform owner, publication owner, publication manager and reader.
- Logout failure keeps the authenticated header and shows one error message.
- Mobile menu opens, focuses first item, closes on Escape and returns focus to the toggle; mobile navigation closes on route navigation.
- Login, logout and login as a different user update visible navigation; registration updates user state.
- Concurrent `getCurrentUser` calls share one fetch.
- Confirmed 401 on a protected request clears session and authenticated UI.
- `pageshow` with `persisted` revalidates session state.
- Existing guard, access panel, conversation, membership, payment-return and reader-account tests updated for the new profile field.

## 12. Lint and build results

- `npm run lint` (oxlint): **0 warnings, 0 errors**.
- `npm run build` (`tsc -b && vite build`): **passed**.
- Build note: Vite reports the existing large-chunk warning (JS bundle about 626 kB / 161 kB gzip). This is a remaining optimization opportunity, not a build failure.

## 13. Localhost browser verification

Used the existing servers, not duplicates: frontend `http://localhost:5173`, backend `http://localhost:8000`, in the local browser tab.

Verified:

1. Logged-out homepage loaded (`h1` visible: "Writing on power, culture and the lives we share.").
2. Logged-out navigation showed Search, Log in, Become a member and menu toggle; no Log out text or control.
3. Mobile viewport (390×844, effective content width 375): drawer opened from the menu button, listed all destinations plus Log in and Become a member, had no horizontal overflow (`scrollWidth === clientWidth`), focused the first link, closed with Escape and returned focus to the toggle, and closed on navigating to `/articles`.
4. Articles listing loaded and issued only categories + articles requests, with no duplicate article request.
5. Direct article detail loaded and displayed the article H1; no author email leaked into page text; no horizontal overflow.
6. Browser console showed only the expected anonymous `/auth/me/` 401 resource message; no application exception was observed. The 401 is the normal anonymous session check and is handled without stale authenticated UI.
7. Browser Back returned to the article detail with logged-out header still showing Log in/Become a member and no Log out.
8. Desktop 1440px: no header item overlaps, no wrapped buttons, no horizontal overflow; desktop nav visible.
9. Tablet 1024px and 768px: compact header with search, account links, Become a member and menu toggle; no overlaps and no horizontal overflow.
10. Homepage network observation: 4 API requests (articles, two promotion placements, `/auth/me/`), no duplicate API calls.

Not verified in browser (credentials unavailable; no live account changes made):

- Login, authenticated navigation, reader account, Studio access, refresh while logged in, navigation while logged in, logout, refresh after logout, and authenticated browser Back/Forward.
- Studio dashboard performance with authenticated access.
- Mobile authenticated drawer states in a real authenticated session (covered by component tests instead).

## 14. PASS / FAIL / BLOCKED for critical scenarios

| Critical scenario | Automated verification | Localhost browser | Status |
|---|---|---|---|
| Logged-out visitor never sees false Log out | PASS (`SiteHeader.test`, `AuthContext.test`) | PASS (home, mobile drawer, desktop, tablet, Back) | PASS |
| Successful reader login and failed login | PASS (`AuthContext.test`, reader auth tests) | BLOCKED — no credentials | BLOCKED (browser) |
| Session restoration after refresh | PASS (`AuthContext.test`) | BLOCKED — no credentials | BLOCKED (browser) |
| Successful logout / repeated logout | PASS (backend logout tests, `AuthContext.test`) | BLOCKED — no credentials | BLOCKED (browser) |
| Expired session and 401 handling | PASS (401 clears user/cache test) | BLOCKED — no credentials; anonymous 401 observed | BLOCKED (browser) |
| Transient network failure keeps valid session | PASS (`AuthContext.test`) | BLOCKED — no credentials | BLOCKED (browser) |
| Login as another user does not keep previous data/UI | PASS (`AuthContext.test`, query clearing) | BLOCKED — no credentials | BLOCKED (browser) |
| Browser Back/Forward does not restore stale auth UI | PASS (`pageshow persisted` test) | PASS for logged-out navigation; authenticated BLOCKED | PARTIAL / BLOCKED |
| CSRF-protected requests and logout | PASS (backend CSRF/logout tests) | BLOCKED — no login | BLOCKED (browser) |
| Platform owner permissions and metadata | PASS (backend + header role tests) | BLOCKED — no credentials | BLOCKED (browser) |
| Primary publication owner, secondary manager, reader, anonymous, unauthorized | PASS (backend tests and header/guard tests) | BLOCKED for authenticated states | BLOCKED (browser) |
| Frontend visibility agrees with backend permissions | PASS (guard/header tests) | BLOCKED for authenticated states | BLOCKED (browser) |
| Article detail latency and query reduction | PASS (query-count tests, local timings) | PASS (direct detail loaded; H1 present) | PASS |
| Collection endpoint query reduction / pagination | PASS (query-count tests, curl) | PASS (articles page) | PASS |
| No N+1 regression in important article endpoints | PASS (query-count regression tests) | PASS (observations) | PASS |
| Duplicate request elimination | PASS (`getCurrentUser` dedupe, prefetch design) | PASS for logged-out homepage/articles/detail requests | PASS |
| No cross-user cached data leak | PASS (auth-change clearing; session-scoped keys) | BLOCKED — no two-user login | BLOCKED (browser) |
| Public article responses hide private author data | PASS (JSON regression tests) | PASS (page had no email leak) | PASS |
| Community/events/products publication status and promotion dates | PASS (existing backend test suite) | BLOCKED for authenticated interaction; public API read-only checks via curl succeeded | PARTIAL |
| Reader account visible only to owner/managers | PASS (existing backend + reader page tests) | BLOCKED — no credentials | BLOCKED (browser) |
| Header desktop layout | PASS (component tests) | PASS (1440px, no overlaps/wrap/overflow) | PASS |
| Header tablet layout | PASS (component tests) | PASS (1024px, 768px, no overlaps/overflow) | PASS |
| Header mobile layout and accessible drawer | PASS (component tests) | PASS (390px open/close/focus/navigation/no overflow) | PASS |
| Header in reader/creator/manager/platform-owner states | PASS (component tests) | BLOCKED — no credentials | BLOCKED (browser) |
| Studio dashboard performance | Not applicable without credentials | BLOCKED — no credentials | BLOCKED |
| Lint, typecheck/build, full local tests | PASS (lint 0/0, build passed, 291 backend, 129 frontend) | Not browser-specific | PASS |

No scenario failed. The browser-only authenticated set is BLOCKED due to unavailable credentials, not because a test failed.

## 15. Pending migration or live account action requiring approval

None.

- No migration was necessary: the existing live superuser/primary-owner records already satisfy the explicit platform-owner and primary-owner checks, and `makemigrations --check --dry-run` reports no changes.
- No live account or Supabase row was modified, duplicated or reset.
- No migration was applied to Supabase.
- No environment secret was changed.
- No commit or push was made.

If full authenticated browser sign-off is required later, approval is needed only to supply authorised test credentials (or an approved isolated test environment/account path) without resetting the existing owner account. The manual Supabase backup at `C:\SupabaseBackups\creator-platform-dev\creator-platform-dev-20261216-162307.dump` has not had its restore verified.

## 16. Remaining risks and work

- **Authenticated browser verification remains blocked.** Login, refresh restoration, authenticated navigation, logout, reader account, Studio access and authenticated Back/Forward were covered by automated tests but not observed in a real logged-in browser session. Do not reset or alter the owner account to work around this.
- **Production performance is not measured.** Local dev timings include remote Supabase round-trip latency and Vite development overhead. Each endpoint still takes roughly 2 seconds locally for 1–3 remote queries; production latency should be measured on the real deployment and database path before claiming further speedups.
- **Secondary detail requests:** comments and related articles start after article detail completes. They do not block the main article H1, but on a slow connection they finish later (observed around 5–5.3 seconds). Further work could lazy-load or defer them if the product wants a stricter time-to-interactive budget.
- **Bundle size:** the existing main JS chunk is about 626 kB minified (161 kB gzip), triggering Vite's chunk-size warning. Route-level code splitting would reduce initial JS, but was outside the reported defects.
- **Backup restore untested:** the manual Supabase backup remains unverified; no restore was attempted.
- **Live data conversions:** only one published free article was present in the live dataset during checks, so authenticated and paid-content browser journeys could not be exercised against live data. Existing isolated backend tests continue to cover access modes, paywall boundaries, memberships, events, products, promotions and moderation behaviour.
