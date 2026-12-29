# Operations Guide

## Database security

Supabase exposes the `public` schema through its public REST API unless row
level security (RLS) is on. Django connects directly as the table-owner role
and does not use the Supabase `anon` or `authenticated` roles. A `post_migrate`
receiver in the core app (`apps/core/db_security.py`) runs after each migrate
on PostgreSQL only. It is idempotent and never fails a deploy. It does three
things:

1. Enables row level security (with no policies) on every table in `public`.
   It does not use `FORCE ROW LEVEL SECURITY`, so Django keeps full access.
2. When the `anon` and `authenticated` roles exist, revokes all privileges on
   all tables, sequences and functions in `public` from those roles.
3. Revokes default privileges in `public` for those roles, so new tables and
   sequences are closed as well.

The browser never receives a Supabase key. Uploads use
`SUPABASE_SERVICE_KEY` only on the server (`apps/core/storage.py`), and the
frontend does not call the Supabase REST API directly. The same SQL can be run
by hand in the Supabase SQL editor if a deploy cannot run it.

## Deployment shape

One Render free web service serves both the API (`/api/...`) and the compiled
React app. Build and start commands are in the root `README.md`. Migrations run
automatically at deploy time. The free instance sleeps when idle, so anything
time-based (scheduled article publishing, pass expiry, promotion expiry, pending
payment reconciliation) is evaluated at request time, not by a worker or cron.

## Environment variable names

Values are set in Render's dashboard. Never commit values.

| Name | Purpose |
| --- | --- |
| `DJANGO_SETTINGS_MODULE` | `config.settings` |
| `SECRET_KEY` | Django signing secret |
| `DEBUG` | `false` in production |
| `ALLOWED_HOSTS` | Comma-separated hostnames |
| `FRONTEND_URL` | Public site origin (used for links, CORS, CSRF and sitemap) |
| `PAYSTACK_CALLBACK_URL` | Must be `FRONTEND_URL` + `/membership/payment/return` |
| `PAYSTACK_PUBLIC_KEY` | Paystack public key |
| `PAYSTACK_SECRET_KEY` | Paystack secret key (server only) |
| `PAYSTACK_BASE_URL` | Paystack API base URL |
| `DATABASE_URL` | Supabase PostgreSQL URI (`sslmode=require`) |
| `GOOGLE_OAUTH_CLIENT_ID` | Google sign-in client ID |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Google sign-in client secret |
| `GOOGLE_OAUTH_REDIRECT_URI` | Google OAuth callback URL |
| `EMAIL_BACKEND` | Django email backend. Leave unset/console if email is not configured |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `EMAIL_USE_SSL`, `EMAIL_FROM_ADDRESS` | Transactional email (password reset, invitations, receipts). Receipt email failure never fails payment fulfilment |
| `PASSWORD_RESET_TIMEOUT` | Password reset token lifetime in seconds |
| `ACCOUNT_INVITATION_TIMEOUT` | Invitation token lifetime in seconds |
| `RATE_LIMIT_CACHE_BACKEND`, `RATE_LIMIT_CACHE_LOCATION` | Database cache used for throttles (table `creator_platform_throttle_cache`) |
| `FRONTEND_DIST_DIR` | Optional override for the React build directory |
| `SENTRY_DSN` | Optional. When set, error reporting is enabled with PII disabled and scrubbing; when unset Sentry is never imported |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Optional. When both are set, Cloudflare Turnstile appears on sign-up, login after 3 failures and password reset and is verified server-side; unset means no UI change |
| `WEB_THREADS`, `WEB_CONCURRENCY` | Optional gunicorn tuning values used by hosting commands; keep concurrency at 1 on the Render free plan |
| `BACKUP_DATABASE_URL` | GitHub Actions secret only (never Render). Read-only PostgreSQL connection URI used by the nightly backup workflow |
| `BACKUP_PASSPHRASE` | GitHub Actions secret only. Passphrase used to encrypt the backup with GPG AES256 |

## Payments and reconciliation

- Route `/membership/payment/return` is the Paystack callback page. The webhook
  path is `/api/v1/payments/webhook/`.
