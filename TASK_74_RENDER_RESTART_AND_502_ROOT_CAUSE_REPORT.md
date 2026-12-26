# Task 74 — Render Restart and Production 502 Root Cause Report

Date: 18 December 2026

## 1. Timeline reconstructed from supplied logs

- Gunicorn starts with `cd backend && gunicorn config.wsgi:application`.
- Gunicorn listens on `0.0.0.0:10000`.
- A sync worker boots successfully.
- `/api/v1/auth/me/` returns HTTP 401. This is expected for an unauthenticated request and is not a failure.
- Gunicorn receives SIGTERM at 16:01:45 and shuts down.
- Gunicorn starts again at 16:05:11 and boots successfully.
- Gunicorn receives another SIGTERM at 16:24:12 and shuts down.
- The supplied excerpts contain no Python traceback and no explicit database failure.

## 2. Confirmed facts versus hypotheses

Confirmed:
- The application process starts successfully.
- The configured port binding is `0.0.0.0:10000`, which matches Render's expected port.
- The start command in `render.yaml` is `cd backend && gunicorn config.wsgi:application`.
- The health endpoint `/api/health/` exists and returns HTTP 200 locally with a connected database.
- The root path `/` serves the frontend application locally and returns HTTP 200.
- The 401 responses are expected security behaviour, not errors.

Hypotheses, not confirmed:
- The SIGTERM signals may be normal Render deployments or infrastructure restarts.
- The SIGTERM signals may be abnormal terminations due to health-check or resource issues.
- The current 502 may have started after the supplied log interval.
- A database or resource issue may occur outside the supplied excerpts.

## 3. Whether the termination signals are normal or abnormal

The SIGTERM events alone do not prove a crash. Render can send SIGTERM during a normal deployment, service replacement, or platform restart. They can also indicate an abnormal termination.

Evidence needed to decide:
- Deployment identifiers and timestamps.
- Whether each SIGTERM coincides with a new deployment.
- Whether health checks failed before termination.
- Whether CPU, memory, or worker timeout limits were exceeded.
- Whether the service restarted automatically after each SIGTERM.

## 4. Health-check and port configuration findings

- `render.yaml` does not set an explicit `healthCheckPath`.
- The start command uses Gunicorn on the default Render port.
- The Django health endpoint is `/api/health/`.
- `/` returns the frontend application.
- If Render uses `/` as its default health path, the application should return HTTP 200.
- If Render is configured to use `/api/health/`, that endpoint also returns HTTP 200 locally.

No health-check configuration defect is proven from the available evidence.

## 5. Remaining evidence needed

To resolve the uncertainty, provide redacted excerpts or screenshots for:
1. Render deployment events and deployment identifiers around 16:01, 16:05 and 16:24.
2. Health-check results before each SIGTERM.
3. Runtime logs after 16:24, including the period when the 502 began.
4. Any resource, OOM, worker timeout, or instance replacement messages.
5. The configured health-check path in the Render service settings.

Do not provide environment-variable values or credentials.

## 6. Safest recovery action

Do not restart, redeploy, change settings, run migrations, or modify data yet.

First obtain the missing Render deployment and runtime evidence. If the logs show a normal deployment, wait for the current deployment to finish and re-test `/api/health/`. If they show a failed health check or resource limit, address that specific cause with owner approval before any deployment.
