# Task 38 — Publication Workflow, Content Visibility and Platform Readiness Report

Date: 17 December 2026

## 1. Initial inspection findings

- The project is a Django REST Framework backend (`backend/`) and a React + Vite frontend (`frontend/`).
- Backend apps: `accounts`, `articles`, `studio`, `memberships`, `promotions`, `events`, `products`, and `core`.
- There is no separate `community` app. Reader comments and replies live in `apps.articles` (`ArticleComment`). Moderation lives in `apps.studio`.
- The article system already supported draft creation, editing, publishing, unpublishing, archiving, scheduling, the supplied editorial cover-image library and hosted image URLs, categories, existing tags, and all six access modes.
- The Studio already had working pages for the overview, articles, readers, memberships, transactions, community moderation, newsletter drafts/sending, events, products, and promotions.
- Incomplete areas found:
  - No file-upload backend. The supported image workflow is the editorial image library plus hosted image URLs.
  - No scheduled-publication runner is configured in the repository. The `publish_scheduled_articles` management command exists but must be scheduled on the deployment host.
  - Studio settings, sponsorships, and analytics are placeholder sections.
  - Reader account library, bookmarks, and profile editing are placeholders.
  - Terms of Service and Privacy Policy are placeholder pages.
  - Likes and reactions are not implemented.
  - Production newsletter delivery needs real SMTP/email provider settings.
  - Payments were left untouched as required.
- Issues found and fixed in this task:
  - Public article cards showed stale text saying reader responses were "not connected yet", and linked buttons opened a generic sign-in gate instead of the real article discussion.
  - The ParticipationGate dialog told signed-in readers that participation was "not connected yet".
  - The footer contained old "Demonstration site", "Social links coming soon", "Privacy policy coming soon" and "Terms coming soon" text.
  - The public article API exposed the author's email address, and the UI used that email as the public author name when no display name was set.
  - Studio community comment links used the wrong path format.
  - Studio article list preview links and unpublish action needed a dedicated regression test.
  - Studio API mapping lacked tests for mapped pagination and moderation fields.

## 2. Files changed

Backend:
- `backend/apps/articles/serializers.py`
- `backend/apps/articles/views.py`
- `backend/apps/articles/tests.py`
- `backend/apps/studio/serializers.py`
- `backend/apps/studio/tests.py`

Frontend:
- `frontend/src/components/common/ArticleParticipation.tsx`
- `frontend/src/components/common/SiteFooter.tsx`
- `frontend/src/features/auth/ParticipationGate.tsx`
- `frontend/src/features/articles/articleApi.ts`
- `frontend/src/features/articles/articleTypes.ts`
- `frontend/src/features/articles/articleUtils.ts`
- `frontend/src/pages/ArticlesPage.tsx`
- `frontend/src/pages/ArticleDetailPage.tsx`
- `frontend/src/features/studio/studioApi.ts`
- `frontend/src/features/studio/studioTypes.ts`
- `frontend/src/pages/StudioArticlesPage.tsx`
- `frontend/src/pages/StudioCommunityPage.tsx`
- `frontend/src/features/studio/studioApi.test.ts` (new)
- `frontend/src/pages/StudioArticlesPage.test.tsx` (new)
- `frontend/src/pages/StudioCommunityPage.test.tsx` (new)

Report:
- `TASK_38_PUBLICATION_WORKFLOW_AND_PLATFORM_READINESS_REPORT.md` (this file)

## 3. Backend changes

- Public article author serialization now hides author email from anonymous and non-owner readers. The email is still returned to the author and to publication managers.
- Studio community serialization now exposes the article slug and the current comment moderation fields used by the Studio moderation page.
- Article comment/discussion visibility and moderation behavior is covered by tests, including hidden comments, unpublished articles, restricted articles, and replies.
- Added or updated backend tests for the above changes and for owner/manager access, article creation, editing, publishing, scheduling, archiving, access modes, preview boundaries, and restricted content protection.

## 4. Frontend changes

- `ArticleParticipation` is now a real link to the article's conversation section ("Join the conversation"). Stale "not connected yet" text and non-existent like/reaction actions were removed.
- `ParticipationGate` no longer tells signed-in readers that participation is not connected.
- Public article cards and article detail no longer use an author email as a fallback public author name. They show the display name or "The Journal".
- Footer now links to the Privacy Policy and Terms pages instead of showing "coming soon" text.
- Article list mapping, Studio article list preview/unpublish actions, Studio community comment links, and Studio API mapping have regression tests.
- Unused references and TypeScript types were kept compatible with the existing API response shapes.

