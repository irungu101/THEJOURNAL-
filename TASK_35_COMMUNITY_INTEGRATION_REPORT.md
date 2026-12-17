# TASK 35 — COMMUNITY PAGE AND READER DISCUSSION INTEGRATION REPORT

Date: 2026-12-16

## 1. Initial findings

- The public Community page (`frontend/src/pages/CommunityPage.tsx`) was static. It showed sample articles as "discussion starters", a poll preview and a Q&A placeholder, with captions that said the content was a preview.
- Existing discussion models already existed:
  - `ArticleComment` in `backend/apps/articles/models.py` has `article`, optional `parent` (replies), `author`, `author_name`, `content`, `status` (`PUBLISHED` / `HIDDEN`), moderation fields and timestamps.
- Existing discussion APIs:
  - `GET, POST /api/v1/articles/<slug>/comments/` lists published top-level comments and published replies for published articles, and creates comments/replies. It requires full article access to read, and an active `READER` account to write. Anonymous users can read free-article discussions but cannot post.
  - Studio moderation endpoints: `GET /api/v1/studio/community/comments/` and `POST /api/v1/studio/community/comments/<pk>/moderate/` (PublicationManager only).
- The article detail page already has a full discussion UI in `ArticleConversation.tsx`, including reply forms, login prompts, empty/loading/error states and reader-role checks.
- There was no public, site-wide discussion feed endpoint.
- Live migration check from previous review: `articles.0006` is not applied on Supabase. `/api/v1/articles/` returns HTTP 500: `column articles_article.price does not exist`.
- The running local servers were used. No duplicate server was started.

## 2. Existing functionality reused

- `ArticleComment` model, `PUBLISHED`/`HIDDEN` moderation status, and existing comment/reply creation flow.
- Existing `Article.objects` status and access fields (`PUBLISHED`, `published_at`, `access_type`).
- Existing article comment serializer author display approach (display name or stored author name, never email).
- Existing DRF `StandardResultsSetPagination` (page size 12, `page_size` query parameter, max 50).
- Existing frontend `getJson`, `ApiError`, React Query patterns, auth `useAuth`, `getAuthPath` safe return paths, design tokens and comment avatar styling.
- Existing Studio Community moderation page was inspected and left unchanged.

## 3. Backend changes

Added a read-only community discussion feed endpoint:

- New `CommunityDiscussionListView` in `backend/apps/articles/views.py`.
  - `AllowAny` permission; GET only (POST returns 405).
  - Filters comments to:
    - `status = PUBLISHED`
    - `parent is null` (top-level discussions only; replies are not listed as separate feed items)
    - article `status = PUBLISHED`
    - article `published_at <= now`
    - article `access_type = FREE` (matches anonymous public discussion visibility, so restricted/members-only discussion content is not exposed on the public feed)
  - Annotates real published reply count with `Count` and a `PUBLISHED` reply filter, so hidden replies are not counted.
  - Uses existing `StandardResultsSetPagination`.
  - Orders newest first by `created_at`, then `pk`.
- New `CommunityDiscussionSerializer` in `backend/apps/articles/serializers.py`.
  - Returns `id`, `author_name`, `content`, `created_at`, `reply_count`, and `article` with `slug`, `title`, and `category` (`name`, `slug`).
  - Does not expose author email, user id, moderation fields or article content.
- Route added in `backend/apps/articles/urls.py`: `community/discussions/` under `/api/v1/`.
- No database schema change. No migration created.
- Existing comment creation, reply and moderation code was not modified.

## 4. Frontend changes

- Rewrote `frontend/src/pages/CommunityPage.tsx` to use the new API.
  - Removed all sample article discussion starters, poll preview and Q&A placeholder content.
  - Added heading and a real recent discussion feed.
  - Each feed item shows category, reader display name/avatar initial, timestamp, comment content, real reply count, and a link to the article conversation anchor (`/articles/<slug>#conversation`).
  - Added loading state, error state with retry, empty state and page-based Previous/Next pagination.
  - Anonymous visitors see Log in and Create a reader account links with safe return path `/community#discussions`.
  - Authenticated readers do not see the anonymous login prompt.
  - Error message uses a friendly fallback for server errors (HTTP 5xx) and shows API messages for client errors.
- Added `useCommunityDiscussions` hook in `frontend/src/features/articles/articleQueries.ts`.
- Added `getCommunityDiscussions` in `frontend/src/features/articles/articleApi.ts`.
- Added `CommunityDiscussion` and `CommunityDiscussionListResponse` types in `frontend/src/features/articles/articleTypes.ts`.
- Added query key in `frontend/src/features/articles/articleQueryKeys.ts`.
- Added responsive feed styles in `frontend/src/App.css` using existing colors, fonts and comment avatar classes.
- No authentication, ownership, Paystack, membership, purchase, events or products code was changed.

