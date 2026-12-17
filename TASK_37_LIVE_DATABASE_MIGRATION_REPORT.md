# TASK 37 — CONTROLLED SUPABASE LIVE DATABASE MIGRATION REPORT

Date: 2026-12-16
Project: `creator-platform-dev` (Supabase project `jwxtyquqkwmwpfpzudfc`)
Scope: Apply the five approved pending Django migrations to the live Supabase PostgreSQL database.

**Overall result: PASS — all five approved migrations applied successfully. No migration failed. No migration was reversed.**

## 1. Pre-migration safety verification

### 1.1 Backup verification

Backup file:

`C:\SupabaseBackups\creator-platform-dev\creator-platform-dev-20261216-162307.dump`

| Check | Result | Status |
|---|---|---|
| Backup file exists | Yes | PASS |
| File size | 422,021 bytes (non-zero) | PASS |
| SHA-256 | `9ceee2ab7c3f5b91c84e4927ef7f310f1f344752291b16a91d05e66e9579c834` | PASS |
| `pg_restore --list` execution | Exit code 0 using `C:\Program Files\PostgreSQL\17\bin\pg_restore.exe` | PASS |
| Archive listing length | 704 lines; archive header reports 695 TOC entries | PASS |
| Existing application tables in archive | 16 matching tables found | PASS |
| Application `TABLE DATA` entries in archive | 16 matching data entries found | PASS |
| Full restore test | Not performed; no claim that a restore was tested | BLOCKED (not tested) |

Application table entries confirmed in the archive listing:

- Accounts: `accounts_creatorprofile`, `accounts_publicationmanager`, `accounts_user`, `accounts_user_groups`, `accounts_user_user_permissions`
- Articles: `articles_article`, `articles_article_tags`, `articles_articlecomment`, `articles_category`, `articles_tag`
- Memberships: `memberships_articlepurchase`, `memberships_entitlement`, `memberships_membership`, `memberships_membershipplan`, `memberships_paymenttransaction`
- Promotions: `promotions_promotion`

Each of the 16 tables above also has a matching `TABLE DATA public ...` entry in the archive listing.

**Previous application-table filter issue:** `pg_restore --list` output lines start with a TOC ID and use spaces between schema and table, for example:

`299; 1259 17728 TABLE public accounts_creatorprofile postgres`

A filter anchored to the start of the line (`^TABLE`) or using dot notation (`public.accounts_`) returns zero matches. The listing itself contains the application tables and data entries. A format-aware filter returned 23 public tables, 23 public `TABLE DATA` entries, 16 application tables, and 16 application data entries. The previous zero result was a filter-format mismatch, not missing backup data.

### 1.2 Database identity and connection

| Item | Observed value | Status |
|---|---|---|
| Configured project reference | `jwxtyquqkwmwpfpzudfc` in configured pooler user (`postgres.jwxtyquqkwmwpfpzudfc`) | PASS |
| Configured host | `aws-1-eu-west-1.pooler.supabase.com` | PASS |
| Configured port | 5432 | PASS |
| TLS mode | `sslmode=require` | PASS |
| Connected database | `postgres` | PASS |
| Connected role | `postgres` | PASS |
| PostgreSQL version | PostgreSQL 17.11 (server version number `170011`) | PASS |
| Live connection check | Successful; server address returned an IPv6 address on port 5432 | PASS |
| Django system check before migration | No issues (0 silenced), exit code 0 | PASS |

No password, full connection string, or other secret is included in this report.

### 1.3 Migration preflight state

- `showmigrations --plan` reported 30 applied migrations and exactly 5 unapplied migrations.
- Direct read-only check of `django_migrations` confirmed none of the five approved migrations was recorded before execution.
- `makemigrations` was not run.
- No unexpected pending migrations were found.
- Baseline live row counts were: users 4, creator profiles 1, publication managers 1, articles 1, article comments 2, categories 6, tags 0; all membership/payment/purchase/entitlement/promotion tables were empty.

## 2. Confirmed migration order and dependencies

The order below comes from Django's `migrate --plan` before execution. All five are pending leaves after their dependencies are satisfied.

| Order | Migration | Dependency | Dependency status | Planned operations | Status |
|---|---|---|---|---|---|
| 1 | `accounts.0004_publicationmanagerauditlog_accountactiontoken` | `accounts.0003_publicationmanager` | Applied | Create `PublicationManagerAuditLog`, create `AccountActionToken` | PASS |
| 2 | `articles.0006_article_currency_article_price` | `articles.0005_articlecomment_parent` | Applied | Add `Article.currency`, add `Article.price` | PASS |
| 3 | `events.0001_initial` | None | Satisfied | Create `Event`, create `TicketType` | PASS |
| 4 | `products.0001_initial` | None | Satisfied | Create `Product` | PASS |
| 5 | `studio.0001_initial` | Swappable `AUTH_USER_MODEL` | `accounts.0001_initial` applied | Create five newsletter models | PASS |

