# Newsletter operations

The newsletter signup form collects email addresses. The public subscription
endpoint records a pending request and sends one single-use, expiring
email-confirmation link to that one address. The subscriber is not active until
the link is redeemed. Resubscription after an opt-out requires confirmation
again. Public confirmation and unsubscribe links carry their token in the URL
fragment; the frontend posts the token to the API.

Newsletter sending is disabled. There is no screen, button, endpoint or
function to create newsletter drafts or send an email to all subscribers or all
users. The owner can open Studio → Newsletter and use "Download subscribers
(CSV)" to download the list. The CSV includes email, status, requested,
confirmed and unsubscribed dates. The old draft and campaign tables stay in the
database because migrations are non-destructive, but no code sends from them.

Newsletter mail uses the same Django email settings as owner invitations and
password resets: `EMAIL_BACKEND`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`,
`EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `EMAIL_USE_SSL`, and
`EMAIL_FROM_ADDRESS`. Local development can use Django's console backend.
Production must configure real provider credentials.
