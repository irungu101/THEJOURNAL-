# Article publishing workflow

Creator Studio supports draft creation, editing, immediate publication, archival, reader previews, category and existing-tag assignment, access rules, and a supplied editorial cover-image library. Paid individual-access prices are validated against the currencies and minimums accepted by Paystack. Authenticated readers can purchase eligible `METERED_PREVIEW`, `ONE_TIME_PURCHASE`, and `MEMBER_OR_PURCHASE` articles through server-authoritative checkout; the backend determines the price, verifies the provider transaction, and activates reading access.

Scheduled articles are published by the Django management command:

```powershell
cd C:\path\to\creator-platform\backend
python manage.py publish_scheduled_articles
```

Configure the deployment's scheduler to run this command periodically (for example, once per minute). It publishes only due records still marked `SCHEDULED`, so repeated runs are safe. The repository does not configure a production scheduler; without one, scheduled articles remain scheduled until the command is run.

The supplied cover images are existing frontend static assets. Creator Studio also accepts hosted image URLs; file upload storage is not configured.
