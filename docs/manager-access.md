# Publication manager access

The publication uses explicit `PublicationManager` records for Studio access.
`CREATOR` and `ADMIN` roles alone do not grant Studio access. Django superusers
retain an exceptional recovery path. The current primary owner is the only
non-superuser who can grant/revoke secondary manager access or initiate a
normal ownership transfer.

## Initial primary-owner invitation

After the account-action migration has been reviewed and deployed to the
intended database, an active Django superuser can send the first owner
invitation:

```powershell
Set-Location backend
python manage.py invite_primary_owner --email creator@example.com --display-name "Creator Name" --actor-email bootstrap-admin@example.com
```

The command refuses to proceed if an account or primary owner already exists
for the supplied email/publication. The creator sets their own password using
the single-use link. In local `DEBUG` mode the command also prints a setup link;
production never prints or returns the invitation token outside the email.

## Trusted secondary manager

Provision the developer with a separate email/account:

```powershell
Set-Location backend
python manage.py provision_publication_manager --email developer@example.com --display-name "Developer Name" --actor-email bootstrap-admin@example.com
```

An active existing account is associated without changing its password. A new
account is created inactive with an unusable password and receives a
single-use setup invitation; redeeming it activates the account and grants
secondary manager access. The command rejects an attempt to provision the
primary owner's account as a secondary manager. It does not choose an email
address or password automatically.

Both managers enter the same Studio using their own accounts. To transfer
ownership, the current primary owner must select an active secondary manager
through the authenticated ownership-transfer endpoint. The superuser
recovery endpoint is reserved for exceptional recovery and is recorded in the
audit log.

Sensitive account endpoints use scoped Django REST Framework throttles. Local
development uses process-local memory cache. Production defaults to Django's
shared database cache so limits are shared by application workers. Create its
cache table only after independently verifying the intended database and its
backup/recovery position:

```powershell
Set-Location backend
python manage.py createcachetable creator_platform_throttle_cache
```

Changing the cache backend requires configuring the corresponding shared
backend consistently across all application workers.

## Email configuration

Local development defaults to Django's console email backend. Production
defaults to SMTP and will reject mail delivery until SMTP is configured. Set
the following environment variable names as appropriate; never commit their
secret values:

- `EMAIL_BACKEND`
- `EMAIL_HOST`
- `EMAIL_PORT`
- `EMAIL_HOST_USER`
- `EMAIL_HOST_PASSWORD`
- `EMAIL_USE_TLS`
- `EMAIL_USE_SSL`
- `EMAIL_FROM_ADDRESS`
- `FRONTEND_URL`
- `ACCOUNT_INVITATION_TIMEOUT`
- `PASSWORD_RESET_TIMEOUT`

Real invitations and password-reset links require a working production email
backend, SMTP host/port, sender address, and credentials where required.
`EMAIL_USE_TLS` and `EMAIL_USE_SSL` must not both be enabled.

## Audit and deployment safety

Owner invitations, bootstraps, transfers, recoveries, and manager activation
or revocation are stored in the read-only Django admin audit log. Action tokens
are random, single-use, expiring, and stored as SHA-256 hashes. The local
accounts migration must be reviewed and tested on an isolated database before
any deployment. This workflow does not authorize applying migrations or
provisioning accounts directly against a live database without the required
backup and deployment approval.
