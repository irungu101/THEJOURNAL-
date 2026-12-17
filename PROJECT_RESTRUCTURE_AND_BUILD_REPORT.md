# PROJECT RESTRUCTURE AND BUILD REPORT

Date: 2026-12-16
Companion document: `PROJECT_MASTER_REVIEW_AND_ROADMAP.md`

---

## 1. What was actually changed

One bounded implementation task was completed after the project-wide review:

**Connect the public homepage to the backend article API and remove static sample-article defaults.**

Concrete changes:
1. `frontend/src/pages/HomePage.tsx`
   - Replaced the static `publishedArticles` import from `features/articles/data.ts` with the existing `useArticles` query (`{ pageSize: 12, ordering: '-published_at' }`).
   - Maps API results through the existing `toArticleCardData` helper.
   - Lead essay is the first API article marked featured, otherwise the first API article; remaining articles populate "Latest writing".
   - Added loading, error with "Try again" retry, empty and success states for the article area. Removed the "fictional sample story / sample selection" captions.
   - Removed the `.slice(0, 3)` legacy cap logic is not present; all fetched (up to 12) latest articles show, consistent with the earlier homepage improvement.
   - Promotions, hero, about, community, membership and newsletter sections are unchanged.
2. `frontend/src/components/common/FeaturedArticle.tsx`
   - Removed the silent fallback to the static sample `featuredArticle`; it now renders only the article passed by the caller (returns `null` if absent).
   - Imports `formatArticleDate` from `features/articles/articleUtils.ts` instead of `data.ts`.
3. `frontend/src/components/common/ArticleCard.tsx`
   - Imports `formatArticleDate` from `features/articles/articleUtils.ts` instead of `data.ts` (removes duplicate date formatter dependency).
4. `frontend/src/features/articles/data.ts`
   - Removed the duplicate `formatArticleDate` export. The sample `articles` dataset remains because `CommunityPage.tsx` still uses it; this was not changed to keep the task bounded.
5. `frontend/src/pages/HomePage.test.tsx` (new)
   - Five tests with mocked queries/components: loading state, API featured + latest rendering with no sample captions, fallback first-article lead, error + retry, and empty state.

No backend, database, migration, authentication, ownership, payment, membership, event/product, environment or dependency files were changed. No files other than `HomePage.test.tsx`, the four source edits above, and the two reports were created; no project files were deleted. No commits or pushes were made.

---

## 2. Why each change was necessary

- The pitch (pages 3 and 4) defines the curated homepage as the publication's centre. The previous homepage ignored the backend articles API that already existed (and which `ArticlesPage` and `ArticleDetailPage` already used), so the creator's published articles never appeared on the homepage; only fictional sample stories did.
- `FeaturedArticle` defaulting to a sample story when no article was passed hid API failure or absence and could show fictional content as real publication content. Removing the fallback makes the homepage honest.
- Two identical date formatters existed (`data.ts` and `articleUtils.ts`). Article cards and featured article now use the single utility implementation.
- `HomePage` had no tests; the new tests cover the exact state branches introduced and protect against regression to static sample content.

The review itself identified additional issues (live migrations, Studio community link/copy, missing Studio settings, etc.) that were deliberately **not** changed because they are either prohibited (live database changes) or outside this single bounded task.

---

## 3. Files created, modified or removed

### Created
- `frontend/src/pages/HomePage.test.tsx`
- `PROJECT_MASTER_REVIEW_AND_ROADMAP.md`
- `PROJECT_RESTRUCTURE_AND_BUILD_REPORT.md`

### Modified
- `frontend/src/pages/HomePage.tsx`
- `frontend/src/components/common/FeaturedArticle.tsx`
- `frontend/src/components/common/ArticleCard.tsx`
- `frontend/src/features/articles/data.ts`

### Removed
- None.

### Temporary
- A temporary `.tmp-review/` directory was created to extract text from the uploaded presentation and was removed afterwards. No temporary files remain.

