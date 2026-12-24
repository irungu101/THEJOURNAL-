from django.contrib.auth import get_user_model
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from rest_framework.test import APITestCase

from apps.accounts.models import PublicationManager
from apps.community.models import CommunitySettings

User = get_user_model()


class ChatAppearanceApiTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="owner@example.test",
            password="StrongPass123!",
            display_name="Owner",
            username="owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="StrongPass123!",
            display_name="Reader",
            username="reader",
        )
        self.url = "/api/v1/community/settings/"

    def test_owner_saves_and_reads_chat_appearance(self):
        self.client.force_authenticate(self.owner)
        response = self.client.patch(
            self.url,
            {
                "theme_preset": "OCEAN",
                "appearance": {
                    "background_color": "#102030",
                    "background_image_url": "https://cdn.example.test/room.jpg",
                    "overlay_opacity": 70,
                    "background_position": "top",
                    "message_style": "minimal",
                },
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        appearance = response.data["appearance"]
        self.assertEqual(appearance["background_color"], "#102030")
        self.assertEqual(
            appearance["background_image_url"], "https://cdn.example.test/room.jpg"
        )
        self.assertEqual(appearance["overlay_opacity"], 70)
        self.assertEqual(appearance["background_position"], "TOP")
        self.assertEqual(appearance["message_style"], "MINIMAL")

        public = self.client.get(self.url).data
        self.assertEqual(public["theme_preset"], "OCEAN")
        self.assertEqual(public["appearance"]["message_style"], "MINIMAL")

    def test_only_owner_can_change_shared_appearance(self):
        self.client.force_authenticate(self.reader)
        response = self.client.patch(
            self.url,
            {"appearance": {"background_color": "#102030"}},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(CommunitySettings.load().chat_background_color, "")

    def test_invalid_appearance_values_are_rejected(self):
        self.client.force_authenticate(self.owner)
        bad_payloads = [
            {"appearance": {"background_color": "purple"}},
            {"appearance": {"background_image_url": "javascript:alert(1)"}},
            {"appearance": {"background_image_url": "http://insecure.example.test/a.jpg"}},
            {"appearance": {"overlay_opacity": 120}},
            {"appearance": {"overlay_opacity": "dense"}},
            {"appearance": {"background_position": "left"}},
            {"appearance": {"message_style": "neon"}},
            {"appearance": "dark"},
        ]
        for payload in bad_payloads:
            response = self.client.patch(self.url, payload, format="json")
            self.assertEqual(response.status_code, 400, payload)
        settings = CommunitySettings.load()
        self.assertEqual(settings.chat_background_color, "")
        self.assertEqual(settings.chat_background_image_url, "")
        self.assertEqual(settings.chat_overlay_opacity, 55)
        self.assertEqual(settings.message_style, "BUBBLE")

    def test_reset_appearance_restores_defaults(self):
        self.client.force_authenticate(self.owner)
        self.client.patch(
            self.url,
            {
                "appearance": {
                    "background_color": "#102030",
                    "background_image_url": "https://cdn.example.test/room.jpg",
                    "overlay_opacity": 80,
                    "message_style": "MINIMAL",
                }
            },
            format="json",
        )
        response = self.client.patch(self.url, {"reset_appearance": True}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        appearance = response.data["appearance"]
        self.assertEqual(appearance["background_color"], "")
        self.assertEqual(appearance["background_image_url"], "")
        self.assertEqual(appearance["overlay_opacity"], 55)
        self.assertEqual(appearance["background_position"], "CENTER")
        self.assertEqual(appearance["message_style"], "BUBBLE")


class ChatAppearanceMigrationTests(TransactionTestCase):
    migrate_from = [("community", "0003_communitysettings_communitychannel_emoji_and_more")]
    migrate_to = [("community", "0004_communitysettings_chat_appearance")]

    def test_existing_settings_row_keeps_its_data_and_gets_defaults(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.migrate_from)
        old_apps = executor.loader.project_state(self.migrate_from).apps
        OldSettings = old_apps.get_model("community", "CommunitySettings")
        OldSettings.objects.create(
            pk=1,
            name="Old Room",
            tagline="Still here",
            theme_preset="FOREST",
            welcome_message="Keep this.",
        )

        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(self.migrate_to)
        new_apps = executor.loader.project_state(self.migrate_to).apps
        NewSettings = new_apps.get_model("community", "CommunitySettings")
        row = NewSettings.objects.get(pk=1)
        self.assertEqual(row.name, "Old Room")
        self.assertEqual(row.tagline, "Still here")
        self.assertEqual(row.theme_preset, "FOREST")
        self.assertEqual(row.welcome_message, "Keep this.")
        self.assertEqual(row.chat_background_color, "")
        self.assertEqual(row.chat_background_image_url, "")
        self.assertEqual(row.chat_overlay_opacity, 55)
        self.assertEqual(row.chat_background_position, "CENTER")
        self.assertEqual(row.message_style, "BUBBLE")

        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(executor.loader.graph.leaf_nodes())
