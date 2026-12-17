# Task 56A - Free Hosting Compatibility and Deployment Preflight

## Recommended architecture

- Cloudflare Pages hosts the React/Vite frontend.
- A Cloudflare Pages Function proxies `/api/*` to Render.
- Render hosts Django/DRF.
- A separate Supabase Free PostgreSQL project hosts demonstration data.
- Email provider is configured separately.

## Exact repository and deployment roots

- Frontend root: `frontend/`.
- Backend root: `backend/`.
- WSGI entry point: `backend/config/wsgi.py`.
- ASGI entry point: `backend/config/asgi.py`.

## Cloudflare Pages build configuration

- Build command: `npm run build`.
- Build output directory: `dist`.
- Root directory: `frontend`.
- Node version should match the project's installed version.

## Proposed Pages Function routing

- Route `/api/*` to the Render backend.
- Preserve methods, bodies, query strings, cookies and response headers.
- Preserve raw request bodies for Paystack webhook signature verification.

## Render build/start commands

- Build: `pip install -r requirements.txt && python manage.py collectstatic --noinput`.
- Start: `gunicorn config.wsgi:application` if Gunicorn is added, or the platform's supported Django start command.
- Migrations must be run manually or as a controlled release step.

## Required backend environment variable names

- SECRET_KEY
- DEBUG
- ALLOWED_HOSTS
- DATABASE_URL
- FRONTEND_URL
- PAYSTACK_PUBLIC_KEY
- PAYSTACK_SECRET_KEY
- PAYSTACK_BASE_URL
- PAYSTACK_CALLBACK_URL
- GOOGLE_OAUTH_CLIENT_ID
- GOOGLE_OAUTH_CLIENT_SECRET
- GOOGLE_OAUTH_REDIRECT_URI
- EMAIL_BACKEND
- EMAIL_HOST
- EMAIL_PORT
- EMAIL_HOST_USER
- EMAIL_HOST_PASSWORD
- EMAIL_USE_TLS
- EMAIL_USE_SSL
- EMAIL_FROM_ADDRESS

## Required frontend environment variable names

- VITE_API_BASE_URL (optional; defaults to `/api/v1`)

## Session and CSRF compatibility findings

- Same-origin proxy is required to preserve Django session and CSRF cookies.
- `ALLOWED_HOSTS` must include the public origin.
- `CSRF_TRUSTED_ORIGINS` must include the public origin.
- `SESSION_COOKIE_SECURE` and `CSRF_COOKIE_SECURE` must be true in production.
- `SECURE_PROXY_SSL_HEADER` must be configured behind the proxy.

## OAuth and Paystack callback implications

- Google OAuth redirect URI must use the public origin.
- Paystack callback URL must use the public frontend origin.
- Paystack webhook URL must use the public origin plus `/api/v1/payments/webhook/`.

## Database separation and migration plan

- Create a new Supabase Free project for demonstration data.
- Do not reuse the development database.
- Run migrations only after the new database is verified.
- Use the PostgreSQL driver already in requirements.
- Enable SSL for the database connection.

## File storage limitations

- Render local filesystem is ephemeral.
- Media uploads should use external storage in production.
- Static files can be served via collectstatic and WhiteNoise or platform static handling.

## Email and scheduler requirements

- Email provider must be configured and tested.
- Scheduled publishing needs a cron job or external scheduler.
- Render free tier may not support long-running background workers.

## Security risks and mitigations

- Do not commit `.env` files.
- Keep secrets in platform environment variables.
- Use HTTPS for all production traffic.
- Keep DEBUG false.
- Restrict ALLOWED_HOSTS and CORS origins.

## Exact manual account/dashboard actions required

1. Create Cloudflare Pages project.
2. Create Render web service.
3. Create Supabase Free project.
4. Configure environment variables in Render and Cloudflare.
5. Configure Google OAuth and Paystack callback URLs.
6. Run migrations on the new database.
7. Configure email provider.

## Status summary

| Area | Status |
|---|---|
| Repository inspection | PASS |
| Frontend build config | PASS |
| Same-origin proxy feasibility | PARTIAL - requires implementation |
| Backend deployment compatibility | PARTIAL |
| Database separation plan | PASS |
| Security configuration | PARTIAL - settings not yet production-configured |
| Live deployment | BLOCKED - no external services created |