---

## 4. Tests and actual exit codes

All commands were run against the existing local project. Backend tests used `--settings=config.test_settings` (isolated SQLite); live Supabase was not used or modified.

| Command | Exit code | Actual result |
|---|---|---|
| `cd frontend && npx.cmd vitest run src/pages/HomePage.test.tsx` | **0** | 1 file passed, **5 tests passed** |
| `cd frontend && npm.cmd run test` | **0** | **26 files passed, 114 tests passed** |
| `cd frontend && npm.cmd run lint` | **0** | Found **0 warnings and 0 errors** (125 files, 116 rules) |
| `cd frontend && npm.cmd run build` | **0** | `tsc -b && vite build` succeeded; JS `dist/assets/index-CKIpuuO-.js` 630.39 kB (gzip 163.68 kB), CSS 123.35 kB; existing >500 kB chunk-size warning |
| `cd backend && .venv/Scripts/python.exe manage.py test apps.accounts apps.core apps.articles apps.events apps.memberships apps.products apps.promotions apps.studio --settings=config.test_settings` | **0** | **280 tests, OK (skipped=3)** — skipped tests are PostgreSQL-specific, not failures |
| `cd backend && .venv/Scripts/python.exe manage.py check --settings=config.test_settings` | **0** | System check identified no issues (0 silenced) |
| `cd backend && .venv/Scripts/python.exe manage.py makemigrations --check --dry-run --settings=config.test_settings` | **0** | No changes detected |

Note: backend tests were run after the frontend-only change; the frontend change does not alter backend behaviour. The backend suite output initially printed `Found 280 test(s).` then ended `Ran 280 tests in 10.504s / OK (skipped=3)`.

---

## 5. Build and lint results

- Lint: PASS (exit 0), 0 errors/0 warnings.
- Build: PASS (exit 0). TypeScript project build and Vite production build succeeded.
- Existing bundle-size warning remains: main JS chunk 630.39 kB > 500 kB. This is pre-existing and not caused by the change (prior report showed 630.13 kB).

---

## 6. Browser verification

Runtime servers were used as-is (already running): frontend `http://localhost:5173/`, backend `http://127.0.0.1:8000/`. No server was started or stopped. No secrets or credentials were read.

| Verification item | Result | Evidence |
|---|---|---|
| Frontend root reachable | **PASS** | `curl http://localhost:5173/` → HTTP 200 |
| Backend health reachable | **PASS** | `GET /api/health/` → HTTP 200 `{"status":"ok","database":"connected","api_version":"v1"}` |
| Homepage now calls the articles API | **PASS** | Incognito preview browser loaded `http://localhost:5173/`; network log showed `GET /api/v1/articles/?ordering=-published_at&page_size=12 → 500 (Fetch)` (because live migration is missing) and promotions calls `→ 200`. Page text showed "Loading the latest writing…" for the lead area instead of a sample story or "fictional sample" caption. |
| Homepage has no sample story content | **PASS** | Page text after change contains no "fictional sample story"/sample selection caption and no sample article card; the headline/lead area is in loading state because the live API fails. |
| Homepage error/empty/success states | **PASS (automated only)** | Covered by `HomePage.test.tsx` (5 tests). In the hidden preview tab, React Query left the failed request in `fetchStatus: "paused"` during retry, so the live page stayed in loading state; this also affected the pre-existing `/articles` page in the same tab. A normal visible browser check is recommended. |
| Live public article listing (`/api/v1/articles/`) | **BLOCKED** | HTTP 500; Django error `column articles_article.price does not exist`. Migration `articles.0006_article_currency_article_price` is unapplied on Supabase. |
| Live public events endpoints | **BLOCKED** | `GET /api/v1/events/` → HTTP 500; `events.0001_initial` unapplied. |
| Live public products endpoints | **BLOCKED** | `GET /api/v1/products/` → HTTP 500; `products.0001_initial` unapplied. |
| Live categories/plans/promotions endpoints | **PASS** | `/api/v1/categories/` 200; `/api/v1/memberships/plans/` 200 `[]`; `/api/v1/promotions/` 200 empty results. |
| Studio API unauthenticated gate | **PASS** | `GET /api/v1/studio/dashboard/` → 403; `GET /api/v1/auth/me/` → 401. |
| Authenticated Studio browser flows | **BLOCKED** | No manager credentials; creating accounts in Supabase is prohibited; live migrations not allowed. |
| Console/network failures | **Observed as expected for current environment** | Only expected 401s for anonymous `/api/v1/auth/me/`, one 500 from articles API (missing live column), and third-party font/QalaDesk widget 200/304s. No JavaScript errors. |

