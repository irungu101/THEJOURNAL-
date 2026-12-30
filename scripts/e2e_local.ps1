# Build the frontend, start Django on localhost with a local SQLite database
# (never Postgres/Supabase), seed test data and run the Playwright suite.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Py = $env:PYTHON
if (-not $Py) {
  if (Test-Path "$Root\backend\venv\Scripts\python.exe") {
    $Py = "$Root\backend\venv\Scripts\python.exe"
  } else {
    $Py = "python"
  }
}

$Db = "$Root\backend\e2e.sqlite3"
if (Test-Path $Db) { Remove-Item $Db -Force }
$env:E2E_DB_PATH = $Db
$env:DJANGO_SETTINGS_MODULE = "config.e2e_settings"
$env:E2E_FRONTEND_URL = "http://127.0.0.1:8000"
if (-not $env:E2E_BASE_URL) { $env:E2E_BASE_URL = "http://127.0.0.1:8000" }

Write-Host "==> Building frontend"
Push-Location "$Root\frontend"
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

Write-Host "==> Collecting static files"
Push-Location "$Root\backend"
& $Py manage.py collectstatic --noinput
& $Py manage.py migrate --noinput
& $Py manage.py seed_e2e --yes
Pop-Location

Write-Host "==> Starting app server on 127.0.0.1:8000"
$Server = Start-Process -FilePath $Py -ArgumentList "manage.py", "runserver", "127.0.0.1:8000", "--noreload", "--insecure", "--nothreading" -WorkingDirectory "$Root\backend" -PassThru -WindowStyle Hidden

try {
  $Ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $Response = Invoke-WebRequest -Uri "http://127.0.0.1:8000/health" -UseBasicParsing -TimeoutSec 2
      if ($Response.StatusCode -eq 200) { $Ready = $true; break }
    } catch {
      Start-Sleep -Seconds 1
    }
  }
  if (-not $Ready) { throw "Server did not become ready." }

  Push-Location "$Root\e2e"
  if ($args.Count -gt 0 -and $args[0] -eq "e2e:shots") {
    npm run e2e:shots
  } else {
    npm run e2e
  }
  $Exit = $LASTEXITCODE
  Pop-Location
  exit $Exit
} finally {
  if ($Server -and -not $Server.HasExited) { Stop-Process -Id $Server.Id -Force }
  if (Test-Path $Db) { Remove-Item $Db -Force }
}
