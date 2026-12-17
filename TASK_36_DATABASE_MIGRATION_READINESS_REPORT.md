# TASK 36 — SUPABASE DATABASE MIGRATION READINESS & RECOVERY PLAN

Date: 2026-12-16
Type: Inspection only. No migration, schema change or data write was performed.

## 1. Executive summary

- The live backend connects to the Supabase PostgreSQL project `jwxtyquqkwmwpfpzudfc` through the Supabase Session Pooler (`aws-1-eu-west-1.pooler.supabase.com`, port 5432, database `postgres`, PostgreSQL 17.11).
- Django's live `django_migrations` table has 30 applied migration records. Every recorded migration has its expected schema present in the checked areas. No recorded migration was found with a missing expected table or column.
- Exactly five migration files are present on disk but not recorded as applied:
  1. `accounts.0004_publicationmanagerauditlog_accountactiontoken`
  2. `articles.0006_article_currency_article_price`
  3. `events.0001_initial`
  4. `products.0001_initial`
  5. `studio.0001_initial`
- Live schema differences:
  - `articles_article` is missing only `currency` and `price`.
  - Ten expected tables are missing: two accounts tables, two events tables, one products table and five studio newsletter tables.
  - No unexpected extra model columns were found.
- All five unapplied migrations are additive at the schema level. None changes or deletes existing users, article rows, publication managers, membership records or payment records. The main live risk is downtime/blocking during the small `articles_article` column addition and any new data created later being lost if a migration is reversed.
- Live endpoints fail on missing schema:
  - Articles and community discussions: `column articles_article.price does not exist`.
  - Events: `relation "events_event" does not exist`.
  - Products: `relation "products_product" does not exist`.
- No verified Supabase backup or recovery point could be confirmed from the available environment. No backup or restore was tested. The database role has broad read/owner privileges, but this environment has no Supabase CLI, `pg_dump`, `psql`, or Supabase Management API token, so a native Supabase backup cannot be created or verified from here.
- Recommendation: do not run `migrate` yet. First create and verify a backup in Supabase, rehearse the five migrations on a PostgreSQL staging copy, then apply in the recommended order with per-migration checks.

## 2. Confirmed Supabase project identity

| Item | Observed value | Status |
|---|---|---|
| Configured database engine | `django.db.backends.postgresql` | PASS |
| Configured host | `aws-1-eu-west-1.pooler.supabase.com` (Supabase Session Pooler) | PASS |
| Configured port / TLS | 5432, `sslmode=require`, connect timeout 5s | PASS |
| Configured database name | `postgres` | PASS |
| Database user / project reference | Pooler user includes Supabase project ref `jwxtyquqkwmwpfpzudfc`; connected role is `postgres` | PASS |
| Server identity | PostgreSQL 17.11; server address is an IPv6 address (`2a05:d018:b3f:4d00:...`), port 5432 | PASS |
| Supabase-specific schemas | `auth` (27 tables), `storage` (10 tables), `realtime`, `vault`, `graphql`, `pgbouncer` schemas exist | PASS |
| Supabase helper functions | `auth.uid()`, `auth.role()`, `auth.jwt()` exist | PASS |
| Extensions | `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` installed | PASS |
| Shared Supabase system tables | Other schemas contain Supabase-managed tables (for example `auth`, `storage`, `realtime`), consistent with a Supabase project | PASS |

No password, token, full connection string or other secret is included in this report. Environment file keys were checked by name only: `SECRET_KEY`, `DEBUG`, `ALLOWED_HOSTS`, `DATABASE_URL`, `FRONTEND_URL` in `backend/.env`. No `SUPABASE_ACCESS_TOKEN` or similar variable exists in the loaded environment.

## 3. Complete migration inventory and status

`manage.py showmigrations --plan` (read-only) and direct inspection of `django_migrations` agree.

### Applied migrations (30 records)

| App | Applied migrations |
|---|---|
| `contenttypes` | `0001_initial`, `0002_remove_content_type_name` |
| `auth` | `0001` through `0012` |
| `admin` | `0001_initial`, `0002_logentry_remove_auto_add`, `0003_logentry_add_action_flag_choices` |
| `sessions` | `0001_initial` |
| `accounts` | `0001_initial`, `0002_creatorprofile_is_publication_owner`, `0003_publicationmanager` |
| `articles` | `0001_initial`, `0002_create_initial_categories`, `0003_article_required_membership_plan`, `0004_articlecomment`, `0005_articlecomment_parent` |
| `memberships` | `0001_initial`, `0002_alter_paymenttransaction_options`, `0003_paymenttransaction_related_article_and_more` |
| `promotions` | `0001_initial` |

### Unapplied migrations (5 migration files not recorded in `django_migrations`)

