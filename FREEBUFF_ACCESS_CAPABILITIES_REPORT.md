# FREEBUFF ACCESS CAPABILITIES REPORT

Project: `C:\Users\irung\creator-platform`
Date: 2026-12-16
Mode: Inspection-only assessment. No code, database records, migrations, environment files, or configuration were modified.

---

## 1. Workspace access

| Capability | Status | Evidence |
| --- | --- | --- |
| Read frontend project files | **CONFIRMED** | Read many files under `frontend/src`, `package.json`, `vite.config.ts`, `vitest.config.ts` with file tools. |
| Read backend project files | **CONFIRMED** | Read `backend/config`, `backend/apps/*`, `requirements.txt`, `manage.py` related files with file tools. |
| Edit frontend project files | **CONFIRMED** (verified earlier in this session during Test 03) | `frontend/src/components/common/RouteScrollManager.tsx` was edited successfully in Test 03. No frontend code was edited in this assessment. |
| Edit backend project files | **NOT TESTED** | Not exercised (inspection-only). The same file tools cover the workspace, but no backend edit was attempted or confirmed. |
| Create files in project root | **CONFIRMED** | This report was created at `FREEBUFF_ACCESS_CAPABILITIES_REPORT.md`. |
| Execute commands in `frontend/` | **CONFIRMED** | `cd frontend && pwd` returned `/c/Users/irung/creator-platform/frontend`; `node --version` = `v26.13.1`; `npm.cmd --version` = `11.20.0`. Earlier in this session, Vitest, lint, and build commands ran there successfully. |
| Execute commands in `backend/` | **CONFIRMED** | `cd backend && pwd` returned `/c/Users/irung/creator-platform/backend`; `.venv/Scripts/python.exe --version` = `Python 3.13.11`. `manage.py check` and `manage.py shell` ran there successfully. |

Notes:
- Shell is Git Bash on Windows; tools run in the actual project workspace on this computer.
- Frontend source files are in `frontend/src`; backend Django apps are in `backend/apps`.

---

## 2. Running application access

| Capability | Status | Evidence |
| --- | --- | --- |
| Reach frontend at `http://127.0.0.1:5173/` | **NOT AVAILABLE** | `curl` to `http://127.0.0.1:5173/` returned HTTP code `000` (connection failed). |
| Reach frontend at `http://localhost:5173/` | **CONFIRMED** | `curl` returned `200`; the browser loaded the page. The docs show Vite is started with `--host localhost`, so the server listens on `localhost` (likely IPv6 `::1`), not `127.0.0.1`. |
| Reach Django backend at `http://127.0.0.1:8000/` | **CONFIRMED** (server reachable) | Root `/` returned HTTP `404` because no route is defined there; `GET /api/health/` returned `200` with `{"status":"ok","database":"connected","api_version":"v1"}`. |
| Interact with website through browser | **CONFIRMED** | Opened incognito browser tab at `http://localhost:5173/`, read the DOM via evaluation, and clicked the "All articles" link; the SPA navigated from `/` to `/articles`. In Test 04, browser navigation, snapshot, Back and Forward were also confirmed. |
| Inspect browser console errors | **CONFIRMED** | `preview_debug logs` (kind all) returned console messages. Only expected messages: Vite connect info, React DevTools info, and `Failed to load resource: 401 (Unauthorized)` for anonymous `GET /api/v1/auth/me/`. No JavaScript crash or invalid hook call. |
| Inspect network requests | **CONFIRMED** | The same browser logs tool listed requests with statuses, e.g. `GET http://localhost:5173/api/v1/auth/me/ → 401 (Fetch)`, `GET http://localhost:5173/api/v1/promotions/?placement=... → 200 (Fetch)`, Vite module scripts `→ 200`, external font requests `→ 200`. |

---

## 3. Database access

