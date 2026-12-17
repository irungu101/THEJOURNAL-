# Django backend foundation

## Architecture

The React application communicates with Django REST Framework over HTTP. Django
owns authentication, API behavior, business logic, and schema migrations. Django
connects to Supabase-hosted PostgreSQL with `psycopg` 3; the browser never
receives a database URL or connects to PostgreSQL directly. Supabase Auth is
not used.

The backend contains the Django project, the `accounts` app, session-based
reader authentication, membership plans and records, membership payment
initialization and verification, Paystack webhook processing, and a
database-backed health endpoint. Password-reset email delivery and community
APIs are not implemented here.

## Local setup (PowerShell)

From the repository root:

```powershell
Set-Location C:\Users\irung\creator-platform\backend
if (-not (Test-Path .\.venv\Scripts\python.exe)) { py -3.13 -m venv .venv }
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

The checked-in requirements use Django 5.2 LTS, which supports Python 3.13.
The backend virtual environment is `backend\.venv`.

## Environment variables

Create a local environment file:

```powershell
Copy-Item .\.env.example .\.env
```

Edit `backend\.env` locally. Generate a Django secret key with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

Set that value as `SECRET_KEY`; replace the example `DATABASE_URL` with the
connection URI from your Supabase project. Do not send secrets in chat or put
them in the frontend. The root `.gitignore` excludes `.env` files while
allowing `.env.example` to be tracked.

### Supabase connection URI

In the Supabase Dashboard, open the project, choose **Connect**, select
**Session pooler**, and copy its PostgreSQL URI. Use the host, port, username,
and database name exactly as provided; the pooler uses its own host and
username. Session Pooler is the recommended option for IPv4-only networks,
where a direct database connection may not be reachable.

Replace the URI's password placeholder only in `backend\.env`. Percent-encode
reserved characters in the password (for example `@`, `#`, `?`, `/`, or
spaces). The backend requires TLS and supplies `sslmode=require` if the URI
does not specify a stricter TLS mode.

Do not use the literal placeholders in `.env.example`; Django intentionally
refuses to start with the example secret or database URI.

## Database and migrations

The custom `accounts.User` model was configured in `AUTH_USER_MODEL` before
the initial migration was generated. The initial account migration defines
the user and creator-profile tables and is applied to the configured database.

For future model changes, generate and apply migrations with:

```powershell
python manage.py check
python manage.py makemigrations accounts
python manage.py migrate
```

`migrate` applies checked-in migrations to the PostgreSQL database configured
in `backend\.env`. Verify the target before running it.

Create an administrator after migrations have succeeded:

```powershell
python manage.py createsuperuser
```

The command prompts for the administrator email and password. Superusers are
assigned the `ADMIN` role.

## Run and test the API

Run Django and the Vite frontend in separate PowerShell windows.

Start Django locally:

```powershell
python manage.py runserver 127.0.0.1:8000
```

From the frontend directory, start Vite:

```powershell
Set-Location C:\Users\irung\creator-platform\frontend
npm.cmd run dev -- --host localhost
```

Vite serves `http://localhost:5173` and proxies `/api/` requests to Django at
`http://127.0.0.1:8000`. This keeps session and CSRF cookies on the frontend
origin during local development.

Request the health endpoint:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health/
```

The endpoint executes `SELECT 1` against the configured database. It returns
HTTP 200 with `database: connected` when reachable, or HTTP 503 with
`database: unavailable` when the database cannot be reached. The response
intentionally omits the connection string and driver error details. Use the
backend terminal output for local diagnosis and do not share credentials.

Useful local checks:

```powershell
python -m pip check
python manage.py check
python manage.py test apps.accounts apps.core --settings=config.test_settings
```

The authentication test settings use an in-memory SQLite database and
test-only configuration; automated tests do not create, migrate, or delete
anything in Supabase.

Configuration errors such as a missing `DATABASE_URL`, malformed PostgreSQL
URI, or a non-TLS `sslmode` are reported before connecting. DNS, timeout,
connection-refused, and authentication failures happen after parsing and
indicate a network, pooler, or credential problem; verify the URI against the
Supabase Dashboard without exposing its password.

## Reader authentication API

The browser uses Django's session authentication with an HttpOnly `sessionid`
cookie. Passwords and session identifiers are not written to local or session
storage.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/auth/csrf/` | Sets the CSRF cookie and returns a CSRF token. |
| `POST` | `/api/v1/auth/register/` | Creates a reader and starts a session. |
| `POST` | `/api/v1/auth/login/` | Authenticates with email and password. |
| `POST` | `/api/v1/auth/logout/` | Requires an authenticated session and ends it. |
| `GET` | `/api/v1/auth/me/` | Returns the current reader profile or HTTP 401. |

