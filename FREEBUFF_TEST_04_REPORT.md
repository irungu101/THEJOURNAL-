# FREEBUFF TEST 04 — LOGIN, LOGOUT AND BROWSER HISTORY VERIFICATION REPORT

Project: `C:\Users\irung\creator-platform`
Date: 2026-12-16
Mode: Verification only (plus this report file). No application code changed.

---

## 1. Environment and accounts used

- Local frontend dev server: `http://localhost:5173` — responded HTTP 200.
- Local backend API: `http://127.0.0.1:8000` — `/api/health/` responded HTTP 200.
- Browser: incognito Chrome tab opened to the local site (no existing session/cookies). The tab was closed after the checks.
- Test accounts: **none available.** No reader, creator, or publication-manager credentials were provided. No accounts were created or modified. Account passwords/secrets are not included in this report.
- Automated checks:
  - Frontend auth-related Vitest files (mocked API, jsdom).
  - Backend `apps.accounts` Django tests (in-memory SQLite test settings).

Because no login credentials exist in this environment, all live-browser steps that require an authenticated session are marked **BLOCKED**. Logged-out behaviour that can be checked without an account was verified in the browser.

---

## 2. Scenario results

| # | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Open the application and log in with an existing test reader account | **BLOCKED** | No test reader credentials available; creating users is forbidden. Login form renders at `/login` in browser. Automated `AuthContext.test.tsx` covers successful login state transition with a mocked API. |
| 2 | Confirm the header reflects the authenticated state | **BLOCKED** (live) | No account to log in with. Automated `AuthContext.test.tsx` "updates the visible navigation on login, logout, and a subsequent login" passes: after login the header shows the Reader account link and Log out button. Header in the browser currently shows "Log in" (logged-out state). |
| 3 | Open the account page and refresh the browser | **BLOCKED** (live) | No logged-in session. Logged-out `/account` redirects to `/login?next=%2Faccount` (verified in browser). Session refresh is covered by `AuthContext.test.tsx` initial session-check tests with a mocked API. |
| 4 | Confirm session remains authenticated after refresh | **BLOCKED** | No real session available. Backend uses a server session cookie (`/api/v1/auth/me/` returns the user); automated tests cover the session re-check path (`AuthContext.test.tsx`: transient failure retry, 401 anonymous, server error). |
| 5 | Log out using normal logout control | **BLOCKED** (live) | No logged-in session. Automated `AuthContext.test.tsx` covers logout through the header Log out control and the `authApi.logout` call with a mocked API. |
| 6 | Confirm header changes to unauthenticated state | **BLOCKED** (live) | No login/logout cycle possible. Automated `AuthContext.test.tsx` verifies the header returns to "Log in" after logout. Browser snapshot (never logged in) confirms unauthenticated header shows "Log in" and "Become a member". |
| 7 | Revisit account page using browser Back after logout | **BLOCKED** | Cannot perform the after-logout sequence without an account. Browser Back while logged out stayed on guard redirects (`/login?next=%2Faccount`); no protected content was shown. |
| 8 | Revisit account page using browser Forward after logout | **BLOCKED** | Cannot perform the after-logout sequence without an account. Browser Forward while logged out went to `/login?next=%2Fstudio`; no Studio content was shown. |
| 9 | Directly enter the account URL after logout | **PASS** (logged-out direct entry verified) | In an incognito browser with no session, navigating directly to `http://localhost:5173/account` redirected to `http://localhost:5173/login?next=%2Faccount`. `RequireAuth` redirected because `/api/v1/auth/me/` returned 401. The exact post-logout state was not tested live (no account), but the guard behaviour with no session is the same. |
| 10 | Confirm protected content is not accessible after logout, even if browser shows cached page briefly | **BLOCKED** (full after-logout check) — supporting evidence: protected routes are guarded and API rejects anonymous requests | Browser: direct `/account` and `/studio` redirect to login; console shows `GET /api/v1/auth/me/ → 401`. React route guard renders nothing protected before redirect; `RequireAuth`/`RequireStudioManager` check `user` from `AuthContext`, and `AuthContext` clears all queries on logout. Exact cached-page timing cannot be tested without a logged-in session. |
| 11 | Confirm a fresh login restores access | **BLOCKED** (live) | No account. Automated `AuthContext.test.tsx` covers logout then fresh login (second login as another reader) and restored authenticated header state. |
| 12 | If a manager test account is available: reader cannot access Studio, authorized manager can | **BLOCKED** (live) | No reader or manager test credentials available. Automated `AuthGuards.test.tsx` covers: a `CREATOR` without manager metadata is redirected from `/studio` to `/`; an explicit publication manager sees Studio; anonymous users are sent to login. Backend `apps.accounts` tests cover manager/owner permissions. Browser: anonymous `/studio` redirected to `/login?next=%2Fstudio`. |