- The server decides price. Before redirecting to Paystack it stores a pending
  `PaymentTransaction` with amount, currency, item (article or plan) and a
  unique internal reference.
- Webhook: signature is verified, status must be `success`, amount and currency
  must match the stored record. Fulfilment runs in a transaction with row locks
  and unique references, so duplicate, repeated or concurrent webhooks fulfil
  exactly once.
- Amount mismatch: the payment is flagged and access is not granted; the owner
  sees it as a mismatch in Studio → Transactions and can investigate.
- Return page: verifying the reference calls Paystack server-side and fulfils if
  paid, covering missed webhooks after a free-server sleep.
- Owner re-verify: Studio → Transactions lists recent payments with status
  (success, pending, failed, refunded). Pending payments can be re-verified from
  the server.
- Failed or abandoned payments grant nothing; the reader can retry.
- Complimentary access (Studio → Readers → a reader → Complimentary access) is
  granted by the owner with a flag (`is_complimentary`, amount 0, `granted_by`,
  `granted_at`), never goes through Paystack, never appears in earnings, and can
  be revoked.

## Access rules

- Every account is a Reader. An active membership pass makes the account a
  Member.
- Article access: free articles are public. Paid articles show title, cover,
  excerpt and a preview (first blocks up to the preview boundary) to everyone
  else. Full paid body is returned only to: the article author/owner/staff, a
  reader with an active ArticlePurchase for that article (not expired, not
  refunded/revoked), or a reader with an active Membership pass (not expired).
- ArticlePurchase records store the amount at purchase time. Changing an
  article's price never changes past purchases or access. Repurchasing while
  active extends from the current expiry.
- Articles with purchases cannot be hard-deleted: the Studio delete action
  archives them. Buyers can still open archived articles they own.
- Membership passes are one-time payments (no auto-renewal). Renewing while
  active adds the new plan duration to the current expiry. Changing plan price
  never changes existing passes. Expired passes lock paid articles and the
  community at request time.
- Community: every endpoint requires an active pass, or owner/staff. Single
  article buyers and plain readers get 403 with no message content. Channels:
  Announcements (owner posts, members read/react), General (all members post),
  and one private "Message the creator" thread per member. Moderation: owner
  can delete messages (shown as "message removed"), pin/unpin, mute, remove and
  re-admit. Members can delete only their own messages. Rate limit: 10 messages
  per minute per user, duplicate text within 30 seconds rejected.
- Session limit: at most two active sessions per account. A third sign-in ends
  the oldest session and returns a friendly explanation.
- Paid article fetches are throttled per user (60 per hour) using the database
  cache.

## How to add a membership plan

Use Studio → Memberships → Plans → Create plan. Set name, slug, price (whole
KES), duration in days, billing label, benefits and active state. Seeded plans
"Monthly Pass" (KES 500, 30 days) and "Yearly Pass" (KES 5000, 365 days) are
created by migration if missing; existing plans are never overwritten. Plan
duration is editable in the plan form.

## Refunds and reversing access

- Reader asks for a refund (Studio → Transactions / Finance refund flow).
  Owner approves or rejects. Approved refunds call Paystack server-side, mark
  the payment refunded, revoke article purchase access (and Community access if
  tied to that pass), and record the operator and reason in metadata.
- For a manual correction of complimentary access use Studio → Readers → a
  reader → Complimentary access → Revoke.
- Do not delete payment rows; they are kept for reconciliation and accounting.

## Keeping the free server awake

The free service sleeps after inactivity and can take up to a minute to wake.
Use an external uptime monitor to request `GET https://<host>/health` every
5–10 minutes. `/health` is fast, public, and has no database queries. For the
frontend, slow requests show a "Waking things up, this can take up to a minute"
notice and GET requests retry with backoff.

## Rollback

Before launch changes were tagged `pre-launch-backup` at commit `cd92e7f`. To
roll back code, deploy that tag (or revert the specific commits). No force-push
or history rewrite is allowed. Database migrations are additive; roll back code
only and restore data from the Supabase backup if a data change must be undone.


