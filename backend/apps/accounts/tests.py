from urllib.parse import urlsplit
from urllib.parse import parse_qs

from django.core import mail
from django.core.cache import cache
from django.conf import settings
from django.core.exceptions import ValidationError
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone
from datetime import timedelta

from .models import (
    AccountActionToken,
    CreatorProfile,
    PublicationManager,
    PublicationManagerAuditLog,
    User,
)


class ReaderAuthenticationTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.csrf_url = reverse("accounts:csrf")
        self.register_url = reverse("accounts:register")
        self.login_url = reverse("accounts:login")
        self.logout_url = reverse("accounts:logout")
        self.me_url = reverse("accounts:me")

    def csrf_token(self):
        response = self.client.get(self.csrf_url)
        self.assertEqual(response.status_code, 200)
        return response.json()["csrf_token"]

    def post_with_csrf(self, url, data, origin=None):
        token = self.csrf_token()
        return self.client.post(
            url,
            data,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
            HTTP_ORIGIN=origin or settings.FRONTEND_URL,
        )

    def registration_data(self, **overrides):
        data = {
            "display_name": "A Reader",
            "username": "a_reader",
            "email": "reader@example.com",
            "password": "A-secure-reader-password-482!",
            "password_confirmation": "A-secure-reader-password-482!",
            "terms_accepted": True,
        }
        data.update(overrides)
        return data

    def create_reader(self, **overrides):
        values = {
            "email": "reader@example.com",
            "password": "A-secure-reader-password-482!",
            "display_name": "A Reader",
        }
        values.update(overrides)
        return User.objects.create_user(**values)

    def test_registration_creates_and_authenticates_reader(self):
        response = self.post_with_csrf(
            self.register_url,
            self.registration_data(role="ADMIN", is_staff=True),
        )

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="reader@example.com")
        self.assertEqual(user.role, User.Role.READER)
        self.assertFalse(user.is_staff)
        self.assertTrue(user.check_password("A-secure-reader-password-482!"))
        self.assertNotIn("password", response.json()["user"])
        self.assertEqual(self.client.get(self.me_url).status_code, 200)

    def test_registration_rejects_duplicate_email_case_insensitively(self):
        self.create_reader(email="Reader@Example.com")

        response = self.post_with_csrf(
            self.register_url,
            self.registration_data(email="reader@example.com"),
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_registration_rejects_invalid_email(self):
        response = self.post_with_csrf(
            self.register_url,
            self.registration_data(email="not-an-email"),
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_registration_rejects_password_mismatch(self):
        response = self.post_with_csrf(
            self.register_url,
            self.registration_data(password_confirmation="Different-password-829!"),
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("password_confirmation", response.json())

    def test_registration_rejects_weak_password(self):
        response = self.post_with_csrf(
            self.register_url,
            self.registration_data(
                password="password",
                password_confirmation="password",
            ),
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json())

    def test_registration_requires_csrf_token(self):
        response = self.client.post(
            self.register_url,
            self.registration_data(),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.exists())

    def test_csrf_endpoint_sets_a_javascript_readable_cookie(self):
        response = self.client.get(self.csrf_url)

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["csrf_token"])
        self.assertIn("csrftoken", response.cookies)
        self.assertFalse(response.cookies["csrftoken"]["httponly"])

    def test_login_authenticates_reader_and_returns_basic_profile(self):
        self.create_reader()

        response = self.post_with_csrf(
            self.login_url,
            {
                "email": "reader@example.com",
                "password": "A-secure-reader-password-482!",
                "remember_me": True,
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json()["user"]),
            {
                "id",
                "email",
                "display_name",
                "username",
                "needs_username_confirmation",
                "username_changed_at",
                "role",
                "created_at",
                "is_platform_owner",
                "is_publication_manager",
                "is_primary_owner",
            },
        )
        self.assertFalse(response.json()["user"]["is_platform_owner"])
        self.assertFalse(response.json()["user"]["is_publication_manager"])
        self.assertFalse(response.json()["user"]["is_primary_owner"])
        self.assertTrue(response.cookies["sessionid"]["httponly"])
        self.assertEqual(self.client.get(self.me_url).status_code, 200)

    def test_login_accepts_the_development_loopback_alias(self):
        frontend = urlsplit(settings.FRONTEND_URL)
        if (
            not settings.DEBUG
            or frontend.hostname not in {"localhost", "127.0.0.1"}
        ):
            self.skipTest("The frontend origin is not a development loopback.")

        alias = "127.0.0.1" if frontend.hostname == "localhost" else "localhost"
        port_suffix = f":{frontend.port}" if frontend.port else ""
        origin = f"{frontend.scheme}://{alias}{port_suffix}"
        self.assertIn(origin, settings.CSRF_TRUSTED_ORIGINS)

        self.create_reader()
        response = self.post_with_csrf(
            self.login_url,
            {
                "email": "reader@example.com",
                "password": "A-secure-reader-password-482!",
                "remember_me": True,
            },
            origin=origin,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(self.me_url).status_code, 200)

    def test_login_rejects_an_untrusted_origin_even_with_a_csrf_token(self):
        response = self.client.post(
            self.login_url,
            {},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
            HTTP_ORIGIN="https://untrusted.example",
        )

        self.assertEqual(response.status_code, 403)

    def test_login_rejects_invalid_credentials_generically(self):
        self.create_reader()

        response = self.post_with_csrf(
            self.login_url,
            {"email": "reader@example.com", "password": "wrong-password"},
        )
        nonexistent_response = self.post_with_csrf(
            self.login_url,
            {"email": "missing@example.com", "password": "wrong-password"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), nonexistent_response.json())

    def test_login_accepts_email_with_different_letter_case(self):
        self.create_reader(email="Reader@Example.com")

        response = self.post_with_csrf(
            self.login_url,
            {
                "email": "READER@EXAMPLE.COM",
                "password": "A-secure-reader-password-482!",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["email"], "reader@example.com")

    def test_login_rejects_inactive_account(self):
        self.create_reader(is_active=False)

        response = self.post_with_csrf(
            self.login_url,
            {
                "email": "reader@example.com",
                "password": "A-secure-reader-password-482!",
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"detail": "The email or password is incorrect."})

    def test_logout_requires_csrf_and_invalidates_session(self):
        browser_origin = next(
            (
                origin
                for origin in settings.CSRF_TRUSTED_ORIGINS
                if urlsplit(origin).hostname == "127.0.0.1"
            ),
            settings.FRONTEND_URL,
        )
        self.create_reader()
        self.post_with_csrf(
            self.login_url,
            {
                "email": "reader@example.com",
                "password": "A-secure-reader-password-482!",
            },
            origin=browser_origin,
        )

        missing_token_response = self.client.post(
            self.logout_url,
            content_type="application/json",
        )
        response = self.post_with_csrf(self.logout_url, {}, origin=browser_origin)

        self.assertEqual(missing_token_response.status_code, 403)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(self.me_url).status_code, 401)

        # Repeated logout is idempotent and never leaves the client guessing.
        repeated_response = self.post_with_csrf(
            self.logout_url, {}, origin=browser_origin
        )
        self.assertEqual(repeated_response.status_code, 200)
        self.assertEqual(self.client.get(self.me_url).status_code, 401)

    def test_me_requires_authentication_and_exposes_only_profile_fields(self):
        self.create_reader()

        anonymous_response = self.client.get(self.me_url)
        self.assertEqual(anonymous_response.status_code, 401)

        self.post_with_csrf(
            self.login_url,
            {
                "email": "reader@example.com",
                "password": "A-secure-reader-password-482!",
            },
        )
        response = self.client.get(self.me_url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json()["user"]),
            {
                "id",
                "email",
                "display_name",
                "username",
                "needs_username_confirmation",
                "username_changed_at",
                "role",
                "created_at",
                "is_platform_owner",
                "is_publication_manager",
                "is_primary_owner",
            },
        )


class PublicationManagerAuthorizationTests(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(
            email="admin@example.com",
            password="Admin-password-123!",
            display_name="Admin",
        )
        self.owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        self.developer = User.objects.create_user(
            email="developer@example.com",
            password="Developer-password-123!",
            display_name="Developer",
            role=User.Role.CREATOR,
        )
        self.other_creator = User.objects.create_user(
            email="other@example.com",
            password="Other-password-123!",
            display_name="Other Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
            role=User.Role.READER,
        )

    def test_superuser_can_bootstrap_first_managers(self):
        from .services import set_publication_manager

        owner, created = set_publication_manager(
            self.owner,
            self.superuser,
            is_primary_owner=True,
            is_active=True,
        )
        developer, developer_created = set_publication_manager(
            self.developer,
            self.superuser,
            is_primary_owner=False,
            is_active=True,
        )

        self.assertTrue(created)
        self.assertTrue(developer_created)
        self.assertTrue(owner.is_primary_owner)
        self.assertTrue(owner.is_active)
        self.assertTrue(developer.is_active)
        self.assertFalse(developer.is_primary_owner)
        self.assertEqual(
            PublicationManager.objects.filter(
                is_primary_owner=True,
                is_active=True,
            ).count(),
            1,
        )

    def test_reader_cannot_be_active_publication_manager(self):
        manager = PublicationManager(
            user=self.reader,
            is_primary_owner=False,
            is_active=True,
        )
        with self.assertRaises(ValidationError):
            manager.full_clean()
        self.assertFalse(
            PublicationManager.objects.filter(user=self.reader).exists()
        )

    def test_primary_owner_assignment_synchronizes_creator_profile(self):
        manager = PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=True,
            is_active=True,
        )
        profile = CreatorProfile.objects.get(user=self.owner)
        self.assertTrue(profile.is_publication_owner)
        self.assertTrue(manager.is_primary_owner)

        with self.assertRaises(ValidationError):
            PublicationManager.objects.create(
                user=self.developer,
                is_primary_owner=True,
                is_active=True,
            )

        manager_developer = PublicationManager.objects.create(
            user=self.developer,
            is_primary_owner=False,
            is_active=True,
        )
        from .services import transfer_primary_ownership
        manager_developer = transfer_primary_ownership(manager_developer, self.owner)
        profile_owner = CreatorProfile.objects.get(user=self.owner)
        profile_developer = CreatorProfile.objects.get(user=self.developer)
        self.assertFalse(profile_owner.is_publication_owner)
        self.assertTrue(profile_developer.is_publication_owner)
        self.assertEqual(
            PublicationManager.objects.filter(
                is_primary_owner=True,
                is_active=True,
            ).count(),
            1,
        )
        self.assertTrue(manager_developer.is_primary_owner)

    def test_failed_primary_transfer_rolls_back(self):
        from .services import set_publication_manager

        owner, _ = set_publication_manager(
            self.owner,
            self.superuser,
            is_primary_owner=True,
            is_active=True,
        )
        try:
            set_publication_manager(
                self.reader,
                self.superuser,
                is_primary_owner=True,
                is_active=True,
            )
        except ValueError:
            pass

        owner.refresh_from_db()
        profile = CreatorProfile.objects.get(user=self.owner)
        self.assertTrue(owner.is_primary_owner)
        self.assertTrue(profile.is_publication_owner)
        self.assertFalse(
            PublicationManager.objects.filter(
                user=self.reader,
                is_active=True,
            ).exists()
        )

    def test_ordinary_creator_cannot_grant_manager_access(self):
        PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=False,
            is_active=False,
        )
        from .services import set_publication_manager

        with self.assertRaises(ValueError):
            set_publication_manager(
                self.developer,
                self.other_creator,
                is_primary_owner=False,
                is_active=True,
            )


class CurrentUserManagerMetadataTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.superuser = User.objects.create_superuser(
            email="admin@example.com",
            password="Admin-password-123!",
            display_name="Admin",
        )
        self.administrator = User.objects.create_user(
            email="administrator@example.com",
            password="Administrator-password-123!",
            display_name="Administrator",
            role=User.Role.ADMIN,
        )
        self.owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        self.manager = User.objects.create_user(
            email="manager@example.com",
            password="Manager-password-123!",
            display_name="Manager",
            role=User.Role.CREATOR,
        )
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
            role=User.Role.READER,
        )
        self.me_url = reverse("accounts:me")

    def manager_metadata_for(self, user):
        self.client.force_login(user)
        response = self.client.get(self.me_url)
        self.client.logout()

        self.assertEqual(response.status_code, 200)
        profile = response.json()["user"]
        return profile["is_publication_manager"], profile["is_primary_owner"]

    def test_active_primary_owner_metadata(self):
        PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=True,
            is_active=True,
        )

        self.assertEqual(self.manager_metadata_for(self.owner), (True, True))

    def test_active_second_manager_metadata(self):
        PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=True,
            is_active=True,
        )
        PublicationManager.objects.create(
            user=self.manager,
            is_primary_owner=False,
            is_active=True,
        )

        self.assertEqual(self.manager_metadata_for(self.manager), (True, False))

    def test_creator_without_manager_access_metadata(self):
        self.assertEqual(self.manager_metadata_for(self.creator), (False, False))

    def test_ordinary_reader_metadata(self):
        self.assertEqual(self.manager_metadata_for(self.reader), (False, False))

    def test_superuser_is_manager_but_not_automatically_primary_owner(self):
        self.assertEqual(self.manager_metadata_for(self.superuser), (True, False))

    def test_admin_role_without_explicit_manager_record_has_no_studio_access(self):
        self.assertEqual(
            self.manager_metadata_for(self.administrator),
            (False, False),
        )

    def test_platform_owner_flag_is_only_true_for_active_superuser(self):
        for account, expected in (
            (self.superuser, True),
            (self.owner, False),
            (self.manager, False),
            (self.creator, False),
            (self.reader, False),
            (self.administrator, False),
        ):
            self.client.force_login(account)
            response = self.client.get(self.me_url)
            self.client.logout()
            self.assertEqual(response.status_code, 200)
            self.assertIs(
                response.json()["user"]["is_platform_owner"],
                expected,
            )

    def test_superuser_may_explicitly_hold_primary_publication_ownership(self):
        from apps.accounts.services import set_publication_manager

        manager, created = set_publication_manager(
            self.superuser,
            self.superuser,
            is_primary_owner=True,
            is_active=True,
        )

        self.assertTrue(created)
        self.assertTrue(manager.is_primary_owner)
        self.assertTrue(manager.is_active)
        self.client.force_login(self.superuser)
        profile = self.client.get(self.me_url).json()["user"]
        self.assertTrue(profile["is_platform_owner"])
        self.assertTrue(profile["is_primary_owner"])
        self.assertTrue(profile["is_publication_manager"])

    def test_inactive_revoked_manager_has_no_studio_access(self):
        manager = PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=False,
            is_active=True,
        )
        manager.revoke(self.superuser)

        self.assertEqual(self.manager_metadata_for(self.owner), (False, False))


