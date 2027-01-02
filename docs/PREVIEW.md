# Local preview (Windows)

Run these commands from PowerShell in the project folder (`C:\Users\irung\creator-platform`).
They use a local SQLite database, never the live database or Supabase.

```powershell
$env:E2E_DB_PATH = "$PWD\backend\preview.sqlite3"
$env:DJANGO_SETTINGS_MODULE = "config.e2e_settings"
$env:E2E_FRONTEND_URL = "http://127.0.0.1:8000"

cd frontend
npm run build
cd ..\backend
python manage.py collectstatic --noinput
python manage.py migrate --noinput
python manage.py seed_e2e --yes
python manage.py runserver 127.0.0.1:8000 --noreload --insecure
```

`config.e2e_settings` turns on SQLite WAL mode for the local database file, so
the default threaded server does not hit "database is locked" errors during a
browser crawl. A plain `--nothreading` server is not used because Windows can
refuse connections when the browser opens many requests at once.

Open: http://127.0.0.1:8000/

The seeded accounts are printed by `seed_e2e` (owner, reader and member logins).
To start from a clean preview database, delete `backend\preview.sqlite3` before the commands.

To run the full Playwright browser journey with Edge:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\e2e_local.ps1
```

## Seeded local preview with --nothreading (design benchmark)

Run these commands from PowerShell in `C:\Users\irung\creator-platform`:

```powershell
$env:E2E_DB_PATH = "$PWD\backend\preview.sqlite3"
$env:DJANGO_SETTINGS_MODULE = "config.e2e_settings"
$env:E2E_FRONTEND_URL = "http://127.0.0.1:8000"

cd frontend
npm run build
cd ..\backend
python manage.py collectstatic --noinput
python manage.py migrate --noinput
python manage.py seed_e2e --yes
python manage.py runserver 127.0.0.1:8000 --noreload --insecure --nothreading
```

URL: http://127.0.0.1:8000/

If Windows refuses connections under `--nothreading` when many parallel requests open, use the same command without `--nothreading` (as noted above).


## Photo-editorial preview (Windows PowerShell, --nothreading)

```powershell
$env:E2E_DB_PATH = "$PWDackend\preview.sqlite3"
$env:DJANGO_SETTINGS_MODULE = "config.e2e_settings"
$env:E2E_FRONTEND_URL = "http://127.0.0.1:8000"

cd frontend
npm run build
cd ..ackend
python manage.py collectstatic --noinput
python manage.py migrate --noinput
python manage.py seed_e2e --yes
python manage.py runserver 127.0.0.1:8000 --noreload --insecure --nothreading
```

Stable URL: http://127.0.0.1:8000/