| Migration | Depends on | Status | Tables / columns created | Existing rows changed? |
|---|---|---|---|---|
| `accounts.0004_publicationmanagerauditlog_accountactiontoken` | `accounts.0003_publicationmanager` (applied) | Unapplied | Creates `accounts_publicationmanagerauditlog` and `accounts_accountactiontoken`; indexes/FKs and unique `token_hash` | No existing rows changed |
| `articles.0006_article_currency_article_price` | `articles.0005_articlecomment_parent` (applied) | Unapplied | Adds `articles_article.currency` (default `USD`, not null) and `articles_article.price` (nullable decimal) | Yes: existing article row gets `currency='USD'` default; `price` stays `NULL` |
| `events.0001_initial` | None | Unapplied | Creates `events_event` and `events_tickettype`; indexes, FK, unique `(event, name)` constraint | No existing rows changed |
| `products.0001_initial` | None | Unapplied | Creates `products_product`; indexes and unique `slug` | No existing rows changed |
| `studio.0001_initial` | Swappable `AUTH_USER_MODEL` dependency (`accounts.0001` applied) | Unapplied | Creates `studio_newslettersubscriber`, `studio_newsletterdraft`, `studio_newslettercampaign`, `studio_newsletteractiontoken`, `studio_newsletterdelivery`; FKs, indexes, unique constraints | No existing rows changed |

### Migration graph consistency

| Check | Result | Status |
|---|---|---|
| Migration records that do not exist on disk | None | PASS |
| Migration files on disk that are not recorded | Exactly the five listed above | PASS |
| Pending leaf nodes | Exactly the five listed above | PASS |
| Recorded migrations with missing expected schema (checked key tables and model columns) | None found | PASS |
| Recorded data migrations present | `articles.0002` categories exist (6 categories); `accounts.0002` owner flag exists; `accounts.0003` manager row exists | PASS |

## 4. Actual database schema findings

### Live row and schema facts (read-only)

- Public schema contains 23 tables: 18 Django model tables matched, 4 many-to-many join tables, and `django_migrations`.
- Exact read-only counts:
  - `accounts_user`: 4 (1 `ADMIN`, 3 `READER`, 0 `CREATOR`), email/display data not printed.
  - `accounts_creatorprofile`: 1, with 1 publication owner.
  - `accounts_publicationmanager`: 1, active and primary owner.
  - `articles_category`: 6.
  - `articles_article`: 1, status `PUBLISHED`.
  - `articles_articlecomment`: 2, both status `PUBLISHED`.
  - `articles_tag`: 0; `articles_article_tags`: 0.
  - `memberships_membershipplan`: 0; `memberships_membership`: 0; `memberships_paymenttransaction`: 0; `memberships_articlepurchase`: 0; `memberships_entitlement`: 0.
  - `promotions_promotion`: 0.
- Existing columns skipped by model comparison: none. `articles_article` contains all expected columns except `price` and `currency`.

### Missing tables (10)

| Missing table | Owning migration | Status |
|---|---|---|
| `accounts_accountactiontoken` | `accounts.0004` | BLOCKED (unapplied) |
| `accounts_publicationmanagerauditlog` | `accounts.0004` | BLOCKED (unapplied) |
| `events_event` | `events.0001` | BLOCKED (unapplied) |
| `events_tickettype` | `events.0001` | BLOCKED (unapplied) |
| `products_product` | `products.0001` | BLOCKED (unapplied) |
| `studio_newslettersubscriber` | `studio.0001` | BLOCKED (unapplied) |
| `studio_newsletterdraft` | `studio.0001` | BLOCKED (unapplied) |
| `studio_newslettercampaign` | `studio.0001` | BLOCKED (unapplied) |
| `studio_newsletteractiontoken` | `studio.0001` | BLOCKED (unapplied) |
| `studio_newsletterdelivery` | `studio.0001` | BLOCKED (unapplied) |

### Missing columns (2)

| Table | Missing columns | Owning migration | Status |
|---|---|---|---|
| `articles_article` | `currency`, `price` | `articles.0006` | BLOCKED (unapplied) |

### Existing constraints and indexes checked

- `accounts_creatorprofile`: unique `user_id`, conditional unique `unique_publication_owner`, primary key and FK present.
- `accounts_publicationmanager`: unique `user_id`, conditional unique `unique_publication_primary_owner`, FKs present.
- `articles_article`: unique `slug`, FKs, indexes and reading-time check present.
- `articles_articlecomment`: FKs, commit indexes and status indexes present.
- Membership tables: all expected unique constraints (`unique_successful_article_purchase`, `unique_membership_entitlement`, `unique_purchase_entitlement`), payment reference uniques, FKs and indexes present.
- `promotions_promotion`: unique `slug`, FKs, indexes and non-negative counters checks present.
- No applied migration was found recorded while its expected table/column was absent.

## 5. Backup and recovery status

