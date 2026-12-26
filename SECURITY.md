# Security Policy

## Reporting a vulnerability

Please report suspected security problems privately. Do not open a public issue
and do not include secret values, passwords, payment details, or database URLs
in any message.

- Email the site's contact address (the address shown on The Journal's contact
  page) or the owner notification email configured for the publication.
- Include the page or endpoint, what you did, and what you saw. Screenshots
  are welcome if they contain no personal data.
- You will get an acknowledgement within 3 working days and an update when the
  problem is fixed.

## Scope

This policy covers the web app (frontend), the API (backend), and the
deployment configuration in this repository. It does not cover third-party
services (for example Paystack or Supabase), which have their own policies.

## What we do

- Run dependency audits (pip-audit, npm audit) and static checks (bandit) in CI.
- Run a secret scan over the working tree and git history in CI.
- Keep secrets in environment variables only. They are never stored in git.
- Rotate any key immediately if it is exposed. If a key is ever found in git
  history, rotate it - removing the commit is not enough.

## Supported versions

Only the current `main` branch receives security fixes.
