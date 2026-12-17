# Task 56B - Continuous Deployment and Complete Demonstration Preparation

## Repository-specific deployment plan

- Frontend root: `frontend/`.
- Backend root: `backend/`.
- Cloudflare Pages builds the frontend with `npm run build` and outputs `dist`.
- Render builds the backend with `pip install -r requirements.txt`.
- A Cloudflare Pages Function proxies `/api/*` to Render.
- A separate Supabase Free project stores demonstration data.

## Continuous deployment workflow

1. Push approved changes to GitHub.
2. Cloudflare Pages automatically rebuilds and deploys the frontend.
3. Render automatically rebuilds and deploys the backend.
4. Database migrations are applied manually or through a controlled release step.
5. Demo data is preserved because code deployments do not reset the Supabase database.

## Data preservation strategy

- Use a separate Supabase Free project for demonstration data.
- Never connect demonstration deployments to the development database.
- Run migrations only after reviewing them.
- Keep rollback procedures documented.
- Back up the database before migrations.

## Required environment variable names

Backend:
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

Frontend:
- VITE_API_BASE_URL (optional)

## Media storage recommendation

- Do not rely on Render's ephemeral filesystem.
- Use external object storage for article covers and uploads.
- Keep media URLs in the database.

## Test/live payment separation

- Use Paystack TEST MODE keys for the public demo.
- Keep production keys separate and unused until launch.
- Document the key swap process.
- Never expose secret keys in frontend code.

## Email and scheduled publishing

- Email delivery requires SMTP configuration and testing.
- Scheduled publishing requires an external scheduler.
- Render free tier may not support long-running workers.

## Complete demonstration checklist

Creator Studio:
- Login and Studio access.
- Article creation, upload, pricing and publishing.
- Membership creation and management.
- Product creation and management.
- Event creation and ticket configuration.
- Promotions, readers, comments, transactions and finance.

Reader experience:
- Registration and login.
- Free article reading.
- Paid article purchase and entitlement.
- Membership subscription.
- Product purchase.
- Event ticket purchase.
- Account history.
- Community interactions.

## Remaining manual actions

1. Create GitHub repository connection.
2. Create Cloudflare Pages project.
3. Create Render service.
4. Create Supabase Free project.
5. Configure environment variables.
6. Configure Google OAuth and Paystack callbacks.
7. Run migrations.
8. Configure email provider.
9. Configure scheduler.

## Estimated costs

- Cloudflare Pages: free tier available.
- Render: free tier available with limitations.
- Supabase: free tier available.
- Email provider: free tier may be available.
- Object storage: free tier may be available.

## Status summary

| Area | Status |
|---|---|
| GitHub integration plan | PASS |
| Cloudflare Pages configuration | PASS |
| Render configuration | PARTIAL - start command depends on Gunicorn |
| Supabase separation | PASS |
| Same-origin proxy | PARTIAL - requires implementation |
| Media storage | PARTIAL - external storage needed |
| Payments in demo | PASS - TEST MODE |
| Email delivery | PARTIAL |
| Scheduled publishing | PARTIAL |
| Demonstration checklist | PASS |