| Verification item | Finding | Status |
|---|---|---|
| Verified backup or recovery point exists | No backup status could be verified from available access. No backup files (`*.sql`, `*.dump`, `*.backup`, `*backup*`) exist in the workspace. Supabase-native backup/PITR status needs the Supabase dashboard or Management API. | BLOCKED |
| Backup date and verification status | Not available. Could not query Supabase backup history. | BLOCKED |
| Restoration tested | No evidence of a restore test. Restoration was not tested in this task. | BLOCKED |
| Current access permissions sufficient to create a backup | Database role can read all inspected public data and owns/has create rights on the database (`postgres`, database owner, `createdb=true`, `createrole=true`, `bypassrls=true`, not superuser). However this environment has no `pg_dump`, `psql`, Supabase CLI or Supabase Management API token, so no native Supabase backup can be created or verified here. A read-only logical export using Python database access may be possible after approval, but it was not attempted or verified. | BLOCKED |
| Server WAL / archive settings | `wal_level=logical`, `archive_mode=on` (managed by Supabase). These settings do not prove that a usable backup or PITR recovery point exists. | PASS (observed only) |

Do not treat this section as backup clearance. A verified backup or recovery point must be confirmed in the Supabase project before any migration is applied.

## 6. Endpoint verification results

All checks were read-only GET/OPTIONS-style requests. No data was written.

| Endpoint / page | HTTP status | Cause / interpretation | Status |
|---|---|---|---|
| Frontend `http://localhost:5173/` | 200 | Frontend operational | PASS |
| Frontend `/community` | 200 | Page shell loads; browser shows expected error state | PASS |
| Frontend `/articles` | 200 | Page shell loads | PASS |
| Backend `/api/health/` | 200 | Backend operational | PASS |
| `/api/v1/articles/` | 500 | Schema error: `column articles_article.price does not exist` (`articles.0006` unapplied) | BLOCKED |
| `/api/v1/community/discussions/` | 500 | Same schema error: `column articles_article.price does not exist` (`articles.0006` unapplied) | BLOCKED |
| `/api/v1/events/` | 500 | Schema error: `relation "events_event" does not exist` (`events.0001` unapplied) | BLOCKED |
| `/api/v1/products/` | 500 | Schema error: `relation "products_product" does not exist` (`products.0001` unapplied) | BLOCKED |
| `/api/v1/categories/` | 200 | Working existing schema | PASS |
| `/api/v1/memberships/plans/` | 200 | Working existing schema (empty list) | PASS |
| `/api/v1/promotions/` | 200 | Working existing schema (empty list) | PASS |
| `/api/v1/auth/me/` | 401 | Authentication required for anonymous request | PASS (expected auth behaviour) |
| `/api/v1/studio/dashboard/` | 403 | Anonymous access blocked by permission; authenticated schema behaviour not tested | BLOCKED (auth) |
| `/api/v1/studio/community/comments/` | 403 | Anonymous access blocked by permission; authenticated schema behaviour not tested | BLOCKED (auth) |
| `/api/v1/studio/events/` | 403 | Anonymous access blocked by permission; schema failure is known from schema inspection | BLOCKED (auth) |
| `/api/v1/studio/products/` | 403 | Anonymous access blocked by permission; schema failure is known from schema inspection | BLOCKED (auth) |
| `/api/v1/studio/newsletter/drafts/` | 403 | Anonymous access blocked by permission; `studio.0001` tables are absent | BLOCKED (auth/schema) |
| `/api/v1/newsletter/subscribe/` GET | 405 | GET is not allowed by design; POST would write and was not called | PASS (expected method restriction) |

### Localhost browser check

- Browser visited `http://localhost:5173/community` in an incognito tab; page loaded with the expected heading text.
- Network requests: `/api/v1/auth/me/` returned 401 twice for anonymous session checks; `/api/v1/community/discussions/?page=1&page_size=12` returned 500.
- Cause confirmed against the backend: `column articles_article.price does not exist`.
- Frontend and backend servers were already running and were not duplicated or restarted by this task.
- Browser tab was closed after inspection.

### Localhost verification summary

| Item | Status |
|---|---|
| Frontend and backend remain operational | PASS |
| Existing frontend pages load and show expected database error state | PASS |
| API failure causes identified and distinguished from permission/authentication errors | PASS |
| Live database schema verified read-only | PASS |
| Migration execution / schema repair | BLOCKED (inspection only; no approval to migrate) |
| Auth-protected Studio endpoint schema behaviour verified live | BLOCKED (no credentials; no live account creation) |

## 7. Migration execution order

No dependencies force an order among the five pending leaves once their applied dependencies are satisfied. Recommended order is based on impact and risk:

