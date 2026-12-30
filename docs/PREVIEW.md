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
python manage.py runserver 127.0.0.1:8000 --noreload --insecure --nothreading
```

`--nothreading` keeps SQLite on one request thread, so browser crawls do not hit
"database is locked" errors.

Open: http://127.0.0.1:8000/

The seeded accounts are printed by `seed_e2e` (owner, reader and member logins).
To start from a clean preview database, delete `backend\preview.sqlite3` before the commands.

To run the full Playwright browser journey with Edge:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\e2e_local.ps1
```
