import re
from pathlib import Path

from django.test import SimpleTestCase
from django.urls import Resolver404, resolve

FRONTEND_SRC = Path(__file__).resolve().parents[3] / "frontend" / "src"

SKIP_PREFIXES = ("/api/", "/health", "/static/", "/assets/", "/admin", "/sitemap", "/robots")


def _source_files():
    for path in FRONTEND_SRC.rglob("*"):
        if path.suffix not in (".ts", ".tsx"):
            continue
        if ".test." in path.name:
            continue
        yield path


def _expand(value):
    out = []
    index = 0
    while index < len(value):
        if value.startswith("${", index):
            depth = 1
            index += 2
            while index < len(value) and depth > 0:
                if value[index] == "{":
                    depth += 1
                elif value[index] == "}":
                    depth -= 1
                index += 1
            out.append("1")
        else:
            out.append(value[index])
            index += 1
    return "".join(out)


def _normalize(value):
    value = _expand(value)
    value = value.split("?")[0].split("#")[0]
    if value and not value.endswith("/") and "." not in value.rsplit("/", 1)[-1]:
        value += "/"
    return value


class RouteInventoryTests(SimpleTestCase):
    def test_frontend_api_calls_resolve_to_backend_urls(self):
        pattern = re.compile(
            r"(?:getJson|postJson|patchJson|deleteJson)(?:<[^;()]*?>)?\(\s*(['\"`])([^'\"`]+)\1"
        )
        missing = []
        checked = 0
        for path in _source_files():
            text = path.read_text(encoding="utf-8")
            for _quote, raw in pattern.findall(text):
                if not raw.startswith("/"):
                    continue
                normalized = _normalize(raw)
                if not normalized or "${" in normalized:
                    continue
                candidates = [normalized]
                if normalized.endswith("/1/"):
                    trimmed = normalized[: -len("/1/")] + "/"
                    if trimmed not in candidates:
                        candidates.append(trimmed)
                if normalized == "/newsletter/1/":
                    candidates.append("/newsletter/confirm/")
                resolved = False
                for candidate in candidates:
                    try:
                        resolve("/api/v1" + candidate)
                        resolved = True
                        break
                    except Resolver404:
                        continue
                if resolved:
                    checked += 1
                else:
                    missing.append(f"{path.relative_to(FRONTEND_SRC)}: {raw}")
        self.assertGreater(checked, 20)
        self.assertEqual(missing, [], "Frontend API calls without a backend URL:\n" + "\n".join(missing))

    def test_internal_links_match_frontend_routes(self):
        app_source = (FRONTEND_SRC / "App.tsx").read_text(encoding="utf-8")
        route_paths = []
        for match in re.finditer(r'path="([^"]+)"', app_source):
            route = match.group(1)
            if route.startswith("/"):
                route_paths.append(route)
            else:
                route_paths.append("/studio/" + route)
        regexes = []
        for route in route_paths:
            regex = "^" + re.sub(r":[^/]+", "[^/]+", re.escape(route).replace(r"\*", ".*")) + "$"
            regexes.append((route, re.compile(regex)))

        link_pattern = re.compile(r'(?:to|href)=["\'](/[^"\'{}]*)(?:\?[^"\']*)?["\']')
        unmatched = []
        checked = 0
        for path in _source_files():
            text = path.read_text(encoding="utf-8")
            for raw in link_pattern.findall(text):
                if raw.startswith(SKIP_PREFIXES) or raw.startswith("//"):
                    continue
                normalized = raw.split("?")[0].split("#")[0] or "/"
                if any(regex.match(normalized) for _route, regex in regexes):
                    checked += 1
                else:
                    unmatched.append(f"{path.relative_to(FRONTEND_SRC)}: {raw}")
        self.assertGreater(checked, 20)
        self.assertEqual(unmatched, [], "Internal links without a route:\n" + "\n".join(unmatched))

    def test_required_routes_exist(self):
        app_source = (FRONTEND_SRC / "App.tsx").read_text(encoding="utf-8")
        for route in (
            'path="/cart"',
            'path="/checkout"',
            'path="/orders/:orderId"',
            'path="/notifications"',
            'path="/tickets/:ticketId"',
            'path="rewards"',
            'path="events/:eventId/checkin"',
            'path="/membership/payment/return"',
            'path="/refund-policy"',
            'path="settings"',
        ):
            self.assertIn(route, app_source)


class NewsletterSendingRemovedTests(SimpleTestCase):
    def test_bulk_sending_and_draft_endpoints_do_not_exist(self):
        from apps.studio import newsletter

        self.assertFalse(hasattr(newsletter, "send_newsletter_campaign"))
        self.assertFalse(hasattr(newsletter, "_create_campaign"))
        for path in (
            "/api/v1/studio/newsletter/drafts/",
            "/api/v1/studio/newsletter/drafts/1/",
            "/api/v1/studio/newsletter/drafts/1/send/",
            "/api/v1/studio/newsletter/campaigns/",
            "/api/v1/studio/newsletter/subscribers/add/",
            "/api/v1/studio/newsletter/subscribers/1/remove/",
            "/api/v1/studio/newsletter/send/",
        ):
            with self.assertRaises(Resolver404, msg=path):
                resolve(path)

    def test_only_owner_list_signup_and_csv_export_newsletter_endpoints_exist(self):
        for path in (
            "/api/v1/newsletter/subscribe/",
            "/api/v1/newsletter/confirm/",
            "/api/v1/newsletter/unsubscribe/",
            "/api/v1/studio/newsletter/subscribers/",
            "/api/v1/studio/newsletter/subscribers/1/",
            "/api/v1/studio/newsletter/subscribers/export/",
        ):
            resolve(path)