1. **`articles.0006_article_currency_article_price`** — smallest live repair; restores `/api/v1/articles/` and `/api/v1/community/discussions/`; only adds two nullable/defaulted columns to one existing article row.
2. **`accounts.0004_publicationmanagerauditlog_accountactiontoken`** — adds account action token and audit log tables; required for invitation, password reset and manager audit flows.
3. **`studio.0001_initial`** — adds five newsletter tables needed by newsletter subscriber/draft/campaign/action functionality.
4. **`events.0001_initial`** — adds event and ticket type tables.
5. **`products.0001_initial`** — adds product table.

Before each step and after each step:

1. Confirm a verified backup/recovery point exists in Supabase.
2. Run `showmigrations --plan` (read-only) and record the expected single leaf.
3. Apply only the approved migration (do not use `--fake`; do not use transaction pooler port 6543; current Session Pooler port 5432 is correct for Django).
4. Immediately verify:
   - `django_migrations` contains the new record with a sensible timestamp.
   - New tables/columns exist and constraints/indexes from the migration exist.
   - Existing row counts are unchanged: 4 users, 1 creator profile, 1 active primary manager, 1 published article, 2 comments, 6 categories, zero membership/payment/purchase/entitlement/promotion rows (unless legitimate new activity occurred since this inspection).
   - `articles_article.currency` is populated for existing rows and `price` is NULL unless explicitly set.
   - `/api/v1/articles/`, `/api/v1/community/discussions/`, `/api/v1/events/`, `/api/v1/products/` return expected HTTP 200 (assuming valid data); authenticated Studio endpoints return schema-correct responses.
   - Health endpoint remains 200 and existing pages still load.
5. If a check fails, stop and follow the rollback plan below; do not apply the next migration.

## 8. Risks and dependencies

- **Backup risk (highest):** no verified backup or restore test is available. Migrations are additive, but reversing them after new data is created would drop tables/columns and lose that new data.
- **`articles.0006` data/availability risk:** adds `currency` with default `USD` and `price` nullable. Existing published article gets `USD`; this is a default assumption, not a confirmed currency for any past sale (there are zero purchase/transaction rows). DDL on one-row table should be fast, but it takes a brief table lock. Reverse drops both columns and loses any later price/currency data.
- **`accounts.0004` risk:** additive tables; no existing users/managers/profiles are modified. Reversing while invitations or password resets are pending would drop `AccountActionToken` records and invalidate those tokens. Audit history would be lost on reverse. Account authentication/ownership code is out of scope and must remain unchanged.
- **`studio.0001` risk:** creates newsletter subscriber and token tables; existing users are referenced by FK only. Reversing after newsletter activity loses subscriber, draft, campaign and delivery data. Existing `Studio` endpoints will still need external email/provider configuration before production sending.
- **`events.0001` / `products.0001` risk:** new isolated tables, no existing-data mutation. Reverse loses any created events, tickets, products. Event ticket constraints and product slug uniqueness depend on new tables only.
- **Deployment environment:** backend uses Supabase Session Pooler port 5432; use that existing session-pooler connection for Django migrations, not a transaction-mode pooler port. Do not apply from SQLite test settings; SQLite tests are not proof of live PostgreSQL readiness.
- **No schema drift found so far:** all recorded migrations appear structurally present in inspected objects; still re-run schema introspection after applying migrations.
- **Live data is minimal:** 4 users, 1 article, 2 comments; memberships/payments/entitlements/promotions are empty. Even so, do not treat low row counts as permission to skip backup.

## 9. Recommended next actions

1. Obtain a verified Supabase backup or recovery point (and record its timestamp/verification) in the Supabase dashboard or via approved project-owner access.
2. Rehearse all five migrations on a PostgreSQL staging copy, ideally restored from the verified backup, using the same Django version and migration files. Do not use SQLite as the rehearsal database.
3. Run `manage.py sqlmigrate` (read-only preview) for each pending migration and review generated SQL.
4. Apply the five migrations in the recommended order only after approval, with the per-migration verification above.
5. Re-run Task 35 localhost browser verification for `/community` after `articles.0006` is applied, and verify real feed cards, article links and reply counts.
6. Re-run schema introspection and endpoint checks after all migrations; then check authenticated Studio pages when credentials are available.
7. Do not run `migrate`, reverse migrations, or modify live rows until backup and approval are in place.

## 10. Explicit confirmation

- No `migrate` command was run.
- No `makemigrations` command was run.
- No migration was applied or reversed.
- No database records were created, updated or deleted.
- No table, column, index or constraint was created, altered or dropped.
- No database reset was performed.
- No `.env` or database configuration was changed.
- No application source file was changed to hide errors.
- No commit or push was made.
- All live database work in this task used read-only `SELECT`, introspection queries and `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY` for the main inspection connection. Temporary inspection scripts and JSON output were deleted after reporting.

**Final position:** schema and backup readiness are inspected and documented. Migration execution is NOT approved by this report; stop and wait for explicit approval before running any migration.
