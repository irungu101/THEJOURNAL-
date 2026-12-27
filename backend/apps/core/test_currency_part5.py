from django.test import Client, TestCase
from django.urls import reverse

from apps.accounts.models import PublicationManager, User
from apps.core.models import SiteSettings


class CurrencySettingsTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.owner = User.objects.create_user(
            email="currency-owner@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )

    def test_public_settings_include_default_usd_fields(self):
        response = self.client.get(reverse("site-settings"))
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["usdRateKes"], 129.0)
        self.assertEqual(payload["usdMarkupPercent"], 20.0)
        self.assertTrue(payload["usdDisplayEnabled"])

    def test_owner_changes_flow_to_public_payload(self):
        self.client.force_login(self.owner)
        studio_url = reverse("studio:settings")
        current = self.client.get(studio_url).json()
        self.assertEqual(float(current["usd_rate_kes"]), 129.0)
        self.assertEqual(float(current["usd_markup_percent"]), 20.0)
        self.assertTrue(current["usd_display_enabled"])

        response = self.client.patch(
            studio_url,
            {
                "usd_rate_kes": "140.50",
                "usd_markup_percent": "15.00",
                "usd_display_enabled": False,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(float(response.json()["usd_rate_kes"]), 140.5)
        self.assertFalse(response.json()["usd_display_enabled"])

        public = self.client.get(reverse("site-settings")).json()
        self.assertEqual(public["usdRateKes"], 140.5)
        self.assertEqual(public["usdMarkupPercent"], 15.0)
        self.assertFalse(public["usdDisplayEnabled"])

    def test_invalid_rate_and_markup_are_rejected(self):
        self.client.force_login(self.owner)
        studio_url = reverse("studio:settings")
        for payload in (
            {"usd_rate_kes": "0"},
            {"usd_rate_kes": "-5"},
            {"usd_markup_percent": "-1"},
        ):
            response = self.client.patch(
                studio_url, payload, content_type="application/json"
            )
            self.assertEqual(response.status_code, 400, payload)
        settings_obj = SiteSettings.load()
        self.assertEqual(float(settings_obj.usd_rate_kes), 129.0)
        self.assertEqual(float(settings_obj.usd_markup_percent), 20.0)

    def test_non_owner_cannot_change_currency_settings(self):
        reader = User.objects.create_user(
            email="currency-reader@example.test",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.client.force_login(reader)
        response = self.client.patch(
            reverse("studio:settings"),
            {"usd_display_enabled": False},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