## 5. Article workflow verification, step by step

Automated backend and frontend tests verify these steps. Browser verification with a real owner session was blocked; see section 11.

| Step | Result | Evidence |
| --- | --- | --- |
| Owner logs in and reaches Studio | Partly verified by tests; browser BLOCKED | Auth guard and manager permission tests pass. No owner credentials were available for the browser. |
| Owner stays authenticated after refresh/navigation | Verified by automated auth tests; browser BLOCKED | AuthContext and AuthGuards tests pass. |
| Reader cannot access Studio | PASS in tests and browser | Browser: anonymous `/studio` redirects to `/login`. Auth guard tests pass. |
| Open article management | PASS in tests | StudioArticlesPage tests pass. |
| Create a new article with title, content, excerpt, category, tags, cover image, access mode, price/currency | PASS in tests | Article form test and backend article tests pass. |
| Save as draft | PASS in tests | Backend draft tests and form test pass. |
| Reopen and edit draft | PASS in tests | Backend update/permission tests pass. |
| Preview before publishing | PASS in tests and API behavior | Studio article list preview link test passes. Backend allows publication managers to read unpublished articles through the manager detail queryset. |
| Publish article | PASS in tests | Backend publish tests pass. |
| Unpublish article | PASS in tests | Frontend unpublish test and backend status tests pass. |
| Archive article | PASS in tests | Backend archive tests and Studio tests pass. |
| Reopen archived article | PASS in tests/design | Studio restores archived articles to Draft. |
| Schedule publication | PASS in tests; runner not configured | Backend schedule validation and tests pass. The deployment must run `publish_scheduled_articles`. |
| Invalid/incomplete article cannot be published | PASS in tests and validation | Backend tests for missing content and invalid access configuration pass. |
| No duplicate article on edit | PASS in design and tests | Updates use `PATCH /api/v1/creator/articles/<id>/`; no create is called for an existing article. |

## 6. Public visibility verification

- Backend tests confirm:
  - Published, publicly due articles appear in public list and detail views.
  - Draft, scheduled-before-time, and archived articles do not appear publicly.
  - Archived article direct detail is not public.
  - Editing updates the same record and does not create duplicates.
  - Unpublished/archived direct URLs do not expose the article.
- Browser verification with the existing running servers:
  - Homepage `/` loaded the featured published article area, with no broken images and no console errors beyond the expected anonymous `401` from `/auth/me/`.
  - Articles listing `/articles` loaded the published article and its "Join the conversation" link.
  - Direct article URL `/articles/e2e-comments-test-20261202-6627a5cd82` loaded correctly after a full browser navigation (refresh-style load).
  - Article title, subtitle, category, access badge, publication date, updated date, reading time, content, and conversation section matched the API response.
  - The existing live article is a temporary E2E article with two visible comments. Both comments and the reply structure were rendered.
- Author attribution now shows "By The Journal" because the live author record has no display name. The public API no longer exposes the author email.

## 7. Access-control verification

Backend tests pass for every existing access mode:

- `FREE`: readable without an account.
- `REGISTERED`: anonymous readers receive only the preview and are prompted to log in.
- `METERED_PREVIEW`: anonymous readers receive the published preview boundary only.
- `ONE_TIME_PURCHASE`: anonymous readers and non-owning readers receive only preview content.
- `MEMBERS_ONLY`: unauthorized readers do not receive full content.
- `MEMBER_OR_PURCHASE`: unauthorized readers do not receive full content.
- Preview boundaries are respected; missing or invalid preview boundaries cannot leak full content.
- Locked article content is not leaked through the public detail API.
- Existing membership and article-purchase entitlements still grant access as before.
- Readers cannot access creator endpoints.
- Author email is no longer exposed in public article responses.
- Comment endpoints require full article access where designed, and hidden comments are excluded publicly.

## 8. Studio feature verification

