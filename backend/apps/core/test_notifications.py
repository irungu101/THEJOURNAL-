from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.core.models import Notification
from apps.core.notifications import notify


class NotificationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="notify@example.com", password="Pass-word-123!")
        self.other = User.objects.create_user(email="other@example.com", password="Pass-word-123!")
        self.notification = notify(self.user, "MENTIONED", "You were mentioned in #general.", "/community?channel=general")

    def log_count_requests(self, count=0):
        return count

    def test_notification_created_and_count_endpoint(self):
        self.assertIsNotNone(self.notification)
        self.client.force_login(self.user)
        count = self.client.get("/api/v1/notifications/count/")
        self.assertEqual(count.status_code, 200)
        self.assertEqual(count.json()["unread_count"], 1)
        listing = self.client.get("/api/v1/notifications/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.json()["results"]), 1)
        self.assertEqual(listing.json()["results"][0]["kind"], "MENTIONED")

    def test_mark_read_and_mark_all_read(self):
        self.client.force_login(self.user)
        notify(self.user, "ORDER_READY", "Order ready", "/account?tab=orders")
        posted = self.client.post(f"/api/v1/notifications/{self.notification.id}/read/")
        self.assertEqual(posted.status_code, 200)
        self.notification.refresh_from_db()
        self.assertTrue(self.notification.read)
        all_read = self.client.post("/api/v1/notifications/read-all/")
        self.assertEqual(all_read.status_code, 200)
        self.assertEqual(Notification.objects.filter(user=self.user, read=False).count(), 0)

    def test_ownership_prevents_reading_other_users_notification(self):
        self.client.force_login(self.other)
        response = self.client.post(f"/api/v1/notifications/{self.notification.id}/read/")
        self.assertEqual(response.status_code, 404)
        self.notification.refresh_from_db()
        self.assertFalse(self.notification.read)
        listing = self.client.get("/api/v1/notifications/")
        self.assertEqual(listing.json()["results"], [])
        self.assertEqual(listing.json()["unread_count"], 0)

    def test_logged_out_cannot_access_notifications(self):
        self.assertEqual(self.client.get("/api/v1/notifications/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/notifications/count/").status_code, 403)

    def test_read_notification_is_not_returned_as_unread(self):
        self.client.force_login(self.user)
        notify(self.user, "REWARD_RECEIVED", "A reward arrived", "")
        Notification.objects.filter(user=self.user).update(read=True)
        count = self.client.get("/api/v1/notifications/count/")
        self.assertEqual(count.json()["unread_count"], 0)
