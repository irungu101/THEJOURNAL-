# FREEBUFF TEST 02 — FRONTEND TEST FAILURE INVESTIGATION REPORT

Project: `C:\Users\irung\creator-platform`
Focus: `frontend/src/components/common/RouteScrollManager.test.tsx`
Date: 2026-12-16
Mode: Inspection and diagnosis only (plus this report file)

---

## 1. Exact root cause

**Established.** The failure is caused by the recently modified application file `frontend/src/components/common/RouteScrollManager.tsx`, not by the test or the test tooling.

Two defects were introduced into that component by the Back/Forward logout work:

1. **React hook called at module scope (the direct cause of the crash).**
   Line 14 of `RouteScrollManager.tsx` is:
   ```ts
   const logoutInProgressRef = useRef(false)
   ```
   `useRef` is a React hook. This line runs when the module is imported, not inside a component render. React has no active dispatcher at import time, so `React.useRef` reads `useRef` from `ReactSharedInternals.H` (which is `null`) and throws:
   `TypeError: Cannot read properties of null (reading 'useRef')`.
   Vitest reports this as a failed suite with 0 tests because the error happens while collecting the module (the test file imports `RouteScrollManager` at line 12, and the component file fails on import). The stack frame in the test file (`RouteScrollManager.test.tsx:7:31`) is the import chain from Testing Library, not an assertion.

2. **Undefined identifier `userRef` inside the component (hidden second defect).**
   Line 111 of `RouteScrollManager.tsx` reads:
   ```ts
   const prevUserRefId = userRef.current?.id
   ```
   `userRef` does not exist in `RouteScrollManager.tsx` and is not imported. `userRef` only exists inside `AuthContext.tsx` (private, not exported). TypeScript confirms this: `error TS2552: Cannot find name 'userRef'. Did you mean 'useRef'?`
   Once defect 1 is fixed, mounting the component will hit `ReferenceError: userRef is not defined` when the first `useLayoutEffect` runs. So the component is currently broken at both import time and render time.

Additional observations about the same code block:
- `logoutInProgressRef.current = false` was added inside the cleanup of the hash-observer effect (lines 147–150), not in AuthContext where the logout state lives.
- The new logic calls `authApi.logout()` when the route pathname becomes `'/'` and a previous user id exists. That is an application behaviour change in a component whose earlier responsibility was only scroll restoration. `AuthContext` already owns `userRef` and `logoutInProgressRef` (`AuthContext.tsx` lines 22 and 26).
- The test file dates from 2026-12-02 and was not updated for the new logout behaviour. `RouteScrollManager.tsx` was modified on 2026-12-16 11:15:57, about 11 minutes before Test 01 ran. `package.json` and `vitest.config.ts` were last modified on 2026-11-17.

The git repository has no commits yet (`fatal: your current branch 'master' does not have any commits yet`), so a commit diff cannot be shown. File modification times and the matching `userRef`/`logoutInProgressRef` names in `AuthContext` are the evidence that this came from the recent Back/Forward logout work.

---

## 2. Relevant stack trace (focused run)

Command: `npx.cmd vitest run src/components/common/RouteScrollManager.test.tsx`

```
 RUN  v2.1.9 C:/Users/irung/creator-platform/frontend

stderr | src/components/common/RouteScrollManager.test.tsx
Invalid hook call. Hooks can only be called inside of the body of a function component. This could happen for one of the following reasons:
1. You might have mismatching versions of React and the renderer (such as React DOM)
2. You might be breaking the Rules of Hooks
3. You might have more than one copy of React in the same app
See https://react.dev/link/invalid-hook-call for tips on how to debug and fix this problem.

 ❯ src/components/common/RouteScrollManager.test.tsx (0 test)

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 FAIL  src/components/common/RouteScrollManager.test.tsx [ src/components/common/RouteScrollManager.test.tsx ]
TypeError: Cannot read properties of null (reading 'useRef')
 ❯ Proxy.process.env.NODE_ENV.exports.useRef node_modules/react/cjs/react.development.js:1306:33
 ❯ src/components/common/RouteScrollManager.tsx:14:29
     12| let sessionStorageAvailable = true
     13| let storageErrorReported = false
     14| const logoutInProgressRef = useRef(false)
       |                             ^
     15| 
     16| function reportStorageError(error: unknown) {

 ❯ src/components/common/RouteScrollManager.test.tsx:7:31

 Test Files  1 failed (1)
      Tests  no tests
```

TypeScript check output:

```
src/components/common/RouteScrollManager.tsx(111,27): error TS2552: Cannot find name 'userRef'. Did you mean 'useRef'?
TSC_EXIT:1
```

---

## 3. Version, dependency and configuration checks

- Installed versions (from `node_modules`):
  - `react` 19.3.1
  - `react-dom` 19.3.1
  - `react-router-dom` 7.18.6
  - `@testing-library/react` 16.3.3
  - `vitest` 2.1.9
  - `jsdom` 25.0.1
  - `@vitejs/plugin-react` 6.3.0
