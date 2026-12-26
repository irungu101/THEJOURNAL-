"""Authorization matrix test for every API route.

Every Django URL pattern under /api/ must be listed in
apps/core/security/permission_matrix.py. For each route the test calls it
as an anonymous visitor, a reader, an active community member, a staff
moderator, the owner, and a banned reader, and checks the allowed or
denied outcome for that role.
"""

import re
from datetime import timedelta
from decimal import Decimal

from django.test import Client, TestCase
from django.urls import get_resolver
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.memberships.models import Membership, MembershipPlan

from .security.permission_matrix import ROUTE_ROLES

# Routes that answer 503 while an optional integration is not configured in tests.
OPTIONAL_INTEGRATIONS = {
    "/api/v1/auth/google/start/",
    "/api/v1/auth/google/callback/",
}

ALLOWED_ROLES = {
    "public": {"anonymous", "reader", "member", "staff", "owner"},
    "authenticated": {"reader", "member", "staff", "owner"},
    "reader_account": {"reader", "member"},
    "member": {"member", "staff", "owner"},
    "owner_or_staff": {"staff", "owner"},
    "staff_scan_only": {"staff", "owner"},
    "owner_only": {"owner"},
}


def _sample(pattern):
    value = str(pattern)
    value = re.sub(r"<int:[^>]+>", "1", value)
    value = re.sub(r"<slug:[^>]+>", "sample", value)
    value = re.sub(r"<str:[^>]+>", "sample", value)
    value = re.sub(r"<path:[^>]+>", "sample", value)
    return value


def api_paths():
    paths = []

    def walk(patterns, prefix=""):
        for pattern in patterns:
            if hasattr(pattern, "url_patterns"):
                walk(pattern.url_patterns, prefix + _sample(pattern.pattern))
            else:
                url = "/" + prefix + _sample(pattern.pattern)
                if url.startswith("/api/"):
                    paths.append(url)

    walk(get_resolver().url_patterns)
    return sorted(set(paths))


class PermissionMatrixTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.reader = User.objects.create_user(
            email="matrix-reader@example.test",
            password="Reader-password-123!",
            display_name="Matrix Reader",
            username="matrixreader",
            role=User.Role.READER,
        )
        cls.member = User.objects.create_user(
            email="matrix-member@example.test",
            password="Member-password-123!",
            display_name="Matrix Member",
            username="matrixmember",
            role=User.Role.READER,
        )
        plan = MembershipPlan.objects.create(
            name="Matrix pass",
            slug="matrix-pass",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        now = timezone.now()
        Membership.objects.create(
            reader=cls.member,
            plan=plan,
            plan_name=plan.name,
            price_paid=plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=20),
        )
        cls.staff = User.objects.create_user(
            email="matrix-staff@example.test",
            password="Staff-password-123!",
            display_name="Matrix Staff",
            username="matrixstaff",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=cls.staff, is_primary_owner=False, is_active=True
        )
        cls.owner = User.objects.create_superuser(
            email="matrix-owner@example.test",
            password="Owner-password-123!",
            display_name="Matrix Owner",
            username="matrixowner",
        )
        cls.banned = User.objects.create_user(
            email="matrix-banned@example.test",
            password="Banned-password-123!",
            display_name="Matrix Banned",
            username="matrixbanned",
            role=User.Role.READER,
            banned_at=timezone.now(),
            banned_reason="Matrix test",
        )

    def test_every_api_route_is_in_the_matrix(self):
        routes = api_paths()
        self.assertGreater(len(routes), 100)
        missing = [path for path in routes if path not in ROUTE_ROLES]
        self.assertEqual(
            missing,
            [],
            "API routes without a permission matrix entry:\n" + "\n".join(missing),
        )
        stale = [path for path in ROUTE_ROLES if path not in routes]
        self.assertEqual(
            stale,
            [],
            "Permission matrix entries without a route:\n" + "\n".join(stale),
        )

    def test_role_matrix(self):
        roles = {
            "anonymous": None,
            "reader": self.reader,
            "member": self.member,
            "staff": self.staff,
            "owner": self.owner,
            "banned": self.banned,
        }
        client = Client()
        failures = []
        for role_name, user in roles.items():
            if user is None:
                client.logout()
            else:
                client.force_login(user)
            for path in api_paths():
                if role_name == "banned":
                    # The middleware flushes a banned session on the first
                    # request, so sign in again for each call.
                    client.force_login(user)
                matrix_role = ROUTE_ROLES[path]
                allowed = role_name in ALLOWED_ROLES[matrix_role]
                try:
                    response = client.get(path)
                    status = response.status_code
                except Exception as exc:  # pragma: no cover - reported below
                    failures.append(f"{role_name} GET {path} -> raised {exc!r}")
                    continue
                if status >= 500 and not (
                    allowed and path in OPTIONAL_INTEGRATIONS and status == 503
                ):
                    failures.append(
                        f"{role_name} GET {path} -> {status} (server error)"
                    )
                    continue
                if allowed:
                    if status in (401, 403):
                        failures.append(
                            f"{role_name} GET {path} -> {status} but role "
                            f"{matrix_role} should allow it"
                        )
                else:
                    if status not in (401, 403):
                        failures.append(
                            f"{role_name} GET {path} -> {status} but role "
                            f"{matrix_role} must deny it"
                        )
            client.logout()
        self.assertEqual(failures, [], "\n".join(failures))