## Shop, events, rewards, community and finance (branch `feature/shop-events-rewards`)

### Environment variables

No new required variables were added by this branch. Storage uploads use these
existing names (set them in Render; without them Studio image upload shows a
friendly "storage not configured" note and the URL fallback works):

| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL used for Storage REST uploads. |
| `SUPABASE_SERVICE_KEY` | Supabase service-role key, server-side only. |
| `SUPABASE_STORAGE_BUCKET` | Storage bucket name for article, product and community images. |

Other variables this branch reads: `FRONTEND_URL` (receipt links and email
links), `EMAIL_*` / `DEFAULT_FROM_EMAIL` (transactional receipts only),
`PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_CALLBACK_URL`
(all payment callbacks stay on `/membership/payment/return`),
`DATABASE_URL`, `SECRET_KEY`, `ALLOWED_HOSTS`. Reward redemption rate limit is
the setting `REWARD_REDEEM_PER_HOUR` (default 10, in `config/settings.py`).

### Site settings and toggles

Studio → Settings edits the single `SiteSettings` row: events on/off, shop
on/off, announcement banner (text, optional link, on/off, optional end date),
site name and tagline. When a toggle is off the nav/footer links hide, `/events`
or `/products` shows a friendly paused page, and new checkout/RSVP requests are
rejected by the server. Existing tickets, orders and receipts remain viewable;
Studio management screens stay available.

### No-refunds policy

All sales are final for articles, passes, shop items and event tickets. There
is no refund recording UI or endpoint. Paid orders cannot be cancelled in the
system; only unpaid/pending orders can. Oversold paid orders are marked
"Needs attention" for the owner to resolve directly with the buyer. Every
checkout requires an "All sales are final" checkbox, enforced server-side via
`terms_accepted`. The owner should have the policy reviewed by a professional,
because consumer law may give buyers rights regardless.

### Orders and collection

Shop orders get a unique order number (`JNL-YYYY-NNNN`) and an 8-character
collection code. Stock is reserved lazily for 15 minutes and decremented
atomically at payment; duplicate or concurrent webhooks fulfil once. Studio →
Orders lists and filters orders, moves them to Ready for collection (buyer gets
an in-app notification), and checks them out at the "Collect order" screen by
code or order number. Collection details live in Studio → Shop settings. Never
hard-delete a product that has orders; archive it instead.

### Tickets and check-in

Paid tickets use the same Paystack pipeline, verify through
`/membership/payment/return` and redirect to the ticket page. Free RSVP needs
login and issues tickets without Paystack. Each ticket has a unique code shown
large on `/tickets/:id`, with resend receipt (60-second rate limit) and a
best-effort receipt email that never blocks fulfilment. Studio → Events shows
the Check-in screen (`/studio/events/:id/checkin`): type or paste a code,
duplicate check-ins show "Already checked in at <time>". Attendees can be
searched and exported to CSV. Cancel an event instead of deleting it when
tickets are paid; the owner contacts buyers directly.

### Rewards and gift codes

Studio → Rewards grants passes (stacking on an active pass), article credits
(spendable on any paid article, one per article, expiry honoured) and specific
articles to one or many readers, with an audit trail. Revoking removes unused
credits, keeps unlocked articles, and ends a revoked pass immediately. Gift
codes are shown as `XXXX-XXXX-XX`, case-insensitive, with usage limit, expiry
and label; redemption is rate-limited and logged. Rewards are complimentary
(amount 0) and never counted as revenue. Readers redeem codes on Account and
Membership pages and use credits from the article paywall.

### Community moderation

Owner controls settings, theme (contrast >= 4.5:1, rejected with a suggested
alternative), channels, slow mode, locks and staff-only posting. Owner and
staff delete messages (soft delete, original kept in the audit log), pin, mute,
remove/re-admit, warn, and handle reports. Staff cannot act on the owner or
other staff, and cannot change settings, channels, roles, plans, rewards or
money. Removing a member removes only community access; pass, library and
purchases stay, with no refund. Every action is recorded in the moderation
audit log.

### Finance numbers

