# Newsletter operations

The public subscription endpoint records a pending request and sends a
single-use, expiring email-confirmation link. The subscriber is not eligible
for campaigns until that link is redeemed. Resubscription after an opt-out
requires confirmation again. Public confirmation and unsubscribe links carry
their token in the URL fragment; the frontend posts the token to the API rather
than sending it in an initial page request.

Studio managers can view and filter subscriber status, export a CSV, request a
new opt-in confirmation, remove an address from future campaigns, preview a
draft, and send a draft to all currently confirmed subscribers. Each draft can
create only one campaign. The API sends individual messages (not a shared
recipient list), includes a one-use unsubscribe link, and records each
provider acceptance or failure. A successful SMTP submission means only that
the configured provider accepted the message; it does not prove inbox delivery
or provide bounce tracking. Sent drafts are locked against further editing.

Newsletter mail uses the same Django email settings as owner invitations and
password resets: `EMAIL_BACKEND`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`,
`EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `EMAIL_USE_SSL`, and
`EMAIL_FROM_ADDRESS`. Local development can use Django's console backend.
Production must configure real provider credentials; a failed provider call is
reported and recorded rather than treated as a successful send.

Campaign sending is synchronous and is intended for the current single
publication's modest list size. Use a provider with suitable SMTP quotas and
timeouts; a durable asynchronous delivery queue, delivery/bounce webhooks and
retry workflow are not part of this implementation. Do not retry a campaign by
resending its draft; create a new draft after reviewing failed-recipient
records.