## 5. API endpoints

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/community/discussions/?page=1&page_size=12` | Public (read only) | Paginated recent top-level discussions on published free articles, with real published reply counts and article/category details |
| POST | `/api/v1/community/discussions/` | Not allowed | Returns 405; discussions are created only through the existing article comment endpoint |

Existing endpoints unchanged:
- `GET, POST /api/v1/articles/<slug>/comments/`
- `GET /api/v1/studio/community/comments/`
- `POST /api/v1/studio/community/comments/<pk>/moderate/`

## 6. Files changed

Created:
- `frontend/src/pages/CommunityPage.test.tsx`
- `TASK_35_COMMUNITY_INTEGRATION_REPORT.md`

Modified:
- `backend/apps/articles/views.py` — added community discussion read-only view.
- `backend/apps/articles/serializers.py` — added community discussion serializer.
- `backend/apps/articles/urls.py` — added feed route.
- `backend/apps/articles/tests.py` — added `CommunityDiscussionFeedAPITests` with 9 tests.
- `frontend/src/pages/CommunityPage.tsx` — replaced static page with API-driven feed.
- `frontend/src/features/articles/articleTypes.ts` — added feed types.
- `frontend/src/features/articles/articleApi.ts` — added feed request method.
- `frontend/src/features/articles/articleQueries.ts` — added feed query hook and exports.
- `frontend/src/features/articles/articleQueryKeys.ts` — added feed query key.
- `frontend/src/App.css` — added feed styles and mobile adjustments.

## 7. Tests and exit codes

Backend tests use isolated SQLite via `--settings=config.test_settings`.

| Command | Result | Exit code |
|---|---|---|
| `.venv/Scripts/python.exe manage.py test apps.articles.tests.CommunityDiscussionFeedAPITests apps.articles.tests.ArticleCommentAPITests --settings=config.test_settings` | 13 tests passed, OK | 0 |
| `.venv/Scripts/python.exe manage.py test apps.accounts apps.core apps.articles apps.events apps.memberships apps.products apps.promotions apps.studio --settings=config.test_settings` | Ran 285 tests, OK (skipped=3) | 0 |
| `.venv/Scripts/python.exe manage.py check --settings=config.test_settings` | System check identified no issues (0 silenced) | 0 |
| `.venv/Scripts/python.exe manage.py makemigrations --check --dry-run --settings=config.test_settings` | No changes detected | 0 |

Backend tests cover:
- Published free-article discussions appear with article title, slug, category, reader display name, timestamp and real published reply count.
- Hidden comments, hidden parents/replies, draft article discussions, and restricted (`REGISTERED`) article discussions are excluded.
- Pagination works; replies are not listed as separate top-level feed items; hidden replies are not counted.
- Feed is read-only: anonymous POST returns 405; authenticated PATCH returns 404; no data changes.
- Existing comment creation endpoint still creates a comment and it appears in the feed.
- Existing article comment tests still pass unchanged.

Frontend tests:

| Command | Result | Exit code |
|---|---|---|
| `npx.cmd vitest run src/pages/CommunityPage.test.tsx` | 1 file, 6 tests passed | 0 |
| `npm.cmd run test` | 27 files, 120 tests passed | 0 |

Frontend tests cover loading, real feed rendering, article link href, reply counts, empty state, error retry, anonymous login/register prompts, authenticated reader state, and pagination. Existing `ArticleConversation` tests confirm existing comment and reply UI behavior still works.

## 8. Lint and build results

| Check | Result | Exit code |
|---|---|---|
| `npm.cmd run lint` | 0 warnings, 0 errors (126 files) | 0 |
| `npm.cmd run build` | `tsc -b && vite build` succeeded; JS 623.17 kB (gzip 160.64 kB), CSS 125.93 kB (gzip 20.21 kB); existing >500 kB chunk warning remains | 0 |

## 9. LOCALHOST VERIFICATION

Servers checked already running:
- Frontend: `http://localhost:5173/` (PID 18304, Vite).
- Backend: `http://127.0.0.1:8000/` (Django runserver; the reloader restarted after backend file changes).
- No duplicate server was started.

### Page visited
- `http://localhost:5173/community` in an incognito browser tab.
- Login link destination `http://localhost:5173/login?next=%2Fcommunity%23discussions`.
- Checked at desktop width and at 390 × 844 mobile width.
- Browser tab was closed after verification.

### Visible changes confirmed
- The old sample discussion starters, poll preview and Q&A placeholder are gone.
- Page shows the heading "The conversation is just getting started." and the "Recent discussions" section with the new editorial description.
- Anonymous login prompt is visible with "Log in" and "create a reader account" links.
- Error state is visible: "The discussion feed could not be loaded. Please try again." with a "Try again" button.
- Feed cards could not be seen because the live API returned HTTP 500 (see blocker below).

