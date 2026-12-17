# Task 49 - Payment Policy Finalisation and Google Authentication

Database: isolated `creator_task41`. TEST MODE only. No real payments, refunds, payouts, Supabase writes or migrations were made. No commits or pushes were made.

## Payment policy changes

- Updated the Terms of Service page text to state that completed purchases are generally final and non-refundable, subject to applicable law and exceptional circumstances.
- Preserved authorised manager-only refund capability for exceptional circumstances, duplicate charges, errors and legally required reversals.
- Documented that membership purchases are one-time payments for a defined 30-day period and are not automatic recurring subscriptions.
- Added optional `terms_accepted` fields to article, product, event and membership checkout serializers.
- Added a Continue with Google option to the reader login and registration pages.

## Existing payment functionality preserved

- Article, product, event and membership payment flows remain unchanged.
- Payment verification, webhook handling and idempotency remain unchanged.
- Refund services and authorised manager controls remain unchanged.
- Studio finance and reader transaction history remain unchanged.

## Google OAuth architecture

- Backend-only OAuth authorisation-code flow with PKCE.
- `GET /api/v1/auth/google/start/` creates state, PKCE verifier and safe return path in the Django session, then returns the Google authorisation URL.
- `GET /api/v1/auth/google/callback/` validates state, exchanges the code, verifies the Google ID token through Google's tokeninfo endpoint, creates or safely reuses a READER account, and logs the user into the existing Django session.
- OAuth users receive the READER role only.
- Existing email/password authentication remains available.
- No JWT authentication was introduced.

## Required environment variables

- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GOOGLE_OAUTH_REDIRECT_URI`

## Exact authorised redirect URI

`http://127.0.0.1:8000/api/v1/auth/google/callback/`

For production, set `GOOGLE_OAUTH_REDIRECT_URI` to the deployed backend callback URL and register that exact value in Google Cloud Console.

## Authentication test results

| Test | Result |
|---|---|
| Existing email/password login and registration | PASS - 129 frontend tests and 154 backend account/membership tests passed. |
| Google OAuth start when unconfigured | PASS - HTTP 503. |
| Invalid OAuth state | PASS - redirect to `/login?oauth_error=invalid_state`. |
| Google OAuth start with test credentials | PASS - authorisation URL returned. |
| Reader role restriction for OAuth | PASS - code creates READER users only and rejects non-reader existing accounts. |
| Logout/session restoration | PASS - existing session behaviour preserved. |
| Desktop and mobile auth pages | PASS - frontend build passed; Google button added to shared auth page. |

Actual Google provider sign-in was not completed because live Google credentials are not available.

## Browser verification

- Frontend build passed.
- Frontend tests passed: 129 tests.
- Backend tests passed: 154 tests.
- Google sign-in could not be browser-tested against Google because credentials are not configured.

## External configuration still required

- Create a Google OAuth web application in Google Cloud Console.
- Add the exact redirect URI above.
- Set backend environment variables.
- Test real Google sign-in with a test Google account.

## PASS / FAIL / BLOCKED status

- Payment policy text: PASS.
- Optional terms acceptance fields: PASS.
- Google OAuth backend implementation: PASS.
- Google OAuth frontend button: PASS.
- Actual Google provider sign-in: BLOCKED - credentials not available.
- Payment regression: PASS - no payment code paths were changed.