Pre-migration `migrate --plan` output listed only these five operations. No additional pending migration was present.

## 3. Individual migration execution results

Each migration was applied separately using Django's migration system, in the order above, through the existing Supabase Session Pooler connection. The command form was `manage.py migrate <app> <migration>` with the live `config.settings` configuration.

| Step | Migration | Django output | Exit code | Recorded `applied` timestamp (UTC) | Status |
|---|---|---|---|---|---|
| 1 | `accounts.0004_publicationmanagerauditlog_accountactiontoken` | `Applying accounts.0004_publicationmanagerauditlog_accountactiontoken... OK` | 0 | `2026-12-16 13:33:46.569202+00:00` | PASS |
| 2 | `articles.0006_article_currency_article_price` | `Applying articles.0006_article_currency_article_price... OK` | 0 | `2026-12-16 13:34:00.191006+00:00` | PASS |
| 3 | `events.0001_initial` | `Applying events.0001_initial... OK` | 0 | `2026-12-16 13:34:15.142057+00:00` | PASS |
| 4 | `products.0001_initial` | `Applying products.0001_initial... OK` | 0 | `2026-12-16 13:34:31.740810+00:00` | PASS |
| 5 | `studio.0001_initial` | `Applying studio.0001_initial... OK` | 0 | `2026-12-16 13:34:52.255241+00:00` | PASS |

No raw SQL was used to apply schema changes. No migration reversal was run. No migration failed, so no failure-recovery procedure was needed.

## 4. Post-migration schema verification

| Check | Result | Status |
|---|---|---|
| Applied migration records | `django_migrations` increased from 30 to 35; all five approved migrations recorded | PASS |
| Pending migrations after execution | `showmigrations --plan` shows 35 `[X]` and 0 `[ ]` entries | PASS |
| Django migration plan after execution | `migrate --plan` reports `No planned migration operations.` | PASS |
| Public schema table count | Increased from 23 to 33 (10 new tables) | PASS |
| Expected new tables | All 10 present | PASS |
| New table row counts | All 10 new tables contain 0 rows | PASS |
| `articles_article.currency` | Added as `varchar(3) NOT NULL`; existing row populated with `USD` | PASS |
| `articles_article.price` | Added as `numeric(10,2) NULL`; existing row has `NULL` | PASS |
| New constraints and indexes | Primary keys, unique constraints, foreign keys, check constraints and indexes from the five migrations are present in PostgreSQL catalogs | PASS |

New tables confirmed present:

- `accounts_accountactiontoken`
- `accounts_publicationmanagerauditlog`
- `events_event`
- `events_tickettype`
- `products_product`
- `studio_newslettersubscriber`
- `studio_newsletterdraft`
- `studio_newslettercampaign`
- `studio_newsletteractiontoken`
- `studio_newsletterdelivery`

Selected constraints confirmed present include unique `accounts_accountactiontoken_token_hash_key`, `events_event_slug_key`, `unique_ticket_type_name_per_event`, `products_product_slug_key`, newsletter unique constraints and delivery uniqueness, plus all migration foreign keys and movement counter check constraints.

## 5. Existing data preservation checks

Read-only row snapshots were taken before and after migration. Existing columns were compared by row count and stable SHA-256 row hash. No test record was created in the live database.

| Table | Before rows | After rows | Hash comparison | Status |
|---|---:|---:|---|---|
| `accounts_user` | 4 | 4 | Match | PASS |
| `accounts_creatorprofile` | 1 | 1 | Match | PASS |
| `accounts_publicationmanager` | 1 | 1 | Match | PASS |
| `articles_article` (all original columns) | 1 | 1 | Match | PASS |
| `articles_articlecomment` | 2 | 2 | Match | PASS |
| `articles_category` | 6 | 6 | Match | PASS |
| `articles_tag` | 0 | 0 | Match | PASS |
| `accounts_user_groups` | 0 | 0 | Match | PASS |
| `accounts_user_user_permissions` | 0 | 0 | Match | PASS |
| `memberships_membershipplan` | 0 | 0 | Match | PASS |
| `memberships_membership` | 0 | 0 | Match | PASS |
| `memberships_paymenttransaction` | 0 | 0 | Match | PASS |
| `memberships_articlepurchase` | 0 | 0 | Match | PASS |
| `memberships_entitlement` | 0 | 0 | Match | PASS |
| `promotions_promotion` | 0 | 0 | Match | PASS |
| `django_migrations` | 30 | 35 | Expected change: five migration records added | PASS |

