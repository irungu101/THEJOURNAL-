# The Journal

A digital publication and members' community built with Django 5.2, Django REST
Framework, React 19, TypeScript and Vite. The site is deployed as one Render web
service: Django serves the API and the compiled React build, with PostgreSQL
hosted on Supabase and payments through Paystack.

## Structure

- `backend/` — Django project (`config/`) and apps:
  - `apps/accounts` — readers, creators, managers, sessions, account actions.
  - `apps/articles` — articles, categories, tags, comments, article access.
  - `apps/memberships` — membership plans, passes, article purchases, payment
    transactions, Paystack integration, refunds and reconciliation.
  - `apps/community` — members-only channels, messages, reactions, reports,
    moderation, read state and owner tools.
  - `apps/events`, `apps/products`, `apps/promotions` — events/tickets, products/orders,
    promotions/discounts.
  - `apps/studio` — owner dashboard, readers, finance, newsletter subscribers.
  - `apps/core` — `/health`, sitemap, robots.txt and SPA fallback.
- `frontend/` — React app (Vite). Routes are lazy-loaded with `React.lazy`.
- `docs/OPERATIONS.md` — operations, environment variable names, payments,
  access rules, refunds and rollback.

## Build and start commands (Render)

Build command:

```bash
cd frontend && npm ci && npm run build && cd ../backend && pip install -r requirements.txt && python manage.py createcachetable creator_platform_throttle_cache && python manage.py collectstatic --noinput
```

Start command:

```bash
cd backend && gunicorn config.wsgi:application
```

Django runs migrations at deploy time through the platform's release process or
manually with `python manage.py migrate`. All migrations are non-destructive.

## Local development

Backend (use SQLite locally, never the live database):

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate   # Windows; use source .venv/bin/activate on Linux/macOS
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

Local tests run against SQLite with mocked Paystack and email:

```bash
cd backend
PYTHONPATH=. .venv/Scripts/python.exe manage.py test --settings=config.test_settings
```

Frontend:

```bash
cd frontend
npm ci
npm run dev
npm run build
npm test
```

## Health check

`GET /health` returns `ok` with no database queries. It is public and excluded
from the frontend catch-all route.

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for operations details.


## Feature notes (branch `feature/shop-events-rewards`)

- **Site settings** (`apps/core/settings_views.py`, `SiteSettings`): one row
  controlled by the owner in Studio → Settings. Toggles for events and shop, an
  announcement banner (text, optional link, on/off, optional end date), site
  name and tagline. A public endpoint exposes only safe flags and banner text.
  Turning events or shop off hides the public links, shows a friendly paused
  page, blocks new checkout on the server, and keeps existing tickets and orders
  viewable. Owner management screens keep working.
- **No refunds** (`apps/memberships`): refund recording UI and endpoint removed;
  the `Refunded` order status and net-after-refunds metric are gone. Paid orders
  cannot be cancelled through the system (only unpaid/pending); oversold paid
  orders are flagged "Needs attention". All sales are final; every checkout
  requires a server-checked `terms_accepted` flag.
- **Shop** (`apps/products`, `frontend/src/features/cart`): product grid and
  detail, variants, cart (localStorage, merged on login), guest browsing,
  login-required checkout via the existing Paystack pipeline returning through
  `/membership/payment/return`, order receipt, collection codes, Studio products
  manager, orders manager, collect-by-code, low stock, resend receipt.
- **Events** (`apps/events`): per-ticket-type per-order limit enforced across
  pending and successful orders, paid checkout and free RSVP, ticket receipt
  email (best effort, never blocks), reader ticket page with large codes,
  resend receipt (rate limited), Studio check-in screen, attendee search and
  CSV export, cancel instead of delete.
- **Community** (`apps/community`): owner settings and theme presets with
  contrast validation, channels with slow mode / lock / staff-only posting,
  polls, mentions and `@everyone`, warnings, badges, moderation audit log,
  reports queue, private owner inbox.
- **Rewards** (`apps/rewards`): complimentary passes (stacking on active
  passes), article credits and specific article grants, gift codes
  (`XXXX-XXXX-XX`, case-insensitive, usage limit, expiry, redeem rate limit),
  top-members ranking, "Use a credit" at the paywall. Rewards are never counted
  as revenue.
- **Finance** (`apps/studio/finance_views.py`): revenue cards by range and
  source (Africa/Nairobi day boundaries), revenue over time, top sellers,
  operational numbers, unified transactions table with search and CSV export.
- **Notifications** (`apps/core/notifications.py`): in-app only bell, count
  endpoint, list page, mark all read.