The browser preview tab was closed after checks.

---

## 7. Remaining defects

From the master review, unchanged by this task:

1. **CRITICAL:** Live Supabase migration gap (see Section 8). Public articles, events, products and newsletter/invitation flows fail live until applied.
2. **HIGH:** `CommunityPage.tsx` still renders static sample articles and preview gating; `ArticleParticipation.tsx` still says reader responses are not connected, while article comments are implemented.
3. **MEDIUM:** `StudioCommunityPage.tsx` links to `/articles/${comment.articleTitle}` instead of the article slug, and its notice claims comment submission is not enabled.
4. **MEDIUM:** `/studio/analytics`, `/studio/sponsorships`, `/studio/settings` are `StudioSectionPage` placeholders.
5. **MEDIUM:** No creator UI for publication settings/account/manager administration, password change, or profile editing.
6. **MEDIUM:** No ticket checkout or product checkout; ticket stock is not decremented.
7. **LOW:** Stray root `src/features/auth/AuthContext.tsx` dead duplicate; unused demo access helpers in `features/articles/access.ts`; unused `publishedArticles`/`featuredArticle` exports in `features/articles/data.ts`.
8. **LOW:** `docs/backend-foundation.md` password recovery description is stale (backend now implements it).
9. **LOW:** Hidden/background browser tab caused React Query to pause retries; normal visible browser verification is needed for the live error-state rendering.

---

## 8. Unapplied migrations (verified read-only via `showmigrations --plan`)

- `accounts.0004_publicationmanagerauditlog_accountactiontoken`
- `articles.0006_article_currency_article_price`
- `events.0001_initial`
- `products.0001_initial`
- `studio.0001_initial`

No migration was generated, edited, applied, faked or rolled back in this session. See the master report Section 5 for the safe deployment plan (backup, PostgreSQL staging test, ordered apply, cache table, smoke tests).

---

## 9. Blockers

- Live database migrations not applied (prohibited by operating rules).
- Paystack keys/webhook secret not configured in this environment (per earlier report; not re-read now to avoid exposing credentials).
- SMTP provider/credentials not configured; local email is console backend.
- No scheduler running `publish_scheduled_articles`.
- No PublicationManager credentials available for authenticated live verification; creating live test accounts is prohibited.
- Production throttle cache table `creator_platform_throttle_cache` not created.

---

## 10. Next recommended task

**Highest priority is operational, not code: complete the safe migration deployment (P0).** Back up Supabase, test all five pending migrations on an isolated PostgreSQL/staging database, apply in the reviewed order (`accounts.0004` → `articles.0006` → `studio.0001` → `events.0001` → `products.0001`), create the production throttle cache table, and re-run live smoke checks (`/api/v1/articles/`, `/api/v1/events/`, `/api/v1/products/`, newsletter subscribe, Studio login with an existing manager account).

**Next safe code task after that:** fix the Studio community page article links/copy (`StudioCommunityCommentSerializer` + `StudioCommunityPage`) and replace the static preview on `CommunityPage` with real publication data, then add publication settings backed by `CreatorProfile` so the creator can manage publication identity without a developer.

No commits or pushes were made. Live Supabase data was not changed.
