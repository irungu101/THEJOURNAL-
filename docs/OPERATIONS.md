# Operations Guide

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
