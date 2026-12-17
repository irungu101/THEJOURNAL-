# Task 56C - Deployment Configuration Preparation

## Files created or modified

- `frontend/functions/api/[[path]].js` - same-origin reverse proxy for `/api/*`.
- `frontend/public/_redirects` - SPA fallback.
- `backend/.env.demo.example` - demo environment template.
- `render.yaml` - Render service configuration.
- `backend/requirements.txt` - added `gunicorn==23.0.0`.

## Exact Cloudflare Pages settings

- Root directory: `frontend`.
- Build command: `npm run build`.
- Output directory: `dist`.
- Environment variable: `BACKEND_ORIGIN` = Render backend URL.

## Proxy implementation details

- Forwards all HTTP methods.
- Preserves query strings and request bodies.
- Uses raw request body streams for webhook signature verification.
- Preserves cookies and response headers.
- Uses configurable `BACKEND_ORIGIN`.
- Sets `x-forwarded-host` and `x-forwarded-proto`.

## Exact Render build/start commands

- Build: `pip install -r backend/requirements.txt && cd backend && python manage.py collectstatic --noinput`
- Start: `cd backend && gunicorn config.wsgi:application`

## Required environment variable names

See `backend/.env.demo.example`.

## Database and media configuration requirements

- Use a separate Supabase Free project.
- Do not reuse the development database.
- Run migrations manually.
- Use external storage for media.

## Security and payment-mode safeguards

- Paystack remains in TEST MODE for the demo.
- No secrets are committed.
- DEBUG must be false in demo.
- HTTPS is required.

## Test results

- Frontend build: PASS.
- Frontend lint: PASS - 0 warnings, 0 errors.
- Backend tests: not rerun in this task; prior run passed 302 tests.

## Outstanding manual steps

1. Create Cloudflare Pages project.
2. Create Render service.
3. Create Supabase Free project.
4. Configure environment variables.
5. Configure Google OAuth and Paystack callbacks.
6. Run migrations.
7. Configure email provider.
8. Configure scheduler.

## Status summary

| Area | Status |
|---|---|
| Cloudflare Pages configuration | PASS |
| Pages Function proxy | PASS |
| SPA fallback | PASS |
| Render configuration | PASS |
| Environment templates | PASS |
| Database safety | PASS |
| Media safety | PARTIAL - external storage required |
| Live deployment | BLOCKED - manual setup required |