Revenue excludes complimentary access, failed and pending payments, and uses
Africa/Nairobi day boundaries. Cards cover all time, month, week, today and
pending; revenue by source covers Articles, Memberships, Shop orders and Event
tickets; the date filter applies to the whole page. Top articles, products,
events and paying readers, operational numbers (orders awaiting collection,
payments needing attention, low stock, upcoming events with tickets sold,
value given away at list prices) and a unified transactions table with search,
filters, pagination and CSV export are all owner-only.

### Route inventory and tests

`backend/apps/core/test_route_inventory.py` checks that frontend API calls
resolve to backend URLs, internal links match frontend routes, and key routes
exist. `frontend/src/routes.test.ts` keeps the route list in sync.

### Merge and rollback

The branch must only be pushed to `feature/shop-events-rewards`; never merge it
without a green backend suite, frontend suite and production build. Open a pull
request into `main` for review. All migrations are additive; run
`python manage.py migrate` after deploy. Before merging, `pre-shop-backup` marks
the pre-shop state (and `pre-launch-backup` the earlier launch state). To roll
back after merge, prefer GitHub's **Revert** button on the pull request. Do not
force-push or rewrite history. Roll back code only; keep additive database
columns and restore from a Supabase backup only if data itself must be undone.

## Security

### Database lockdown

The `post_migrate` receiver in `apps/core/db_security.py` enables row level
security (no policies) on every `public` table, revokes all privileges and
default privileges from Supabase's `anon` and `authenticated` roles, and is
safe to run on every deploy. The browser never receives a Supabase key. Do not
disable this receiver or grant the `anon`/`authenticated` roles access.

### Security headers and CSP

Every HTML and API response sends:

- `Strict-Transport-Security` on HTTPS (production, `SECURE_HSTS_SECONDS=3600`)
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(self)`
- `Cross-Origin-Opener-Policy: same-origin-allow-popups`
- `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'`

A Content-Security-Policy is sent as `Content-Security-Policy-Report-Only` by
default. The allowlist covers our own origin, Paystack
(`js.paystack.co`, `checkout.paystack.com`, `api.paystack.co`), Google sign-in,
the QalaDesk chat widget (`qaladesk.com`), Supabase storage, and Google Fonts.

To read violations, open the browser developer console (Console tab) or the
Network tab and inspect the `Content-Security-Policy-Report-Only` header on the
document response. Browsers print `[Report Only] Refused to ...` lines naming
the blocked URL. Fix any needed host in `CONTENT_SECURITY_POLICY` in
`backend/config/settings.py`, deploy, and test Paystack, Google sign-in, the
chat widget, Supabase images and fonts before enforcing.

To enforce CSP later, set `CSP_ENFORCE=true` in Render's environment variables.
The same allowlist is then sent as `Content-Security-Policy`. Watch the
console during the first sessions after the change.

### Caching and compression

Hashed files under `/assets/` are served with
`Cache-Control: public, max-age=31536000, immutable`, compressed with brotli
or gzip. `index.html` and every `/api/` response are `no-store`. WhiteNoise
serves static files and uses the compressed static storage backend. The
frontend build does not include source maps.

### Backups

Supabase keeps automatic backups depending on the project plan. Before any
risky change (migration, bulk edit, owner transfer), export a database dump
from Supabase or take a manual backup in the Supabase dashboard. Never test
restores against the live database. Keep `.env` files and database URLs out of
git and chat.

#### Automated encrypted backups (`.github/workflows/db-backup.yml`)

The workflow runs every night at 01:00 UTC (04:00 Nairobi) and can be started
by hand from the repository's **Actions** tab (`Nightly database backup` ->
`Run workflow`). It installs `postgresql-client`, runs `pg_dump` in custom
format with `--no-owner --no-privileges`, encrypts the dump with GPG symmetric
AES256, deletes the plaintext dump, and uploads only the encrypted file as a
private workflow artifact kept for 14 days. If either secret is missing it
prints a notice and exits successfully without creating a backup.

Add both secrets under **GitHub repository settings -> Secrets and variables
-> Actions**:

- `BACKUP_DATABASE_URL`: a read-only PostgreSQL URI for the backup role (use
  the Supabase Session Pooler host so it works over IPv4).
- `BACKUP_PASSPHRASE`: a long random passphrase (for example 32+ characters).
  Store a copy in a password manager; without it the backup cannot be
  decrypted.

#### Create a read-only backup role in Supabase

Run this once in the Supabase SQL editor, replacing the password with a long
random value. Never reuse the application role or the postgres superuser.

```sql
create role journal_backup login password 'REPLACE_WITH_LONG_RANDOM_PASSWORD';
grant connect on database postgres to journal_backup;
grant usage on schema public to journal_backup;
grant select on all tables in schema public to journal_backup;
grant select on all sequences in schema public to journal_backup;
alter default privileges in schema public grant select on tables to journal_backup;
alter default privileges in schema public grant select on sequences to journal_backup;
-- Needed when tables have row level security so pg_dump can read every row:
alter role journal_backup bypassrls;
```

If `bypassrls` is not permitted on the plan, grant the role `pg_read_all_data`
instead (or add a select policy for `journal_backup`), then verify by connecting
with the backup URI and running `select count(*) from accounts_user;`.

#### Decrypt, restore into a fresh project, and verify

1. Download the artifact `db-backup-<run id>` from the workflow run (artifacts
   are private to the repository).
2. Decrypt on a trusted machine (GPG asks for `BACKUP_PASSPHRASE`):

   ```bash
   gpg --batch --pinentry-mode loopback --passphrase-fd 0      --decrypt journal-backup.dump.gpg > journal-backup.dump
   ```

3. Restore only into a fresh Supabase project or a local PostgreSQL database,
   never over the live database:

   ```bash
   pg_restore --no-owner --no-privileges --dbname "$RESTORE_DATABASE_URL" journal-backup.dump
   ```

4. Run migrations on the restored database if the backup is older than the
   current code: `cd backend && DATABASE_URL="$RESTORE_DATABASE_URL" python manage.py migrate --noinput`.
5. Verify a restore by checking row counts for users, articles, orders,
   tickets and payments, opening the restored site against the staging
   database, signing in as a test reader, and loading an article, a receipt and
   the Studio Accounts page.
6. Delete the decrypted `journal-backup.dump` from disk when finished.

### Custom domain with Cloudflare

1. In Cloudflare DNS, create the records Render gives you for the custom domain
   and enable the orange-cloud proxy.
2. Set SSL/TLS mode to **Full (strict)** so Render's certificate is verified.
3. Add a cache rule for `/assets/*` with cache eligibility "Eligible for cache"
   and an edge TTL of one year.
4. Add a cache rule (bypass) for `/api/*`, `/studio*`, `/account*`, `/orders*`,
   `/checkout*`, `/cart*` so private data is never cached.
5. Keep `/health` uncached so uptime monitors see the origin.
6. Set the Render environment variable `FRONTEND_URL` and `ALLOWED_HOSTS` to
   the custom domain and add it to Render's custom domain settings.

### Turning on CSP enforcement (`CSP_ENFORCE`)

The site starts in report-only mode so nothing breaks. To turn enforcement on
safely, follow these steps:

1. Open the live site in Microsoft Edge or Chrome and open Developer Tools
   **Console**. Use Paystack checkout, Google sign-in, the chat widget, shop
   images, fonts and receipts so every external host is exercised.
2. Read every line that starts with `[Report Only] Refused to` (or filter the
   Console by `Content Security Policy`). Each line names the blocked URL or
   inline script.
3. If a needed host is blocked, add it to `CONTENT_SECURITY_POLICY` in
   `backend/config/settings.py`, deploy, and repeat steps 1 and 2 until the
   Console shows no report-only violations for normal use.
4. In Render, add the environment variable `CSP_ENFORCE=true` and deploy. The
   response now sends `Content-Security-Policy` instead of
   `Content-Security-Policy-Report-Only`.
5. Check the Console again on the first visits. If something breaks, set
   `CSP_ENFORCE=false` (or remove the variable) and deploy to return to
   report-only mode. Never edit or paste secrets into reports or tickets.