### API requests and responses
- Browser network: `GET http://localhost:5173/api/v1/community/discussions/?page=1&page_size=12` → HTTP 500.
- Backend direct request: `GET http://127.0.0.1:8000/api/v1/community/discussions/` → HTTP 500.
- Exact backend error: `ProgrammingError: column articles_article.price does not exist`.
- Cause: migration `articles.0006_article_currency_article_price` is not applied on live Supabase. This task did not apply it or bypass it.
- `/api/health/` → 200. `/api/v1/auth/me/` → 401 for anonymous visitor (expected).
- Clicking "Try again" sent another `GET /api/v1/community/discussions/?page=1&page_size=12` → 500, as expected while the migration is unapplied.

### Browser console results
- No JavaScript runtime errors from the page.
- Expected network resource errors: two 401 responses from `/api/v1/auth/me/` (anonymous session check) and 500 responses from the community discussions request.
- Vite HMR reported `[vite] connected.` and reloaded the updated `CommunityPage.tsx` and `articleQueryKeys.ts`.

### User interactions tested
- Opened `/community` and confirmed the updated page renders.
- Clicked "Try again" and confirmed the request repeats and the error state remains.
- Clicked "Log in" and confirmed navigation to `/login?next=%2Fcommunity%23discussions` with the return path preserved.
- Resized viewport to 390 × 844: `innerWidth` 390, document `scrollWidth` 375, so no horizontal overflow; error alert and both auth links remain present.
- Article links, authenticated feed view, reply counts and pagination could not be tested in the browser because no discussion items could load from the live API.

### Overall localhost status
- Page shell, HMR update, anonymous login prompt, error state, retry interaction, login navigation and mobile layout: **PASS**.
- Browser verification of real discussion feed content, article links and reply activity on localhost: **BLOCKED** by unapplied Supabase migration `articles.0006`.
- Authenticated reader workflow on localhost: **BLOCKED** by missing reader credentials and the rule against creating live accounts. It is covered by automated tests with mocked API responses only.

Frontend rendering success is separate from backend/database success: the frontend correctly displays the new page and its error state, but live discussion data cannot load until the migration is applied.

## 10. Browser and network results summary

| Check | Result |
|---|---|
| `/community` loads on localhost and shows new UI | PASS |
| HMR detects frontend changes | PASS |
| Anonymous login/register prompt and links | PASS |
| Error state and retry request | PASS |
| Mobile layout has no horizontal overflow | PASS |
| Live feed cards, article links, reply counts on localhost | BLOCKED (`articles.0006` unapplied; HTTP 500) |
| Authenticated reader view in browser | BLOCKED (no reader credentials; no live account creation allowed) |

## 11. Known limitations

- The public feed shows only top-level discussions on published `FREE` articles. This keeps the public feed consistent with anonymous discussion visibility; comments on `REGISTERED` and other restricted articles are not exposed publicly.
- The feed shows a published reply count, not reply text. Readers follow the article link to read and join the full thread on the article page.
- If a top-level comment is visible but its parent article later becomes restricted or unpublished, the feed excludes it. Existing article page behavior is unchanged.
- Pagination uses Previous/Next page controls, not infinite scroll.
- The existing Studio Community page still shows the outdated notice "Comment submission is not enabled yet." and links comments by article title instead of slug. This task did not change Studio; it is a cleanup candidate.
- Existing pre-Community CSS classes for the old poll/Q&A sections remain in `App.css` unused. No visual issue was seen.

## 12. Database and infrastructure blockers

- **BLOCKED:** Live `GET /api/v1/community/discussions/` returns HTTP 500 because Supabase migration `articles.0006_article_currency_article_price` is not applied: `column articles_article.price does not exist`. The same blocker affects `/api/v1/articles/`, `/api/v1/events/` and `/api/v1/products/` as documented in the prior review. Do not apply migrations without an approved deployment step.
- **BLOCKED:** Browser verification of real discussion feed data, article links, reply counts and pagination needs the migration applied and real published discussions in Supabase.
- **BLOCKED:** Authenticated reader and Studio moderation browser checks need valid accounts and live data; creating live accounts or records is prohibited.
- No live Supabase records, schema, settings or environment files were changed. No migration was applied. No commit or push was made.

## 13. Recommended next task

Apply the pending migrations in a safe deployment step first (backup, PostgreSQL staging check, apply in order `accounts.0004` → `articles.0006` → `studio.0001` → `events.0001` → `products.0001`), then re-run the localhost verification for `/community` to confirm real feed cards, article links and reply counts. After that, fix `StudioCommunityPage.tsx` to link comments by article slug and replace its outdated comment-submission notice.