| Capability | Status | Evidence |
| --- | --- | --- |
| Identify configured database engine | **CONFIRMED** | Django shell reported `ENGINE= django.db.backends.postgresql`, `VENDOR= postgresql`, `SSLMODE= require`. Settings parse `DATABASE_URL` as a PostgreSQL URI and reject non-TLS settings. No credentials, hostnames, or connection strings were printed. |
| Django can establish a database connection | **CONFIRMED** | `GET /api/health/` returned `database: connected` (it runs `SELECT 1`). Django shell `connection.cursor()` executed `SELECT 1` and returned `1` (exit 0). |
| Perform a read-only database query | **CONFIRMED** | Raw `SELECT 1` via Django cursor returned `1`. Read-only Django ORM query `Permission.objects.count() > 0` returned `True` (exit 0). No personal data or sensitive rows were read or printed. |
| Direct PostgreSQL access (native client) | **NOT AVAILABLE** | `command -v psql` reported `psql:not-installed`. No `psql` CLI on PATH. |
| Direct PostgreSQL access (Python driver) | **CONFIRMED** | A direct `psycopg.connect(...)` call using the Django-configured connection parameters executed `SELECT 1` and returned `1` (exit 0). This uses the same database credentials loaded by Django; no separate credentials were discovered. |
| Identify database as development, test, or production | **CONFIRMED with evidence (classification: local development app against a remote non-test hosted database)** | Application environment: `DEBUG= True`, `ALLOWED_HOSTS= ['localhost', '127.0.0.1']`, `FRONTEND_URL` starts with `http://localhost`, frontend served by Vite dev server. Database environment: host is not local (`DB_HOST_LOCAL= False`), host matches a Supabase pooler (`DB_HOST_IS_SUPABASE_POOLER= True`), `SSLMODE= require`, database name does not contain "test" (`DB_NAME_LOOKS_TEST= False`). Paystack keys are not configured (`PAYSTACK_PUBLIC_KEY_SET= False`). Automated tests separately use `config.test_settings` with in-memory SQLite, so the running server's database is NOT the automated test database. Treat the connected remote database as a shared/live non-test database (likely Supabase development project) and do not assume it is disposable. |

No passwords, connection strings, tokens, hostnames, database names, email addresses, or personal data were printed or included in this report.

---

## 4. Modification capabilities

| Capability | Status | Evidence / notes |
| --- | --- | --- |
| Edit source files | **CONFIRMED** | Same edit tooling used successfully in Test 03 (`RouteScrollManager.tsx`) and to create the Test 01–04 reports. No source file was edited in this assessment. |
| Execute Django management commands | **CONFIRMED** | `manage.py check` → `System check identified no issues (0 silenced)` (exit 0). `manage.py shell` ran read-only queries (exit 0). Earlier in this session `manage.py test ... --settings=config.test_settings` ran 261 backend tests (exit 0) on isolated in-memory SQLite. |
| Perform database migrations | **NOT TESTED** (prohibited by safety rules) | The capability exists in the workspace (`manage.py migrate` is available), but migrations were not run. Verification of migration execution is blocked by policy. |
| Create, update, or delete database records | **NOT TESTED** (blocked by safety rules) | The connection has read access and Django models/ORM are available, so write capability likely exists. No records were created, changed, or deleted. This capability is intentionally blocked for this assessment. |
| Access the public production website | **NOT AVAILABLE / NOT TESTED** | No production site URL was found in the repository, config, or docs. Only localhost Vite/Django URLs, Paystack API URLs, and documentation placeholders (e.g. `https://<your-api-host>...`) exist. No production deployment was contacted. |

---

## 5. Safety compliance

- No test accounts were created.
- No database records were inserted, updated, or deleted.
- No migrations were generated or applied.
- No configuration, `.env`, dependency, or source files were changed.
- No secrets or personal data were printed in the report or command output.
- Only this report file was created in the project root.
- Browser checks used an incognito tab with no session and were closed after use.
- No commits or pushes were made.

---

## 6. Commands executed and exit codes

| Command (summary) | Exit code | Outcome |
| --- | --- | --- |
| `curl http://localhost:5173/` | 0 | `200` |
| `curl http://127.0.0.1:5173/` | 0 | `000` (not reachable) |
| `curl http://127.0.0.1:8000/` | 0 | `404` (reachable server, no root route) |
| `curl http://127.0.0.1:8000/api/health/` | 0 | `200`, `{"status":"ok","database":"connected","api_version":"v1"}` |
| `cd backend && .venv/Scripts/python.exe manage.py check` | 0 | System check passed |
| `manage.py shell -c "... settings/connection info, SELECT 1, psycopg SELECT 1 ..."` | 0 | Engine postgresql; DEBUG True; DB host local False; SELECT 1 = 1; direct psycopg SELECT 1 = 1 |
| `command -v psql` | non-zero / no output | `psql:not-installed` |
| `pwd`, `node --version`, `npm.cmd --version`, `python --version` | 0 | Paths and versions as listed in Section 1 |
| `grep` search for URL patterns in docs/src/backend | 0 | No production site URL found (only localhost, Paystack, fonts, QalaDesk widget, invalid example) |
| `manage.py shell -c "... settings flags ..."` | 0 | ALLOWED_HOSTS local; DB name not test; Supabase pooler host True; Paystack key not set |
| `manage.py shell -c "Permission.objects.count() > 0"` | 0 | ORM read query returned True |
| Browser tools: open incognito `localhost:5173`, evaluate DOM, click link, read logs/network, close | ok | Page loaded, link navigation worked, console/network inspected |
