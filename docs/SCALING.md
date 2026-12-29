# Scaling and capacity plan

The Journal runs on a free Render web service and a free Supabase database. This
plan explains the current limits, how to spot trouble, and the order to upgrade
when the publication grows.

## Current limits

| Service | Plan | Limit that matters first |
| --- | --- | --- |
| Render web service | Free | 512 MB RAM, shared CPU, one worker. Sleeps after 15 minutes with no traffic. First request after sleep (cold start) takes about 30 to 60 seconds. |
| Supabase PostgreSQL | Free | About 500 MB database storage, a limited number of direct connections (use the Session Pooler), project pauses after about a week of inactivity, 1 GB file storage. |
| Paystack | Live keys | Payments are verified server-side. Slow database queries can delay verification. |

## How to measure

Run the load test locally against a seeded SQLite database:

```bash
cd backend
python manage.py migrate --settings=config.e2e_settings
python manage.py seed_loadtest --settings=config.e2e_settings
python manage.py runserver 127.0.0.1:8000 --settings=config.e2e_settings --noreload
# in another terminal, from the project root with httpx installed:
python scripts/loadtest.py --users 50 --duration 60 \
  --email loadtest-reader@example.test --password 'Loadtest-password-1!'
```

The script refuses any non-local host unless `--i-know-this-is-production` is
passed. Local SQLite numbers are only a rough guide; the live site runs Django
with gunicorn and Postgres on a single small instance, so real capacity is lower
than a fast local machine. Use the numbers to compare changes, not to promise a
specific production limit.

### Local baseline (recorded during Part I)

Measured on a local Windows machine with Django's development server and a
seeded SQLite database holding 500 articles, 2,000 users and 50,000 community
messages, on 29 December 2026. These numbers are only a rough guide: the
development server, SQLite and console logging are much slower than gunicorn
and PostgreSQL, so do not treat them as production capacity.

| Run | Requests | RPS | p50 | p95 | p99 | Error rate |
| --- | --- | --- | --- | --- | --- | --- |
| 20 users, 8 seconds | 842 | 103.7 | 114 ms | 579 ms | 956 ms | 9.26% (community poll was rejected until the seeded reader got a pass) |
| 50 users, 10 seconds (before seeding a member pass) | 1059 | 102.4 | 346 ms | 1314 ms | 1947 ms | 9.07% (same 403 on community poll) |
| 50 users, 10 seconds (after pass, all endpoints 200) | 351 | 26.8 | 405 ms | 6815 ms | 12173 ms | 0.00% |

The honest reading: the error was a seeding mistake, not a product bug; after
fixing the seed, all requests succeeded but the dev server fell behind under 50
concurrent users, mostly on the community messages endpoint. Real production
behaviour must be checked on Render/Supabase with a small number of users,
never with a destructive load test against the live database.

## Measured capacity and known bottlenecks

| Area | What was observed | Change made |
| --- | --- | --- |
| Community polling | Every open tab polled on a fixed timer, multiplying requests when several tabs were open. | Part H added one shared poller per browser, ±20% jitter, exponential backoff, and pausing when the tab is hidden. |
| Client requests | Repeated identical GETs and retries on errors added load during busy periods. | Part H deduplicates simultaneous GETs, aborts stale route requests on navigation, retries GETs at most twice, and honours `Retry-After` for 429 responses. |
| Health checks | Old health checks touched the database, so uptime monitors woke it. | `/health` stays database-free; `/health/ready` runs `SELECT 1` with a short timeout, is never cached, and returns 503 with no sensitive details. |
| Community messages under load | The 50,000-message seed showed slow community message responses on the development server. | Keep the `after=` incremental poll and the shared poller; add a database index review before a large launch (see upgrade triggers). |
| Cold starts | First request after 15 idle minutes waits for Render to wake. | Keep `/health` fast; the frontend shows a calm "Waking things up" notice while retrying. Upgrading to an always-on instance removes this. |

## Symptom -> likely cause -> fix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| First visit after a quiet period takes 30 to 60 seconds | Render free service was asleep | Wait for it to wake; upgrade to a paid always-on Render instance when this hurts readers. |
| 503 responses during a busy launch | One worker or 512 MB RAM is saturated, or the database is slow | Reduce concurrent polling, check Render logs and Supabase CPU, then upgrade the Render instance or database plan. |
| Requests fail with database connection errors | Supabase connection limit reached (often from many open connections or the wrong pooler port) | Use the Session Pooler URI, keep one gunicorn worker, check Supabase connection graphs. |
| Errors mention missing cache table or rate limiting fails open | Database cache table missing or cache backend unreachable | Part A adds an idempotent migration and an in-memory fallback with a warning, so logins and payments keep working. |
| Site is slow while rendering many images or scripts | Large downloads or no CDN | Put Cloudflare (or another CDN) in front with `/api` never cached, see below. |
| Database size near the free limit | Many community messages or uploads | Prune old spam, move images to storage, then upgrade the Supabase plan. |
| Payments confirm slowly or time out | Paystack webhook waiting on a busy worker/database | Keep one worker responsive; check `/health/ready`; move background work to a worker when available. |

## Upgrade triggers, in order

Upgrade only when the trigger is real, not by default:

1. **Paid always-on Render instance** when cold starts (30 to 60 seconds) are
   hurting readers, or when the launch traffic needs more than one instance.
   Trigger: readers or payments waiting on a waking service.
2. **Larger database plan** when Supabase storage is above about 70% of 500 MB,
   or when connection limits / slow queries block writes. Trigger: storage
   graph or regular connection errors.
3. **Custom domain with Cloudflare in front** for CDN, WAF and DDoS protection.
   Cache static assets and public pages only. **Never cache `/api`**, Studio,
   login, payment-return or account pages. Trigger: public launch, bot traffic,
   or global readers seeing slow static assets.
4. **Managed Redis** for shared cache, rate limiting and locks across workers.
   Trigger: more than one web worker, or database cache contention. Do not add
   Redis before there are multiple workers.
5. **A background worker** for emails, receipts, exports and slow jobs. Trigger:
   requests time out while sending email or exporting data. Keep payment
   verification synchronous.
6. **Read replicas** when read traffic (articles, community) slows writes or
   the database CPU stays high. Trigger: Supabase CPU above about 70% at normal
   load, after indexes and caching are already tuned.

## Weekly owner health checklist

- [ ] UptimeRobot monitors `https://thejournal-77av.onrender.com/health` every
      5 minutes (database-free). Do not point the 5-minute monitor at
      `/health/ready`; use it only for a quick manual readiness check.
- [ ] Check the Render service logs for repeated 5xx errors, 503s, slow
      requests or "rate-limit cache unavailable" warnings.
- [ ] Check Supabase usage: database size, connections, CPU, and whether the
      free project was paused.
- [ ] Apply dependency updates in a branch, run the backend and frontend tests,
      and deploy through `main`.
- [ ] Open Studio > Settings > Security log and look for unexpected failed
      logins, lockouts, bans or role changes.
- [ ] Confirm the latest backup restore has been tested (see
      `docs/OPERATIONS.md`) when backups are enabled.
- [ ] Check Render and Supabase billing notices so a plan limit is not reached
      without warning.
