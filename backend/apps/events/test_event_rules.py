from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from .models import Event


class EventRuleTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="rules-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.client.force_login(self.owner)
        self.start = timezone.now() + timedelta(days=1)

    def post_event(self, **overrides):
        payload = {
            "title": "Rule event",
            "venue": "The Hall",
            "delivery_mode": "IN_PERSON",
            "start_at": self.start.isoformat(),
            "end_at": (self.start + timedelta(hours=2)).isoformat(),
            "timezone": "Africa/Nairobi",
            "status": "DRAFT",
        }
        payload.update(overrides)
        return self.client.post(
            "/api/v1/studio/events/", payload, content_type="application/json"
        )

    def test_accepts_tomorrow_and_stores_explicit_end(self):
        response = self.post_event()
        self.assertEqual(response.status_code, 201, response.content)
        event = Event.objects.get(pk=response.json()["id"])
        self.assertEqual(event.end_at, event.start_at + timedelta(hours=2))

    def test_defaults_to_two_hours_when_end_is_missing(self):
        response = self.post_event(end_at=None)
        self.assertEqual(response.status_code, 201, response.content)
        event = Event.objects.get(pk=response.json()["id"])
        self.assertEqual(event.end_at, event.start_at + timedelta(hours=2))

    def test_rejects_past_start(self):
        past = timezone.now() - timedelta(hours=1)
        response = self.post_event(start_at=past.isoformat(), end_at=None)
        self.assertEqual(response.status_code, 400)
        self.assertIn("start_at", response.json())

    def test_rejects_end_before_start_and_short_duration(self):
        response = self.post_event(
            end_at=(self.start - timedelta(hours=1)).isoformat()
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_at", response.json())

        response = self.post_event(
            end_at=(self.start + timedelta(minutes=10)).isoformat()
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_at", response.json())

    def test_24_hour_limit_and_multi_day_flag(self):
        over_24 = (self.start + timedelta(hours=25)).isoformat()
        response = self.post_event(end_at=over_24)
        self.assertEqual(response.status_code, 400)
        self.assertIn("Multi-day", response.json()["end_at"][0])

        response = self.post_event(end_at=over_24, multi_day=True)
        self.assertEqual(response.status_code, 201, response.content)
        event = Event.objects.get(pk=response.json()["id"])
        self.assertTrue(event.multi_day)

        response = self.post_event(
            end_at=(self.start + timedelta(days=15)).isoformat(), multi_day=True
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("14 days", response.json()["end_at"][0])

    def test_rejects_invalid_sale_windows(self):
        response = self.post_event(
            sales_start_at=(timezone.now() - timedelta(minutes=5)).isoformat()
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("sales_start_at", response.json())

        response = self.post_event(
            sales_start_at=(self.start + timedelta(minutes=30)).isoformat(),
            sales_end_at=(self.start + timedelta(minutes=10)).isoformat(),
        )
        self.assertEqual(response.status_code, 400)

        response = self.post_event(
            sales_end_at=(self.start + timedelta(hours=3)).isoformat()
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("sales_end_at", response.json())

        response = self.post_event(
            sales_start_at=(self.start - timedelta(hours=1)).isoformat(),
            sales_end_at=(self.start - timedelta(minutes=30)).isoformat(),
        )
        self.assertEqual(response.status_code, 201, response.content)