Registration accepts `email`, `display_name`, `password`, and
`password_confirmation`. Public registration always assigns the `READER` role;
role fields sent by a client are ignored. Login accepts `email`, `password`,
and the optional `remember_me` boolean. Successful registration and login return a `user` object containing `id`,
`email`, `display_name`, `role`, `created_at`, `is_publication_manager`, and
`is_primary_owner`. The `/auth/me/` response uses the same profile shape.
Manager flags are derived from Django's authorization policy and active
`PublicationManager` record; they do not expose manager records or audit data.
Active superusers and `ADMIN` accounts are publication managers. Other accounts
need an active manager record, and only its active primary owner receives
`is_primary_owner: true`.

Before each state-changing request, the frontend fetches the CSRF endpoint,
sends its token in `X-CSRFToken`, and includes cookies with the request.
Registration, login, and logout are CSRF-protected; Django's CSRF middleware
is not disabled. Invalid credentials produce the same generic response for
unknown email addresses and incorrect passwords.

The current password-recovery interface is intentionally informational: it
does not submit a request or claim that an email was sent. Implementing
recovery requires configuring and verifying an email delivery provider and a
secure reset-link flow.

## Membership and article payments with Paystack

The backend initializes and verifies membership and individual article
payments. It is the authority for plan or article price, currency, reader
identity, payment state, access activation, and entitlements. The frontend must
not connect to the database or declare a payment successful based on a browser
redirect.

Configure these variables in `backend\.env` only:

| Variable | Purpose |
| --- | --- |
| `PAYSTACK_PUBLIC_KEY` | Paystack public key. Used only for environment-mode consistency; never sent to readers. |
| `PAYSTACK_SECRET_KEY` | Backend API key for transaction initialization, verification, and the deprecated webhook signature fallback. |
| `PAYSTACK_BASE_URL` | Paystack API base URL; keep the official `https://api.paystack.co` default. |
| `PAYSTACK_WEBHOOK_SECRET` | Current `whsec_` webhook signing secret for the selected Paystack mode. |
| `PAYSTACK_WEBHOOK_SECRET_PREVIOUS` | Optional previous signing secret during the Dashboard rotation overlap. Remove it when overlap ends. |

Use matching test-mode public/secret keys and the test-mode webhook signing
secret while developing. For live deployment, configure matching live keys and
the live-mode signing secret in the hosting provider's backend-only secret
store. Do not copy values into source control, frontend environment variables,
logs, or support requests. The example file contains empty placeholders; it
does not contain live credentials.

### Paystack Dashboard webhook setup

Configure the webhook URL under **Developers > API configuration** in the
Paystack Dashboard:

`https://<your-api-host>/api/v1/payments/webhook/`

Configure test and live webhook URLs and signing secrets in their corresponding
Paystack modes. Enable or generate the webhook signing secret in the Dashboard.
During secret rotation, deploy the new value as `PAYSTACK_WEBHOOK_SECRET` and
the still-valid old value as `PAYSTACK_WEBHOOK_SECRET_PREVIOUS`; remove the
previous value after Paystack's overlap period. Do not use the test signing
secret for live webhooks.

The webhook accepts only `charge.success` for known membership or article
purchase transactions. It validates the exact raw request
body before parsing JSON. The current `Paystack-Signature` format is
timestamped HMAC-SHA512 over `<timestamp>.<raw-body>`, checked with a
constant-time comparison and a 300-second timestamp tolerance. Multiple `v1`
signatures are checked against both configured secrets to support rotation.
The deprecated `X-Paystack-Signature` format is accepted only when the current
header is absent; it is an untimestamped HMAC-SHA512 of the raw body keyed by
`PAYSTACK_SECRET_KEY`. A malformed current signature never falls back to the
legacy header. The signing secret and API secret are separate credentials.
See Paystack's [webhook documentation](https://paystack.com/docs/v2/developer-tools/integration/webhooks)
for current Dashboard and delivery details.

### Membership payment lifecycle

1. An authenticated reader posts a plan identifier to
   `/api/v1/payments/membership/initialize/`. Django reads price, currency, and
   reader email from its own records, creates a pending transaction, and
   requests a Paystack checkout URL.
2. The browser may return the transaction reference to
   `/api/v1/payments/verify/`. Django independently calls Paystack's Verify
   Transaction API. A browser redirect or client-supplied success value is
   never proof of payment.