| Studio section | Verification | Notes |
| --- | --- | --- |
| Dashboard | PASS in tests | Metrics, revenue, recent readers, and recent community activity come from backend data. No hardcoded statistics found. |
| Articles | PASS in tests | Complete create/edit/publish/unpublish/archive/schedule workflow. |
| Memberships | PASS in tests | Manager-only views use backend membership and reader data. Payment logic untouched. |
| Transactions | PASS in tests | Manager-only. No provider secrets exposed. |
| Readers | PASS in tests | Manager-only list and detail history. Reader privacy boundaries covered by tests. |
| Promotions | PASS in tests | Create/edit/activate/deactivate and public visibility rules covered by backend tests. No conversion analytics invented. |
| Community | PASS in tests | Comment moderation, hiding, restoring, and hidden-content exclusion are tested. Article links fixed. |
| Events | PASS in tests | Create/edit/publish/unpublish/archive and ticket-type management tested. No ticket purchasing added. |
| Products | PASS in tests | Create/edit/publish/unpublish, availability, featured state, image handling tested. No checkout added. |
| Newsletter | PASS in tests; provider needed for production | Draft creation/editing/saving and one-time campaign sending with per-recipient provider results are implemented. Real delivery needs production email settings. Sending is synchronous; no retry queue or bounce webhook. |
| Settings / sponsorships / analytics | Incomplete placeholders | These routes show "Coming soon" content only. No fake settings were added. |

## 9. Public page verification

Browser checks with the running frontend on `http://localhost:5173` and backend on `http://localhost:8000`:

| Page | Result | Notes |
| --- | --- | --- |
| Home `/` | PASS | Loads articles and promotions regions. No broken images, no horizontal overflow. |
| Articles `/articles` | PASS | Listing consumes backend data. Search, category, featured filters exist. |
| Article detail `/articles/:slug` | PASS | Direct URL reload works. Correct title, category, access badge, dates, content, and comments. |
| About `/about` | PASS (temporary copy) | Page works. It states the introduction is temporary. |
| Community `/community` | PASS | Uses the discussions API. |
| Membership `/membership` | PASS | Empty-state message appears when no active plans exist. |
| Events `/events` | PASS | Empty state works. |
| Products `/products` | PASS | Empty state works. |
| Offers `/offers` | PASS | Loads creator offerings. |
| Login `/login` | PASS | Form renders. |
| Register `/register` | PASS | Form renders. |
| Forgot password `/forgot-password` | PASS (informational) | Page renders. Real email delivery needs production email settings. |
| Reader account `/account` | Blocked in browser, covered by tests | Requires login. Placeholder sections are clearly labelled as unavailable. |
| Terms `/terms-of-service` | Placeholder | Page loads and says terms are not published yet. |
| Privacy `/privacy-policy` | Placeholder | Page loads and says the policy is being prepared. |
| Unknown route | PASS | 404 page renders. |
| Studio `/studio` while anonymous | PASS | Redirects safely to login. |

Responsive checks:
- Desktop and mobile width `390x844` checked on the public pages.
- No horizontal overflow was detected on any checked public page at mobile width.
- No broken images were found on checked pages.
- Browser console showed only expected anonymous `401` responses for `/api/v1/auth/me/`.

## 10. Tests, lint and build results

Backend (isolated SQLite via `config.test_settings`, no live database writes):

```text
Ran 285 tests in 7.770s
OK (skipped=3)
```

Commands run:
- `DJANGO_SETTINGS_MODULE=config.test_settings .venv/Scripts/python.exe manage.py test apps.accounts apps.articles apps.studio apps.memberships apps.promotions apps.events apps.products --verbosity=1`

Frontend:

```text
oxlint: Found 0 warnings and 0 errors
Vitest: 30 test files passed, 124 tests passed
Production build: tsc -b && vite build passed
```

The build reports one large-chunk warning (main JS chunk about 623 kB); the build succeeds.

## 11. Localhost browser verification

Servers used:
- Existing frontend: `http://localhost:5173`
- Existing backend: `http://localhost:8000`

Results:

- Anonymous public pages: PASS (see section 9).
- Anonymous Studio protection: PASS. `/studio` redirects to `/login`.
- Public article display and direct URL refresh: PASS.
- Mobile layout and overflow checks: PASS.
- Public article API response and comment count: PASS.
- **Authenticated owner/manager article workflow: BLOCKED.**
  - Reason: No valid owner or publication-manager credentials were available in the environment. `backend/.env` contains only deployment settings (`ALLOWED_HOSTS`, `DATABASE_URL`, `DEBUG`, `FRONTEND_URL`, `SECRET_KEY`) and no owner login.
  - No live account was created, changed, or used to bypass this.
  - The article create/edit/preview/publish/unpublish/archive workflow is therefore verified by automated backend API tests and frontend component tests, not by an authenticated browser session.
  - To complete the mandatory browser journey, provide a valid publication-owner login (or run the journey yourself while signed in) and repeat the steps in Phase 7.