Additional preservation checks:

| Check | Observed before and after | Status |
|---|---|---|
| Article identity and access settings | Article ID 1; same title, slug, status `PUBLISHED`, access type `FREE`, required membership plan `NULL`, featured `false`, reading time 1, published timestamp, scheduled timestamp `NULL` | PASS |
| Article content | Content length 98 and content MD5 `8d936d9ae2c4b0cefe1cc69bc824938a` identical before and after | PASS |
| Creator profile | Same row ID 1, user ID 1, `is_publication_owner = true`; row hash identical | PASS |
| Publication manager | Same row ID 1, user ID 1, primary owner `true`, active `true`, original grant/revoke fields; row hash identical | PASS |
| Existing users | Four users remain; full pre-existing column snapshot hash identical | PASS |
| Intentional record modification or deletion | None performed; no application record changed | PASS |
| New article fields for existing article | `currency = USD`, `price = NULL` (default/new additive fields only) | PASS |

## 6. Endpoint verification results

Read-only HTTP GET checks were made against the existing backend server at `http://127.0.0.1:8000/`. No record was written.

| Endpoint | HTTP status | Response summary | Interpretation | Status |
|---|---:|---|---|---|
| `/api/health/` | 200 | `{"status":"ok","database":"connected","api_version":"v1"}` | Backend and database connected | PASS |
| `/api/v1/articles/` | 200 | `count: 1`; existing published article returned | Schema error resolved | PASS |
| `/api/v1/community/discussions/` | 200 | `count: 1`; existing comment returned with `reply_count: 1` | Schema error resolved; public feed works | PASS |
| `/api/v1/events/` | 200 | `count: 0`; empty `results` | Schema error resolved; no published events | PASS |
| `/api/v1/products/` | 200 | `count: 0`; empty `results` | Schema error resolved; no published products | PASS |
| `/api/v1/auth/me/` | 401 | `Authentication credentials were not provided.` | Expected anonymous authentication response | PASS |
| `/api/v1/studio/dashboard/` | 403 | `Authentication credentials were not provided.` | Expected permission protection, not a database error | PASS (anonymous protection) |
| `/api/v1/studio/community/comments/` | 403 | Same authentication message | Expected permission protection | PASS (anonymous protection) |
| `/api/v1/studio/events/` | 403 | Same authentication message | Expected permission protection | PASS (anonymous protection) |
| `/api/v1/studio/products/` | 403 | Same authentication message | Expected permission protection | PASS (anonymous protection) |
| `/api/v1/studio/newsletter/drafts/` | 403 | Same authentication message | Expected permission protection; no 500 schema error | PASS (anonymous protection) |

No endpoint returned HTTP 500 or a database/application schema error after migration.

Authenticated Studio endpoint data behaviour could not be exercised because no real manager credentials were available and no live account creation was permitted. **Status: BLOCKED (authentication unavailable).**

## 7. LOCALHOST VERIFICATION

Existing development servers were used; no duplicate server was started. Frontend: `http://localhost:5173/` (HTTP 200). Backend: `http://127.0.0.1:8000/` (health HTTP 200). Browser tests used the local Chromium browser in an incognito tab.

