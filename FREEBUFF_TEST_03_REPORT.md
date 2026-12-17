# FREEBUFF TEST 03 — REPAIR ROUTE SCROLL MANAGER REPORT

Project: `C:\Users\irung\creator-platform`
Date: 2026-12-16
Mode: Targeted application repair + verification

---

## 1. Files changed

- `frontend/src/components/common/RouteScrollManager.tsx` — only source file changed.
- `FREEBUFF_TEST_03_REPORT.md` — this report.

No other source files were changed. `AuthContext.tsx`, the backend, tests, configuration, dependencies, and `.env` files were not touched.

The build command produced the expected `frontend/dist/` output folder.

---

## 2. Code changes in `RouteScrollManager.tsx`

Removed the incorrectly implemented automatic Back/Forward logout code:

1. Removed the `authApi` import:
   ```ts
   import { authApi } from '../../features/auth/authApi'
   ```
2. Removed the module-scope React hook (the crash cause):
   ```ts
   const logoutInProgressRef = useRef(false)
   ```
3. Removed the block inside the first `useLayoutEffect` that referenced the undefined `userRef` and called `authApi.logout()`:
   ```ts
   const prevUserRefId = userRef.current?.id
   const newPathname = location.pathname
   // Django sessionid cookie is HttpOnly, so it cannot be read via document.cookie.
   // Use AuthContext's userRef to detect an active session instead.
   if (newPathname === '/' && prevUserRefId !== undefined && !logoutInProgressRef.current) {
     logoutInProgressRef.current = true
     authApi.logout()
   }
   ```
4. Removed `logoutInProgressRef.current = false` from the hash-observer effect cleanup and fixed its indentation:
   ```ts
   return () => {
     observer.disconnect()
   }
   ```

The scroll-restoration logic itself is unchanged: saving/clearing scroll positions in the map and session storage, hash-target scrolling with a `MutationObserver`, manual `history.scrollRestoration`, scroll/pagehide listeners, and `POP` navigation restoration. Normal Back/Forward navigation through the router still works and no longer triggers logout.

---

## 3. Command results and exit codes (run from `frontend/`)

| # | Command | Exit code | Actual result |
| --- | --- | --- | --- |
| 1 | `npx.cmd vitest run src/components/common/RouteScrollManager.test.tsx` | 0 | 1 test file passed; **3 tests passed** in 262 ms. No invalid hook call. |
| 2 | `npm.cmd run test` | 0 | **21 test files passed, 89 tests passed**. Includes RouteScrollManager (3), AuthContext (15), AuthGuards (5), and all other suites. |
| 3 | `npm.cmd run lint` | 0 | `Found 0 warnings and 0 errors.` (106 files, 116 rules). |
| 4 | `npm.cmd run build` | 0 | `tsc -b` passed and `vite build` succeeded: 2274 modules transformed, `built in 1.55s`. Only a chunk-size warning (>500 kB, 562.53 kB JS). |

Additional check from Test 02 context: the previous `TS2552: Cannot find name 'userRef'` TypeScript error no longer occurs, because `tsc -b` in the build command succeeded with exit code 0.

---

## 4. Verification checklist

- No invalid hook call remains: **verified** by the focused and full Vitest runs (no `Invalid hook call` warning).
- No undefined identifiers remain: **verified** by successful `tsc -b` compilation and oxlint.
- TypeScript compilation succeeds: **verified** by `npm.cmd run build` (exit 0).
- Scroll restoration still works: **verified** by the 3 existing RouteScrollManager tests (refresh starts at top, new routes start at top with back-navigation restore, delayed hash target scroll).
- Normal Back/Forward navigation works: **verified** by the back-navigation test in `RouteScrollManager.test.tsx`; the logout side effect was removed, so Back/Forward only changes the route and scroll position.
- Existing authentication tests remain unaffected: **verified** by `AuthContext.test.tsx` (15 tests) and `AuthGuards.test.tsx` (5 tests) passing in the full suite.

---

## 5. Remaining failures or issues

- No test, lint, or build failures.
- One non-failing build warning remains: the main JS bundle is 562.53 kB (over Vite's 500 kB chunk-size warning threshold). This is pre-existing and outside the scope of this repair.

---

## 6. Safety confirmation

- Only `frontend/src/components/common/RouteScrollManager.tsx` was modified (plus this report; and `frontend/dist/` from the requested build).
- No dependencies were installed or changed.
- No `.env` files, backend code, authentication code, database, or migrations were touched.
- No payment changes. No commits or pushes.
