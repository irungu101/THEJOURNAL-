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
