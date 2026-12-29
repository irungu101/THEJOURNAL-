from unittest.mock import patch

from django.core.cache import cache
from django.core import mail
from django.test import TestCase, override_settings

from apps.accounts.models import PublicationManager, User
from .models import ContactMessage, SiteSettings


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    TURNSTILE_ENABLED=False,
)
class ContactEndpointTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="contact-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="contact-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader",
        )
        self.staff = User.objects.create_user(
            email="contact-staff@example.com",
            password="Staff-pass-123!",
            display_name="Staff",
            role=User.Role.ADMIN,
        )
        settings_row = SiteSettings.load()
        settings_row.owner_notification_email = "owner-inbox@example.com"
        settings_row.save()

    def send(self, **overrides):
        payload = {
            "name": "Amina",
            "email": "amina@example.com",
            "subject": "Hello",
            "message": "A short note about the story.",
        }
        payload.update(overrides)
        return self.client.post(
            "/api/v1/contact/", payload, content_type="application/json"
        )

    def test_valid_message_is_saved_and_notifies_owner_once(self):
        with patch("apps.core.contact_views._send_owner_notice", return_value=True) as notice:
            response = self.send()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(ContactMessage.objects.count(), 1)
        message = ContactMessage.objects.get()
        self.assertEqual(message.status, "PENDING")
        self.assertEqual(message.email, "amina@example.com")
        notice.assert_called_once()

    def test_invalid_email_and_empty_message_are_rejected(self):
        response = self.send(email="not-an-email")
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())
        response = self.send(message="   ")
        self.assertEqual(response.status_code, 400)
        self.assertIn("message", response.json())
        self.assertEqual(ContactMessage.objects.count(), 0)

    def test_honeypot_returns_success_and_saves_nothing(self):
        response = self.send(website="http://spam.example")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(ContactMessage.objects.count(), 0)

    def test_rate_limit_returns_429(self):
        for _ in range(5):
            self.assertEqual(self.send().status_code, 201)
        response = self.send()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(ContactMessage.objects.count(), 5)

    def test_owner_notice_is_plain_text_and_only_to_owner(self):
        from .contact_views import _send_owner_notice

        contact = ContactMessage.objects.create(
            name="<b>Amina</b>",
            email="amina@example.com",
            subject="<script>alert(1)</script>",
            message="<img src=x onerror=alert(1)>",
        )
        outbox_len = len(mail.outbox)
        self.assertTrue(_send_owner_notice(contact))
        self.assertEqual(len(mail.outbox), outbox_len + 1)
        sent = mail.outbox[-1]
        self.assertEqual(sent.to, ["owner-inbox@example.com"])
        self.assertNotIn("<html", sent.body.lower())
        self.assertIn("<b>Amina</b>", sent.body)


class ContactInboxTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="inbox-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="inbox-staff@example.com",
            password="Staff-pass-123!",
            display_name="Staff",
            role=User.Role.ADMIN,
        )
        self.reader = User.objects.create_user(
            email="inbox-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader",
        )
        self.first = ContactMessage.objects.create(
            name="Amina", email="amina@example.com", subject="One", message="First note"
        )
        self.second = ContactMessage.objects.create(
            name="Baraka",
            email="baraka@example.com",
            subject="Two",
            message="Second note",
            status="READ",
        )

    def test_inbox_is_owner_only(self):
        self.assertIn(
            self.client.get("/api/v1/studio/messages/").status_code, (401, 403)
        )
        for user in (self.reader, self.staff):
            self.client.force_login(user)
            self.assertIn(
                self.client.get("/api/v1/studio/messages/").status_code, (401, 403)
            )
            self.assertEqual(
                self.client.get("/api/v1/studio/messages/count/").status_code, 403
            )
            self.assertEqual(
                self.client.patch(
                    f"/api/v1/studio/messages/{self.first.pk}/",
                    {"status": "READ"},
                    content_type="application/json",
                ).status_code,
                403,
            )
            self.assertEqual(
                self.client.delete(f"/api/v1/studio/messages/{self.first.pk}/").status_code,
                403,
            )

    def test_list_search_unread_and_note(self):
        self.client.force_login(self.owner)
        listing = self.client.get("/api/v1/studio/messages/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.json()["unread_count"], 1)
        self.assertEqual(len(listing.json()["results"]), 2)

        searched = self.client.get("/api/v1/studio/messages/?search=baraka").json()
        self.assertEqual(len(searched["results"]), 1)

        count = self.client.get("/api/v1/studio/messages/count/").json()
        self.assertEqual(count["unread_count"], 1)

        patched = self.client.patch(
            f"/api/v1/studio/messages/{self.first.pk}/",
            {"status": "READ", "owner_note": "Reply sent by email."},
            content_type="application/json",
        )
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.json()["owner_note"], "Reply sent by email.")
        self.assertEqual(patched.json()["status"], "READ")
        self.assertEqual(
            self.client.get("/api/v1/studio/messages/count/").json()["unread_count"], 0
        )

        bad = self.client.patch(
            f"/api/v1/studio/messages/{self.first.pk}/",
            {"status": "NOPE"},
            content_type="application/json",
        )
        self.assertEqual(bad.status_code, 400)

        archived = self.client.patch(
            f"/api/v1/studio/messages/{self.second.pk}/",
            {"status": "ARCHIVED"},
            content_type="application/json",
        )
        self.assertEqual(archived.status_code, 200)
        listing = self.client.get("/api/v1/studio/messages/").json()
        self.assertEqual(len(listing["results"]), 1)

        deleted = self.client.delete(f"/api/v1/studio/messages/{self.first.pk}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(ContactMessage.objects.filter(pk=self.first.pk).exists())
