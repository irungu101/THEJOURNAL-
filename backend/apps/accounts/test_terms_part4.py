from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.terms import CURRENT_TERMS_VERSION


@override_settings(ALLOWED_HOSTS=["testserver"])
class RegistrationTermsTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.url = reverse("accounts:register")

    def payload(self, **overrides):
        data = {
            "display_name": "Terms Reader",
            "username": "terms_reader",
            "email": "terms@example.test",
            "password": "Reader-password-123!",
            "password_confirmation": "Reader-password-123!",
        }
        data.update(overrides)
        return data

    def test_registration_without_agreement_is_rejected(self):
        response = self.client.post(
            self.url, self.payload(), content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("terms_accepted", response.json())
        self.assertFalse(User.objects.filter(email="terms@example.test").exists())

    def test_registration_with_false_agreement_is_rejected(self):
        response = self.client.post(
            self.url,
            self.payload(terms_accepted=False),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("terms_accepted", response.json())
        self.assertFalse(User.objects.filter(email="terms@example.test").exists())

    def test_registration_with_agreement_stores_timestamp_and_version(self):
        before = timezone.now()
        response = self.client.post(
            self.url,
            self.payload(terms_accepted=True),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        user = User.objects.get(email="terms@example.test")
        self.assertIsNotNone(user.terms_accepted_at)
        self.assertGreaterEqual(user.terms_accepted_at, before)
        self.assertEqual(user.terms_version, CURRENT_TERMS_VERSION)

    def test_existing_users_keep_null_terms_and_are_not_blocked(self):
        existing = User.objects.create_user(
            email="existing@example.test",
            password="Reader-password-123!",
            display_name="Existing Reader",
            username="existing_terms",
        )
        self.assertIsNone(existing.terms_accepted_at)
        self.assertEqual(existing.terms_version, "")
        login = self.client.post(
            reverse("accounts:login"),
            {"email": "existing@example.test", "password": "Reader-password-123!"},
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 200)

    def test_username_step_for_new_google_user_requires_agreement(self):
        google_like = User.objects.create_user(
            email="google.terms@example.test",
            password=None,
            display_name="Google Reader",
            username="google_terms",
        )
        google_like.needs_username_confirmation = True
        google_like.set_unusable_password()
        google_like.save(
            update_fields=("needs_username_confirmation", "password")
        )
        self.client.force_login(google_like)
        missing = self.client.post(
            reverse("accounts:choose-username"),
            {"username": "google_terms_new"},
            content_type="application/json",
        )
        self.assertEqual(missing.status_code, 400)
        self.assertIn("terms_accepted", missing.json())
        accepted = self.client.post(
            reverse("accounts:choose-username"),
            {"username": "google_terms_new", "terms_accepted": True},
            content_type="application/json",
        )
        self.assertEqual(accepted.status_code, 200, accepted.content)
        google_like.refresh_from_db()
        self.assertFalse(google_like.needs_username_confirmation)
        self.assertIsNotNone(google_like.terms_accepted_at)
        self.assertEqual(google_like.terms_version, CURRENT_TERMS_VERSION)
