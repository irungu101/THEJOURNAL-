import json

from django.test import Client, TestCase

from apps.accounts.models import User


class ProfileViewsTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="profile-reader@example.test",
            password="Reader-password-123!",
            display_name="Old Name",
            username="profile_reader",
        )

    def csrf(self):
        return self.client.get("/api/v1/auth/csrf/").json()["csrf_token"]

    def test_patch_updates_display_name_only(self):
        self.client.force_login(self.reader)
        token = self.csrf()
        response = self.client.patch(
            "/api/v1/auth/me/",
            json.dumps({"display_name": "New Name"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["user"]["display_name"], "New Name")
        self.reader.refresh_from_db()
        self.assertEqual(self.reader.display_name, "New Name")

        rejected = self.client.patch(
            "/api/v1/auth/me/",
            json.dumps({"role": "CREATOR"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(rejected.status_code, 400)

    def test_password_change_requires_current_password_and_keeps_session(self):
        self.client.force_login(self.reader)
        token = self.csrf()
        wrong = self.client.post(
            "/api/v1/auth/password/change/",
            json.dumps(
                {
                    "current_password": "wrong",
                    "new_password": "Brand-new-pass-987!",
                    "new_password_confirmation": "Brand-new-pass-987!",
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(wrong.status_code, 400)
        ok = self.client.post(
            "/api/v1/auth/password/change/",
            json.dumps(
                {
                    "current_password": "Reader-password-123!",
                    "new_password": "Brand-new-pass-987!",
                    "new_password_confirmation": "Brand-new-pass-987!",
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(ok.status_code, 200, ok.content)
        self.reader.refresh_from_db()
        self.assertTrue(self.reader.check_password("Brand-new-pass-987!"))
        me = self.client.get("/api/v1/auth/me/")
        self.assertEqual(me.status_code, 200)