class OwnershipAndAccountActionApiTests(TestCase):
    def setUp(self):
        mail.outbox = []
        self.client = Client()
        self.me_url = reverse("accounts:me")
        self.superuser = User.objects.create_superuser(
            email="bootstrap@example.com",
            password="Bootstrap-password-123!",
            display_name="Bootstrap",
        )
        self.owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        self.developer = User.objects.create_user(
            email="developer@example.com",
            password="Developer-password-123!",
            display_name="Developer",
            role=User.Role.CREATOR,
        )
        self.ordinary_creator = User.objects.create_user(
            email="ordinary@example.com",
            password="Ordinary-password-123!",
            display_name="Ordinary creator",
            role=User.Role.CREATOR,
        )
        from .services import set_publication_manager
        self.owner_manager, _ = set_publication_manager(
            self.owner,
            self.superuser,
            is_primary_owner=True,
        )
        self.developer_manager, _ = set_publication_manager(
            self.developer,
            self.superuser,
        )
        self.other_manager_user = User.objects.create_user(
            email="another-manager@example.com",
            password="Another-manager-password-123!",
            display_name="Another manager",
            role=User.Role.CREATOR,
        )
        self.other_manager, _ = set_publication_manager(
            self.other_manager_user,
            self.superuser,
        )
        self.owner_client = Client()
        self.owner_client.force_login(self.owner)
        self.developer_client = Client()
        self.developer_client.force_login(self.developer)
        self.admin_client = Client()
        self.admin_client.force_login(self.superuser)

    @staticmethod
    def post_json(client, url, data):
        import json
        return client.post(url, json.dumps(data), content_type="application/json")

    @staticmethod
    def patch_json(client, url, data):
        import json
        return client.patch(url, json.dumps(data), content_type="application/json")

    def test_secondary_manager_cannot_change_or_revoke_primary_owner(self):
        owner_url = reverse(
            "accounts:publication-manager-detail",
            kwargs={"pk": self.owner_manager.pk},
        )

        demote = self.patch_json(
            self.developer_client,
            owner_url,
            {"is_primary_owner": False},
        )
        revoke = self.patch_json(
            self.developer_client,
            owner_url,
            {"is_active": False},
        )

        self.assertEqual(demote.status_code, 403)
        self.assertEqual(revoke.status_code, 403)
        self.owner_manager.refresh_from_db()
        self.assertTrue(self.owner_manager.is_primary_owner)
        self.assertTrue(self.owner_manager.is_active)

    def test_secondary_manager_cannot_promote_themselves(self):
        response = self.post_json(
            self.developer_client,
            reverse(
                "accounts:ownership-transfer",
                kwargs={"pk": self.developer_manager.pk},
            ),
            {},
        )

        self.assertEqual(response.status_code, 403)
        self.developer_manager.refresh_from_db()
        self.assertFalse(self.developer_manager.is_primary_owner)

    def test_secondary_manager_cannot_change_another_secondary_manager(self):
        response = self.patch_json(
            self.developer_client,
            reverse(
                "accounts:publication-manager-detail",
                kwargs={"pk": self.other_manager.pk},
            ),
            {"is_active": False},
        )

        self.assertEqual(response.status_code, 403)
        self.other_manager.refresh_from_db()
        self.assertTrue(self.other_manager.is_active)

    def test_manager_boolean_inputs_require_json_booleans(self):
        manager_url = reverse(
            "accounts:publication-manager-detail",
            kwargs={"pk": self.developer_manager.pk},
        )
        response = self.patch_json(
            self.owner_client,
            manager_url,
            {"is_active": "false"},
        )

        self.assertEqual(response.status_code, 400)
        self.developer_manager.refresh_from_db()
        self.assertTrue(self.developer_manager.is_active)

    def test_owner_can_transfer_only_through_explicit_transfer_endpoint(self):
        response = self.post_json(
            self.owner_client,
            reverse(
                "accounts:ownership-transfer",
                kwargs={"pk": self.developer_manager.pk},
            ),
            {},
        )

        self.assertEqual(response.status_code, 200)
        self.owner_manager.refresh_from_db()
        self.developer_manager.refresh_from_db()
        self.assertFalse(self.owner_manager.is_primary_owner)
        self.assertTrue(self.developer_manager.is_primary_owner)
        self.assertTrue(
            PublicationManagerAuditLog.objects.filter(
                action=PublicationManagerAuditLog.Action.OWNER_TRANSFERRED,
                previous_owner=self.owner,
                new_owner=self.developer,
            ).exists()
        )

    def test_superuser_recovery_path_is_explicit(self):
        response = self.post_json(
            self.admin_client,
            reverse(
                "accounts:ownership-recovery",
                kwargs={"pk": self.developer_manager.pk},
            ),
            {},
        )

        self.assertEqual(response.status_code, 200)
        self.developer_manager.refresh_from_db()
        self.assertTrue(self.developer_manager.is_primary_owner)
        self.assertTrue(
            PublicationManagerAuditLog.objects.filter(
                action=PublicationManagerAuditLog.Action.OWNER_RECOVERED,
            ).exists()
        )

    def test_ordinary_creator_and_admin_role_cannot_access_studio_api(self):
        creator_client = Client()
        creator_client.force_login(self.ordinary_creator)
        manager_url = reverse("studio:dashboard")
        self.assertEqual(creator_client.get(manager_url).status_code, 403)

        admin_role_user = User.objects.create_user(
            email="role-admin@example.com",
            password="Admin-role-password-123!",
            display_name="Role admin",
            role=User.Role.ADMIN,
        )
        admin_role_client = Client()
        admin_role_client.force_login(admin_role_user)
        self.assertEqual(admin_role_client.get(manager_url).status_code, 403)

        for manager in (self.owner, self.developer):
            manager_client = Client()
            manager_client.force_login(manager)
            self.assertEqual(manager_client.get(manager_url).status_code, 200)

    def test_owner_invitation_is_hashed_single_use_and_assigns_primary_owner(self):
        PublicationManager.objects.filter(pk=self.owner_manager.pk).update(
            is_primary_owner=False,
            is_active=False,
        )
        CreatorProfile.objects.filter(user=self.owner).update(
            is_publication_owner=False
        )
        self.owner_manager.refresh_from_db()
        response = self.post_json(
            self.admin_client,
            reverse("accounts:owner-invitation"),
            {"email": "new-owner@example.com", "display_name": "New Owner"},
        )

        self.assertEqual(response.status_code, 201)
        self.assertNotIn("setup_url", response.json())
        setup_fragment = urlsplit(mail.outbox[0].body.strip().splitlines()[-1]).fragment
        token = parse_qs(setup_fragment)["token"][0]
        action_token = AccountActionToken.objects.get(
            purpose=AccountActionToken.Purpose.OWNER_INVITATION,
            email="new-owner@example.com",
        )
        self.assertNotEqual(action_token.token_hash, token)
        self.assertEqual(len(mail.outbox), 1)

        redeem_url = reverse("accounts:owner-invitation-redeem")
        data = {
            "token": token,
            "password": "Quartz!velvet-7429-ORBIT",
            "password_confirmation": "Quartz!velvet-7429-ORBIT",
        }
        redeemed = self.post_json(Client(), redeem_url, data)
        repeated = self.post_json(Client(), redeem_url, data)

        self.assertEqual(redeemed.status_code, 200)
        self.assertEqual(repeated.status_code, 400)
        new_owner = User.objects.get(email="new-owner@example.com")
        manager = PublicationManager.objects.get(user=new_owner)
        self.assertEqual(new_owner.role, User.Role.CREATOR)
        self.assertTrue(new_owner.check_password(data["password"]))
        self.assertTrue(manager.is_primary_owner)
        self.assertTrue(manager.is_active)
        self.assertTrue(action_token.__class__.objects.get(pk=action_token.pk).consumed_at)

    def test_invitation_and_reset_requests_require_csrf(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.superuser)
        owner_invitation = client.post(
            reverse("accounts:owner-invitation"),
            data='{"email":"csrf-owner@example.com","display_name":"CSRF Owner"}',
            content_type="application/json",
        )
        client.logout()
        reset_request = client.post(
            reverse("accounts:password-reset-request"),
            data='{"email":"owner@example.com"}',
            content_type="application/json",
        )

        self.assertEqual(owner_invitation.status_code, 403)
        self.assertEqual(reset_request.status_code, 403)
        self.assertFalse(
            AccountActionToken.objects.filter(email="csrf-owner@example.com").exists()
        )

    def test_expired_owner_invitation_is_rejected(self):
        from .onboarding import create_action_token
        action_token, raw_token = create_action_token(
            purpose=AccountActionToken.Purpose.OWNER_INVITATION,
            email="expired-owner@example.com",
            display_name="Expired Owner",
            created_by=self.superuser,
            lifetime=timedelta(days=1),
        )
        action_token.expires_at = timezone.now() - timedelta(seconds=1)
        action_token.save(update_fields=("expires_at",))

        response = self.post_json(
            Client(),
            reverse("accounts:owner-invitation-redeem"),
            {
                "token": raw_token,
                "password": "Quartz!velvet-7429-ORBIT",
                "password_confirmation": "Quartz!velvet-7429-ORBIT",
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(User.objects.filter(email="expired-owner@example.com").exists())

    def test_manager_invitation_creates_secondary_access_without_changing_owner(self):
        from .onboarding import create_manager_invitation
        invitation, raw_token, created = create_manager_invitation(
            email="new-developer@example.com",
            display_name="New Developer",
            actor=self.superuser,
        )
        self.assertTrue(created)
        response = self.post_json(
            Client(),
            reverse("accounts:manager-invitation-redeem"),
            {
                "token": raw_token,
                "password": "Cedar!voyage-6138-MOON",
                "password_confirmation": "Cedar!voyage-6138-MOON",
            },
        )

        self.assertEqual(response.status_code, 200)
        new_developer = User.objects.get(email="new-developer@example.com")
        new_manager = PublicationManager.objects.get(user=new_developer)
        self.owner_manager.refresh_from_db()
        self.assertTrue(new_manager.is_active)
        self.assertFalse(new_manager.is_primary_owner)
        self.assertTrue(self.owner_manager.is_primary_owner)
        self.assertTrue(invitation.__class__.objects.get(pk=invitation.pk).consumed_at)

    def test_active_existing_developer_is_associated_without_password_change(self):
        from .onboarding import create_manager_invitation
        old_password_hash = self.developer.password
        manager, invitation, created = create_manager_invitation(
            email=self.developer.email,
            display_name="Developer",
            actor=self.superuser,
        )
        repeated_manager, repeated_invitation, repeated_created = create_manager_invitation(
            email=self.developer.email,
            display_name="Developer",
            actor=self.superuser,
        )

        self.assertFalse(created)
        self.assertIsNone(invitation)
        self.assertFalse(repeated_created)
        self.assertIsNone(repeated_invitation)
        self.assertEqual(manager.user_id, self.developer.pk)
        self.assertEqual(repeated_manager.pk, manager.pk)
        self.developer.refresh_from_db()
        self.assertEqual(self.developer.password, old_password_hash)
        self.assertFalse(manager.is_primary_owner)

    def test_manager_provisioning_never_replaces_primary_owner(self):
        from .onboarding import create_manager_invitation
        with self.assertRaises(ValueError):
            create_manager_invitation(
                email=self.owner.email,
                display_name="Owner",
                actor=self.superuser,
            )
        self.owner_manager.refresh_from_db()
        self.assertTrue(self.owner_manager.is_primary_owner)

    def test_primary_owner_cannot_be_deactivated_without_transfer(self):
        from .services import revoke_publication_manager
        with self.assertRaises(ValueError):
            revoke_publication_manager(self.owner_manager, self.superuser)

        self.owner.is_active = False
        with self.assertRaises(ValidationError):
            self.owner.save(update_fields=("is_active",))
        self.owner.role = User.Role.ADMIN
        with self.assertRaises(ValidationError):
            self.owner.save(update_fields=("role",))

        self.owner_manager.is_active = False
        with self.assertRaises(ValidationError):
            self.owner_manager.save()
        self.owner_manager.refresh_from_db()
        self.assertTrue(self.owner_manager.is_active)
        self.assertTrue(self.owner_manager.is_primary_owner)

    def test_owner_revocation_of_secondary_manager_is_audited(self):
        response = self.patch_json(
            self.owner_client,
            reverse(
                "accounts:publication-manager-detail",
                kwargs={"pk": self.other_manager.pk},
            ),
            {"is_active": False},
        )

        self.assertEqual(response.status_code, 200)
        self.other_manager.refresh_from_db()
        self.assertFalse(self.other_manager.is_active)
        self.assertTrue(
            PublicationManagerAuditLog.objects.filter(
                action=PublicationManagerAuditLog.Action.MANAGER_REVOKED,
                actor=self.owner,
                manager=self.other_manager,
            ).exists()
        )

    def test_password_reset_is_generic_single_use_and_invalidates_sessions(self):
        from django.test import override_settings

        active = User.objects.create_user(
            email="reset@example.com",
            password="Old-password-348!secure",
            display_name="Reset User",
        )
        unknown_response = self.post_json(
            Client(),
            reverse("accounts:password-reset-request"),
            {"email": "unknown@example.com"},
        )
        with override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"):
            reset_client = Client()
            response = self.post_json(
                reset_client,
                reverse("accounts:password-reset-request"),
                {"email": active.email},
            )

        self.assertEqual(unknown_response.status_code, 200)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(unknown_response.json(), response.json())
        self.assertEqual(len(mail.outbox), 1)

        raw_token = mail.outbox[0].body.rsplit("#token=", 1)[1].strip()
        action_token = AccountActionToken.objects.get(
            purpose=AccountActionToken.Purpose.PASSWORD_RESET,
            email=active.email,
        )
        session_client = Client()
        session_client.force_login(active)
        self.assertEqual(session_client.get(reverse("accounts:me")).status_code, 200)
        reset_data = {
            "token": raw_token,
            "password": "Quartz!velvet-7429-ORBIT",
            "password_confirmation": "Quartz!velvet-7429-ORBIT",
        }
        confirm_url = reverse("accounts:password-reset-confirm")
        completed = self.post_json(Client(), confirm_url, reset_data)
        reused = self.post_json(Client(), confirm_url, reset_data)

        self.assertEqual(completed.status_code, 200)
        self.assertEqual(reused.status_code, 400)
        active.refresh_from_db()
        self.assertTrue(active.check_password(reset_data["password"]))
        self.assertEqual(session_client.get(reverse("accounts:me")).status_code, 401)
        self.assertTrue(
            AccountActionToken.objects.get(pk=action_token.pk).consumed_at
        )

    def test_expired_password_reset_token_is_rejected(self):
        from .onboarding import create_action_token
        user = User.objects.create_user(
            email="expired-reset@example.com",
            password="Previous-password-247!safe",
            display_name="Expired reset",
        )
        action_token, raw_token = create_action_token(
            purpose=AccountActionToken.Purpose.PASSWORD_RESET,
            email=user.email,
            user=user,
            lifetime=timedelta(hours=1),
        )
        action_token.expires_at = timezone.now() - timedelta(seconds=1)
        action_token.save(update_fields=("expires_at",))

        response = self.post_json(
            Client(),
            reverse("accounts:password-reset-confirm"),
            {
                "token": raw_token,
                "password": "Quartz!velvet-7429-ORBIT",
                "password_confirmation": "Quartz!velvet-7429-ORBIT",
            },
        )

        self.assertEqual(response.status_code, 400)
        user.refresh_from_db()
        self.assertTrue(user.check_password("Previous-password-247!safe"))
        self.assertIsNone(action_token.consumed_at)

    def test_password_reset_requests_are_rate_limited(self):
        cache.clear()
        self.addCleanup(cache.clear)
        url = reverse("accounts:password-reset-request")
        responses = [
            self.post_json(
                Client(),
                url,
                {"email": "unknown@example.com"},
            )
            for _ in range(6)
        ]

        self.assertTrue(all(response.status_code == 200 for response in responses[:5]))
        self.assertEqual(responses[5].status_code, 429)

    def test_anonymous_current_user_response_remains_unauthorized(self):
        response = self.client.get(self.me_url)

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json(),
            {"detail": "Authentication credentials were not provided."},
        )