---

## 3. Automated test evidence

Focused frontend auth tests (run from `frontend/`):

```
npx.cmd vitest run src/features/auth/AuthContext.test.tsx src/features/auth/AuthGuards.test.tsx src/pages/ReaderAuthPage.test.tsx src/pages/ReaderAccountPage.test.tsx src/components/common/SiteHeader.test.tsx src/components/common/RouteScrollManager.test.tsx
```

Result: **exit 0** — 6 test files passed, **33 tests passed**.
- `AuthContext.test.tsx` (15): session check retry/401/error, login/logout/fresh login header changes, registration, failed login, delayed response ordering, failed logout.
- `AuthGuards.test.tsx` (5): protected reader route wait/redirect, Studio guard for non-manager creator, Studio access for publication manager.
- `ReaderAuthPage.test.tsx` (2), `ReaderAccountPage.test.tsx` (1), `SiteHeader.test.tsx` (7), `RouteScrollManager.test.tsx` (3).

Backend accounts tests (run from `backend/`):

```
.venv/Scripts/python.exe manage.py test apps.accounts --settings=config.test_settings
```

Result: **exit 0** — 46 tests ran, `OK (skipped=1)` (PostgreSQL row-lock test skipped on SQLite). Covers registration, login/logout/session endpoints, manager/owner permissions and invitations.

Browser checks (incognito tab, no session):
- Home page loaded; header shows "Log in" and "Become a member"; no errors.
- `/account` → redirected to `/login?next=%2Faccount`.
- `/studio` → redirected to `/login?next=%2Fstudio`.
- Browser Back from `/login?next=%2Fstudio` → `/login?next=%2Faccount`; Forward → `/login?next=%2Fstudio`. No protected content appeared.
- Console showed only expected `GET /api/v1/auth/me/ → 401` responses for anonymous session check. No invalid hook call, no crash, no runtime errors.

---

## 4. Code inspection findings

- `AuthContext.tsx`: owns `user`, session check on mount, serialized auth mutations, login/register/logout, clears authenticated React Query cache on user change/logout. No automatic logout tied to browser history.
- `RouteScrollManager.tsx`: scroll restoration only; no auth import, no hook outside a component, no `userRef` or `logoutInProgressRef`. Back/Forward only changes route and restores scroll position.
- `RequireStudioManager.tsx`: waits for session check, handles session error with retry, redirects anonymous users to `/login?next=...`, redirects authenticated non-managers to `/`.
- `RequireAuth.tsx`: same pattern for reader routes.
- `SiteHeader.tsx` / `AuthContext.test.tsx`: header switches between Log in and Reader account / Log out based on auth state.
- Backend: session authentication with CSRF, permissions on Studio endpoints (`IsPublicationManager`), `/auth/me/` returns 401 for anonymous.

**Defect found: none** in the inspected authentication, navigation, and route-guard behaviour. The only limitation is the absence of live test-account credentials.

---

## 5. Files changed

- Only `FREEBUFF_TEST_04_REPORT.md` was created.
- No source files, tests, configuration, dependencies, env files, backend code, migrations, or database records were changed.
- No test users were created. No commits or pushes.

---

## 6. Commands executed and exit codes

| Command | Exit code | Outcome |
| --- | --- | --- |
| `ls -la backend/.env backend/.env.example frontend/.env frontend/.env.local` | n/a (informational) | Backend `.env` and `.env.example` exist; no frontend `.env` files. Contents not read or shown. |
| `curl -s -o /dev/null -w ... http://127.0.0.1:8000/api/health/` | 0 | `django_health:200` |
| `curl -s -o /dev/null -w ... http://localhost:5173/` | 0 | `vite_root:200` |
| `cd frontend && npx.cmd vitest run <6 auth-related test files>` | 0 | 6 files passed, 33 tests passed |
| `cd backend && .venv/Scripts/python.exe manage.py test apps.accounts --settings=config.test_settings` | 0 | 46 tests, OK (1 skipped) |
| Browser tool: open incognito tab, navigate, snapshot, debug logs, back/forward, close | n/a | Logged-out routes redirect correctly; expected 401 on `/auth/me/`; no JS errors. |

---

## 7. Outstanding risks and blockers

- **Blocker for full live verification:** no existing test reader or manager account credentials were provided, and the task forbids creating users or modifying production data. Scenarios 1–8, 11, and 12 (and the full after-logout part of 10) need a manual run with a test account, or an isolated test fixture approved separately.
- Backend tests use SQLite; PostgreSQL-specific row-lock behaviour is skipped (1 skip), as expected.
- The local dev backend is connected to the configured database (health check returned 200). Browser testing was kept read-only and anonymous so no Supabase records were touched.
- No code defect was found in this verification. The history-linked automatic logout code from Test 02 remains removed.