- `npm ls react react-dom react-router-dom @testing-library/react --all`: **exit code 0**, every package resolves to the single deduped `react@19.3.1` and `react-dom@19.3.1`. There is only one `node_modules/react` directory (no nested copies). React and React DOM versions match.
- Therefore cause 1 ("mismatching versions") and cause 3 ("more than one copy of React") in the React warning are **ruled out**. The warning is emitted because the hook runs outside a render (cause 2: Rules of Hooks).
- `frontend/vitest.config.ts`: environment `jsdom`, `globals: true`, `setupFiles: './src/test/setup.ts'`, include `src/**/*.test.ts`. Fine.
- `frontend/src/test/setup.ts`: imports `@testing-library/jest-dom/vitest` and registers `cleanup()` in `afterEach`. Fine.
- The test uses `MemoryRouter`, `Routes`, `Route`, `Link`, `useNavigate` from `react-router-dom`; there are no mocks in this test file. The failure happens before any of those are rendered.

---

## 4. Was the failure introduced by recent Back/Forward logout work?

**Yes, strongly supported.**
- `RouteScrollManager.tsx` mtime 2026-12-16 11:15:57 (today, minutes before Test 01). The test file, `App.tsx`, `AuthContext.tsx`, `vitest.config.ts`, and `package.json` are older (Nov 17 – Dec 3).
- The crashing line and the undefined `userRef` are both part of a newly added logout block that references `AuthContext`'s private `userRef` and `logoutInProgressRef`.
- The test file contains no logout-related tests; it only tests scroll restoration. The change was not compiled or tested before the Test 01 run.
- No git history exists to show the exact diff (no commits).

---

## 5. Application code or test infrastructure?

**Application code.** The test infrastructure (Vitest, jsdom, Testing Library, React versions, config, setup file) is healthy. The module `RouteScrollManager.tsx` imports a React hook at module scope, so any import of it fails — in tests **and** in the browser app, because `App.tsx` imports `RouteScrollManager` and renders it at the top of the router. The Vite dev/build pipeline would fail the same way (dev: runtime crash on load; build: TypeScript error TS2552 blocks `tsc -b`; esbuild/vite would also break on the module-scope hook at runtime).

---

## 6. Recommended minimal correction

Do not apply without approval. Recommended minimal correction in `frontend/src/components/common/RouteScrollManager.tsx`:

- **Best option:** revert the Back/Forward logout additions from `RouteScrollManager.tsx` (remove line 14's module-scope `useRef`, the `userRef`/`authApi.logout()` block at lines 111–117, and the `logoutInProgressRef.current = false` line in the hash effect). Scroll management should not trigger authentication side effects.
- If the logout-on-Back/Forward behaviour is actually required, implement it inside `AuthContext` (which already owns `userRef` and `logoutInProgressRef`) or expose the auth state through a proper hook/context, and remove the module-scope `useRef` from `RouteScrollManager.tsx`.
- After the correction, re-run `npx vitest run src/components/common/RouteScrollManager.test.tsx`, `npm run test`, and `tsc --noEmit -p tsconfig.app.json`. No test or tooling change is needed.

---

## 7. Effect on the other 86 passing tests

The other 86 tests are in 20 unrelated test files. They currently pass because they do not import `RouteScrollManager.tsx` (or import it indirectly in a way that did not load this file). A correction confined to `RouteScrollManager.tsx` will not change their code paths, so they should remain unaffected. The failing file itself contains 3 tests, so after the fix the expected total is 89 passing tests across 21 files. This is a prediction, not yet verified, because the correction was not applied.

---

## 8. Files inspected

- `frontend/src/components/common/RouteScrollManager.tsx`
- `frontend/src/components/common/RouteScrollManager.test.tsx`
- `frontend/src/features/auth/AuthContext.tsx` (searched for `userRef`/`logoutInProgressRef`)
- `frontend/src/App.tsx` (import of `RouteScrollManager`)
- `frontend/vitest.config.ts`
- `frontend/src/test/setup.ts`
- `frontend/package.json`
- `frontend/vite.config.ts`
- `frontend/tsconfig.json`, `frontend/tsconfig.app.json`
- `frontend/node_modules/react/package.json`, `frontend/node_modules/react-dom/package.json` (versions and copy check)
- `frontend/package-lock.json` presence check

---

## 9. Commands executed and exit codes

| Command (run from `frontend/` unless noted) | Result |
| --- | --- |
| `ls`/`find` for `react` and `react-dom` installs; node version printout | Exit 0. Single copy each; versions `react 19.3.1`, `react-dom 19.3.1`, `react-router-dom 7.18.6`, `@testing-library/react 16.3.3`, `vitest 2.1.9`, `jsdom 25.0.1`, `@vitejs/plugin-react 6.3.0`. |
| `npx.cmd vitest run src/components/common/RouteScrollManager.test.tsx` | Exit 1. Failed suite, 0 tests. Stack trace captured above. |
| `npm.cmd ls react react-dom react-router-dom @testing-library/react --all` | Exit 0. All React packages deduped to `19.3.1`. |
| `npx.cmd tsc --noEmit -p tsconfig.app.json` | Exit 1. `TS2552: Cannot find name 'userRef'` at `RouteScrollManager.tsx(111,27)`. |
| `git log` / `git status` (project root) | Git repo has no commits; all files untracked. No diff history available. |
| `stat` on component, test, config, package files | Exit 0. Timestamps show `RouteScrollManager.tsx` changed today; test/config unused since earlier dates. |

No files were edited, no packages installed or changed, no configuration changed, no tests altered, no servers started, no database access.

---

## 10. Confirmation

Confirmed: This investigation edited nothing. The only file created is `FREEBUFF_TEST_02_REPORT.md`. The correction was not implemented.
