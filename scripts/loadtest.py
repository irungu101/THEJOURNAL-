#!/usr/bin/env python3
"""Local load test for The Journal API.

Uses httpx and asyncio (dev only). Refuses any host other than localhost unless
--i-know-this-is-production is passed. Example:

    python scripts/loadtest.py --users 50 --duration 60 \
        --email loadtest-reader@example.test --password 'Local-only-password-1!'
"""
from __future__ import annotations

import argparse
import asyncio
import random
import statistics
import sys
import time
import urllib.parse
from dataclasses import dataclass, field

import httpx

LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


@dataclass
class Stats:
    latencies: list[float] = field(default_factory=list)
    errors: int = 0
    requests: int = 0


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int(round((pct / 100) * (len(ordered) - 1)))))
    return ordered[index]


def is_local(base_url: str) -> bool:
    host = urllib.parse.urlparse(base_url).hostname or ""
    return host in LOCAL_HOSTS


async def login(client: httpx.AsyncClient, base_url: str, email: str, password: str) -> bool:
    try:
        csrf = await client.get(f"{base_url}/api/v1/auth/csrf/")
        token = csrf.json().get("csrf_token", "")
        response = await client.post(
            f"{base_url}/api/v1/auth/login/",
            json={"email": email, "password": password, "remember_me": False},
            headers={"X-CSRFToken": token, "Referer": base_url},
        )
        return response.status_code == 200
    except Exception:
        return False


async def worker(
    client: httpx.AsyncClient,
    base_url: str,
    endpoints: list[str],
    deadline: float,
    stats: Stats,
    weights: list[int],
) -> None:
    while time.monotonic() < deadline:
        url = random.choices(endpoints, weights=weights, k=1)[0]
        started = time.perf_counter()
        stats.requests += 1
        try:
            response = await client.get(f"{base_url}{url}")
            if response.status_code >= 400:
                stats.errors += 1
        except Exception:
            stats.errors += 1
        stats.latencies.append((time.perf_counter() - started) * 1000)


async def main() -> int:
    parser = argparse.ArgumentParser(description="Load-test The Journal locally.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--users", type=int, default=50)
    parser.add_argument("--duration", type=float, default=60)
    parser.add_argument("--email", default="")
    parser.add_argument("--password", default="")
    parser.add_argument("--i-know-this-is-production", action="store_true")
    args = parser.parse_args()

    base_url = args.base_url.rstrip("/")
    if not is_local(base_url) and not args.i_know_this_is_production:
        print("Refusing to load-test a non-local host without --i-know-this-is-production.")
        return 2

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True, limits=httpx.Limits(max_connections=args.users * 2)) as client:
        slug = "sample"
        try:
            listing = await client.get(f"{base_url}/api/v1/articles/")
            payload = listing.json()
            results = payload.get("results") if isinstance(payload, dict) else payload
            if results:
                slug = results[0].get("slug") or slug
        except Exception:
            pass

        poll_ready = False
        if args.email and args.password:
            poll_ready = await login(client, base_url, args.email, args.password)
        channel_slug = "general"
        after_id = ""
        if poll_ready:
            try:
                channels = await client.get(f"{base_url}/api/v1/community/channels/")
                data = channels.json()
                rows = data.get("results") if isinstance(data, dict) else data
                if rows:
                    channel_slug = rows[0].get("slug") or channel_slug
                messages = await client.get(
                    f"{base_url}/api/v1/community/channels/{channel_slug}/messages/"
                )
                message_data = messages.json()
                message_rows = (
                    message_data.get("results") if isinstance(message_data, dict) else message_data
                )
                if message_rows:
                    after_id = str(message_rows[-1].get("id", ""))
            except Exception:
                pass
        poll_endpoint = f"/api/v1/community/channels/{channel_slug}/messages/"
        if after_id:
            poll_endpoint += f"?after={after_id}"

        endpoints = [
            "/",
            "/api/v1/articles/",
            f"/api/v1/articles/{slug}/",
            "/api/v1/site/settings/",
            "/api/v1/memberships/plans/",
            poll_endpoint,
            "/health/",
        ]
        weights = [15, 25, 25, 10, 10, 10, 5]
        deadline = time.monotonic() + args.duration
        stats = Stats()
        started = time.perf_counter()
        await asyncio.gather(
            *[
                worker(client, base_url, endpoints, deadline, stats, weights)
                for _ in range(args.users)
            ]
        )
        elapsed = max(0.001, time.perf_counter() - started)

    rps = stats.requests / elapsed
    error_rate = (stats.errors / stats.requests * 100) if stats.requests else 0.0
    print(f"Virtual users: {args.users} for {elapsed:.1f}s")
    print(f"Requests: {stats.requests}  RPS: {rps:.1f}  Errors: {stats.errors}")
    print(
        "Latency ms: p50={:.0f}  p95={:.0f}  p99={:.0f}  mean={:.0f}".format(
            percentile(stats.latencies, 50),
            percentile(stats.latencies, 95),
            percentile(stats.latencies, 99),
            statistics.fmean(stats.latencies) if stats.latencies else 0.0,
        )
    )
    print(f"Error rate: {error_rate:.2f}%")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