## 12. Outstanding bugs

- None known from the checks run.
- One environment issue: without a configured scheduler, scheduled articles stay `SCHEDULED` until `publish_scheduled_articles` is run.
- The live backend test article and two comments visible publicly are existing live records. They were only read, not modified.

## 13. Incomplete features

- Studio settings page: placeholder only.
- Studio sponsorships and analytics sections: placeholder only.
- Reader account reading library, bookmarks, and profile editing: placeholder only.
- Terms of Service and Privacy Policy content: placeholders.
- About page copy: explicitly temporary copy.
- Likes and reactions: not implemented.
- Direct file upload for cover images: not implemented; editorial image library and hosted URLs are the supported workflow.
- Newsletter production delivery depends on configured email provider settings; delivery/bounce webhooks and a retry queue are not implemented.
- Payments (tickets, products, memberships, article purchases) are postponed and were not changed.

## 14. Migrations created but not applied

None. No new model fields were added and no new migration files were created. No migrations were applied to Supabase.

## 15. Tests blocked by missing credentials or external services

- Authenticated owner/manager browser journey: blocked by unavailable owner credentials.
- Authenticated reader pages and reader comment posting in the browser: blocked by unavailable reader credentials.
- Real payment/checkout flows: out of scope and not run.
- Real newsletter email delivery: requires production email provider settings; not tested against a real provider.
- Scheduled-publication runner: not configured on the host; the command was not scheduled.

## 16. Safety confirmation

- No live records were created, edited, or deleted. The live database was used only for read-only public API and browser checks.
- No destructive SQL was run.
- No migrations were applied to Supabase.
- No production credentials or environment files were changed.
- No real payments were made.
- No test accounts were created in the live database.
- Nothing was committed or pushed.

## Feature-status table

| Feature | Backend status | Frontend status | Browser verification | Remaining work |
| --- | --- | --- | --- | --- |
| Owner/manager authentication | Complete; tests pass | Complete; tests pass | BLOCKED (no owner credentials) | Run authenticated browser journey with valid owner login |
| Studio article draft create/edit | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Article publish/unpublish/archive | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Article scheduling | Complete; command exists | Complete; tests pass | BLOCKED/Not configured | Configure deployment scheduler |
| Public article listing/detail | Complete; tests pass | Complete; tests pass | PASS (existing published article) | None |
| Article access modes and previews | Complete; tests pass | Complete; tests pass | Anonymous free article PASS; locked modes via tests | Browser check of locked modes with accounts if needed |
| Author privacy (email hidden publicly) | Complete; test added | Complete; tests pass | PASS | None |
| Studio dashboard | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Studio readers and memberships | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Studio transactions | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Studio community moderation | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Public community page | Complete; tests pass | Complete; tests pass | PASS | None |
| Studio newsletter drafts/sending | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Production email provider configuration |
| Studio events and ticket types | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Public events | Complete; tests pass | Complete; tests pass | PASS (empty state) | Populate live events if desired |
| Studio products | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Public products | Complete; tests pass | Complete; tests pass | PASS (empty state) | Populate live products if desired |
| Studio promotions | Complete; tests pass | Complete; tests pass | BLOCKED (owner login required) | Authenticated browser verification |
| Public offers/promotions | Complete; tests pass | Complete; tests pass | PASS (empty state) | Populate live promotions if desired |
| About page | Not applicable | Temporary copy | PASS | Replace with final creator copy |
| Reader account auth pages | Complete; tests pass | Complete; tests pass | Login/register/forgot PASS (render) | Authenticated reader browser check |
| Reader account library/bookmarks/profile | Not implemented | Placeholder | Placeholder observed via tests | Implement if required |
| Terms and Privacy pages | Not implemented | Placeholder | Placeholder pages load | Publish real legal content |
| Studio settings/sponsorships/analytics | Not implemented | Placeholder | — | Implement if required |
| Payments | Untouched by instruction | Untouched by instruction | Not tested | Separate future task |
| Scheduler runner | Command exists | Not applicable | Not configured | Configure deployment scheduler |