3. Paystack may also send `charge.success` to the webhook URL. Django verifies
   the signature, finds the existing transaction, and independently calls the
   same Paystack verification API.
4. Both paths use one transaction-locked service to validate the provider
   status, reference, amount, currency, and customer email when available, then
   confirm the transaction and activate the intended membership and
   entitlement atomically.
5. Repeated verification or webhook delivery is safe. Unknown references and
   unsupported event names are acknowledged without creating records.
   Provider outages and activation failures return a retryable error and do
   not falsely fail or confirm the payment.

### Individual article purchase lifecycle

1. An authenticated reader posts an article ID to
   `/api/v1/payments/article/initialize/`. Django requires a published article
   with an eligible paid access mode, reads the price and currency from that
   article, and creates a pending purchase and payment transaction.
2. The browser redirects to the server-returned Paystack checkout URL. The
   configured frontend return route is `/article-payment/return`; the return
   page submits the reference to `/api/v1/payments/article/verify/`.
3. Django verifies the reference directly with Paystack and checks the
   transaction owner, provider reference, amount, currency, and customer email
   when available. Only a matching successful payment activates the purchase
   and its entitlement.
4. Signed `charge.success` webhooks use the stored transaction type and article
   relation to select the same verification and activation service. Repeated
   browser verification and webhook delivery are idempotent. Existing access
   and pending purchases cannot be charged again through a second checkout
   initialization.

The browser never receives authority to set an article price or grant access.
Membership access remains governed by the existing membership entitlement
rules; membership initialization and its return route are unchanged.

`PaymentTransaction.PENDING` intentionally covers the pre-initialization/
awaiting-payment and retryable verification states. A stored external reference
means Paystack initialization returned successfully; a missing reference means
initialization did not finish. Only the atomic confirmation-and-activation
process writes `SUCCESSFUL` and `confirmed_at`. Temporary API responses
(`pending`, `verification_unavailable`, or `activation_pending`) distinguish
retry conditions without adding ambiguous persisted statuses.

Reader status remains available through read-only, session-authenticated
membership, article-purchase, entitlement, and transaction endpoints under
`/api/v1/memberships/me/`. Each endpoint returns only the authenticated
reader's own records. Transaction responses do not expose provider metadata or
external references.

### Testing and deployment readiness

Use Paystack test-mode credentials and
[test payment details](https://paystack.com/docs/v2/developer-tools/integration/test-payments)
from Paystack's official documentation. For local webhook testing, expose the
local API using a trusted HTTPS tunnel and configure the temporary public URL
as the **test-mode** webhook URL. Never initiate a live payment as part of
automated tests; tests mock Paystack API calls and use isolated database data.
The default test settings use in-memory SQLite. Row-lock concurrency tests are
feature-gated and skipped on SQLite; run them against an isolated PostgreSQL
test database before deployment.

Before enabling live checkout, configure the live API keys and webhook signing
secret in the backend deployment environment, register the public HTTPS
webhook URL in the live Dashboard, confirm signature delivery and verification
in a controlled live readiness check, and monitor retryable webhook failures.
Article and membership checkout use one-time Paystack transactions. Recurring
billing and automated refunds through Paystack are not implemented.

## Production session and CSRF requirements

- Serve the frontend and API over HTTPS. With `DEBUG=False`, Django marks
  session and CSRF cookies `Secure`; the session cookie is always `HttpOnly`.
- Use `SameSite=Lax` for a same-site deployment. Prefer serving the API behind
  the frontend's origin (for example, through a reverse proxy) so browsers can
  send the session cookie without cross-site cookie settings.
- Set a strong private `SECRET_KEY`, `DEBUG=False`, explicit `ALLOWED_HOSTS`,
  and `FRONTEND_URL` for the deployed HTTPS origin. `FRONTEND_URL` supplies
  the allowed CORS and CSRF origin. Keep CORS limited to trusted frontend
  origins.
- If a cross-site frontend/API deployment is unavoidable, configure
  credentialed CORS, CSRF trusted origins, and `SameSite=None; Secure`
  cookies together in Django settings, and test that deployment in supported
  browsers.

## Security boundaries

- CORS is restricted to `FRONTEND_URL` (default
  `http://localhost:5173`) and only the `/api/` paths.
- Django session authentication and CSRF middleware remain enabled. The health
  and CSRF bootstrap endpoints are public; `/me/` requires an authenticated
  session and logout requires both authentication and a valid CSRF token.
- `SECRET_KEY`, `DATABASE_URL`, and other private settings belong only in the
  backend environment.
- Client-side checks are not authorization. Future protected data and actions
  must be enforced by Django against the authenticated user and database.