| Page visited | Visible result | API requests/responses observed | Console result | Responsive result | Status |
|---|---|---|---|---|---|
| `http://localhost:5173/` | Homepage rendered The Journal hero and the existing article `E2E-COMMENTS-TEST-20261202-6627a5cd82 Public Comment Test` | Browser network: `/api/v1/articles/?ordering=-published_at&page_size=12` 200; `/api/v1/promotions/` 200; `/api/v1/auth/me/` 401 expected | Vite connected; only expected anonymous `auth/me` 401 errors; no application error | Width 440 px: no horizontal overflow (`scrollWidth` 425) | PASS |
| `http://localhost:5173/articles` | Articles page rendered heading “The writing”, 1 story, existing article card | Browser network: `/api/v1/articles/?page=1` 200; `/api/v1/categories/` 200; `auth/me` 401 expected | Only expected anonymous `auth/me` 401 errors; no page error | Width 440 px: no horizontal overflow (`scrollWidth` 425) | PASS |
| `http://localhost:5173/community` | Community page rendered “Recent discussions”, 1 discussion, existing top-level comment, article link and “1 reply” | Browser network: `/api/v1/community/discussions/?page=1&page_size=12` 200; `auth/me` 401 expected | Only expected anonymous `auth/me` 401 errors; no page error | Width 440 px: no overflow (`scrollWidth` 425); width 1280 px: no overflow (`scrollWidth` 1265) | PASS |
| `http://localhost:5173/events` | Events page rendered heading “Events” and empty state “There are no published events right now.” | Browser recorded `/api/v1/events/?page=1`; direct HTTP check returned 200; `auth/me` 401 expected | No page error; expected anonymous `auth/me` 401 on initial load | Width 440 px: no horizontal overflow (`scrollWidth` 425) | PASS |
| `http://localhost:5173/products` | Products page rendered heading “Products” and empty state “There are no published products right now.” | Browser recorded `/api/v1/products/?page=1`; direct HTTP check returned 200; `auth/me` 401 expected | Only expected anonymous `auth/me` 401 errors; no page error | Width 440 px: no horizontal overflow (`scrollWidth` 425) | PASS |
| `http://localhost:5173/studio` | Did not expose Studio; redirected to `http://localhost:5173/login?next=%2Fstudio` | Browser recorded `auth/me` 401 expected | No page error after redirect; no Studio API data exposed | Width 440 px: no horizontal overflow (`scrollWidth` 425) | PASS (access protection) |
| `http://localhost:5173/studio/events` | Deep Studio route also redirected to `http://localhost:5173/login?next=%2Fstudio%2Fevents` | Browser recorded only expected anonymous auth check | Only expected anonymous `auth/me` 401 errors | Not separately rechecked; redirect screen is the login page already checked at 440 px | PASS (access protection) |

Additional browser findings:

- **HMR/client connection:** Vite logged `[vite] connecting...` and `[vite] connected.`; no source file was changed, so no HMR module update was required.
- **Server reload:** No source file was changed, so no backend or frontend reload was required. The backend health endpoint stayed operational after migrations.
- **Interactions performed:** Direct browser navigation to the routes above and observation of Studio route-guard redirects. No login was attempted, no form was submitted, and no application record was created or modified.
- **Console cleanliness:** The only browser console errors were expected HTTP 401 responses from anonymous `/api/v1/auth/me/` checks. No 500, schema, runtime, or unhandled application error appeared.
- **Authenticated Studio browser verification:** BLOCKED. No real manager credentials were available; authenticated Studio pages and operations were not viewed or exercised.

## 8. Regression test results

| Check | Command / scope | Result | Status |
|---|---|---|---|
| Backend full test suite | `.venv/Scripts/python.exe manage.py test apps.accounts apps.core apps.articles apps.events apps.memberships apps.products apps.promotions apps.studio --settings=config.test_settings` | 285 tests run; `OK (skipped=3)`; exit code 0 | PASS |
| Django system check after migration | `.venv/Scripts/python.exe manage.py check` | `System check identified no issues (0 silenced).`; exit code 0 | PASS |
| Frontend tests | `npm.cmd run test` | 27 test files passed; 120 tests passed; exit code 0 | PASS |
| Frontend lint | `npm.cmd run lint` | 0 warnings and 0 errors; exit code 0 | PASS |
| Frontend production build | `npm.cmd run build` | Build succeeded in 1.67 s; exit code 0. `dist/index.html` 0.66 kB; CSS 125.93 kB (gzip 20.21 kB); JS 623.17 kB (gzip 160.64 kB). Existing chunk-size warning only. | PASS |

The backend tests use the isolated SQLite test settings (`config.test_settings`). Their success is reported as regression coverage only and is **not** presented as proof of live PostgreSQL migration success. Live PostgreSQL success was verified separately through direct migration records, schema inspection, data preservation hashes, HTTP endpoint checks, and browser checks.

## 9. Remaining blockers and restrictions compliance

| Item | Status |
|---|---|
| Approved five migrations applied to live Supabase database | PASS — complete |
| Public API and public localhost pages operational | PASS |
| Authenticated Studio browser and authenticated Studio endpoint verification | BLOCKED — no real manager credentials; no live account creation allowed |
| Full restore of the backup into a separate database | BLOCKED — not tested; only archive readability/listing and SHA-256 were verified |
| Unexpected migrations remaining | None — PASS |

Restrictions compliance:

- No application source code changed.
- No `.env` or database connection settings changed.
- No payment, membership, authentication, or ownership logic altered.
- No application records created, edited, or deleted.
- No database reset, truncate, or restore performed.
- No migration reversed.
- No migration outside the five approved migrations applied.
- No raw SQL used to bypass Django migrations.
- No `makemigrations` run.
- No commit or push made.

**Final status: PASS for the approved live migration scope. Stop condition not triggered.**
