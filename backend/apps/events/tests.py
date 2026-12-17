import json
from datetime import timedelta

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from .models import Event, TicketType


class EventApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.owner = User.objects.create_user(
            email="event-owner@example.com",
            password="Owner-password-123!",
            display_name="Publication Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=True,
            is_active=True,
        )
        self.manager = User.objects.create_user(
            email="event-manager@example.com",
            password="Manager-password-123!",
            display_name="Publication Manager",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.manager, is_active=True)
        self.creator = User.objects.create_user(
            email="event-creator@example.com",
            password="Creator-password-123!",
            display_name="Ordinary Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="event-reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.admin = User.objects.create_user(
            email="event-admin@example.com",
            password="Admin-password-123!",
            display_name="System Administrator",
            role=User.Role.ADMIN,
        )
        self.inactive_manager = User.objects.create_user(
            email="event-inactive-manager@example.com",
            password="Inactive-manager-password-123!",
            display_name="Inactive Manager",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.inactive_manager,
            is_active=False,
        )

    def csrf_token(self):
        response = self.client.get(reverse("accounts:csrf"))
        self.assertEqual(response.status_code, 200)
        return response.json()["csrf_token"]

    def post_with_csrf(self, url, data):
        return self.client.post(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )

    def patch_with_csrf(self, url, data):
        return self.client.patch(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )

    def event_payload(self, **overrides):
        now = timezone.now()
        values = {
            "title": "A publication evening",
            "description": "An evening of reading and conversation.",
            "venue": "The Hall",
            "location": "Lagos",
            "delivery_mode": Event.DeliveryMode.IN_PERSON,
            "start_at": (now + timedelta(days=5)).isoformat(),
            "end_at": (now + timedelta(days=5, hours=2)).isoformat(),
            "timezone": "Africa/Lagos",
            "status": Event.Status.DRAFT,
        }
        values.update(overrides)
        return values

    def ticket_payload(self, **overrides):
        now = timezone.now()
        values = {
            "name": "Standard admission",
            "description": "General seating.",
            "price": "15.00",
            "currency": "USD",
            "quantity_available": 50,
            "sales_start_at": (now + timedelta(days=1)).isoformat(),
            "sales_end_at": (now + timedelta(days=4)).isoformat(),
            "is_active": True,
        }
        values.update(overrides)
        return values

    def create_event(self, **overrides):
        now = timezone.now()
        values = {
            "title": "Stored event",
            "slug": "stored-event",
            "status": Event.Status.DRAFT,
            "venue": "The Hall",
            "delivery_mode": Event.DeliveryMode.IN_PERSON,
            "start_at": now + timedelta(days=3),
            "end_at": now + timedelta(days=3, hours=2),
            "timezone": "UTC",
        }
        values.update(overrides)
        return Event.objects.create(**values)

    def test_owner_can_create_edit_publish_unpublish_and_archive_event(self):
        self.client.force_login(self.owner)
        list_url = reverse("studio:event-list-create")

        create = self.post_with_csrf(list_url, self.event_payload())
        self.assertEqual(create.status_code, 201)
        body = create.json()
        event_id = body["id"]
        self.assertEqual(body["status"], "DRAFT")
        self.assertIsNone(body["published_at"])
        self.assertTrue(body["slug"])
        event = Event.objects.get(pk=event_id)
        self.assertEqual(event.delivery_mode, Event.DeliveryMode.IN_PERSON)

        detail_url = reverse("studio:event-detail", kwargs={"pk": event_id})
        edit = self.patch_with_csrf(
            detail_url,
            {
                "title": "Updated publication evening",
                "venue": "The New Hall",
                "description": "Updated details.",
                "cover_image_url": "/images/editorial/photos/hero-640.jpg",
            },
        )
        self.assertEqual(edit.status_code, 200)
        event.refresh_from_db()
        self.assertEqual(event.title, "Updated publication evening")
        self.assertEqual(event.venue, "The New Hall")
        self.assertEqual(event.cover_image_url, "/images/editorial/photos/hero-640.jpg")

        publish = self.patch_with_csrf(detail_url, {"status": "PUBLISHED"})
        self.assertEqual(publish.status_code, 200)
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.PUBLISHED)
        self.assertIsNotNone(event.published_at)

        unpublish = self.patch_with_csrf(detail_url, {"status": "DRAFT"})
        self.assertEqual(unpublish.status_code, 200)
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.DRAFT)
        self.assertIsNone(event.published_at)

        archive = self.patch_with_csrf(detail_url, {"status": "ARCHIVED"})
        self.assertEqual(archive.status_code, 200)
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.ARCHIVED)

    def test_active_secondary_manager_can_manage_events_and_filter_list(self):
        self.client.force_login(self.manager)
        list_url = reverse("studio:event-list-create")
        draft = self.post_with_csrf(
            list_url,
            self.event_payload(title="Draft evening"),
        )
        self.assertEqual(draft.status_code, 201)
        published = self.post_with_csrf(
            list_url,
            self.event_payload(title="Published evening", status="PUBLISHED"),
        )
        self.assertEqual(published.status_code, 201)

        all_response = self.client.get(list_url)
        self.assertEqual(all_response.status_code, 200)
        self.assertEqual(all_response.json()["count"], 2)

        draft_only = self.client.get(list_url, {"status": "DRAFT"})
        self.assertEqual(draft_only.status_code, 200)
        self.assertEqual(
            [item["title"] for item in draft_only.json()["results"]],
            ["Draft evening"],
        )

        search = self.client.get(list_url, {"search": "Published"})
        self.assertEqual(search.json()["count"], 1)
        self.assertEqual(search.json()["results"][0]["title"], "Published evening")

        invalid_filter = self.client.get(list_url, {"status": "CANCELLED"})
        self.assertEqual(invalid_filter.status_code, 400)

    def test_draft_and_archived_events_remain_private(self):
        draft = self.create_event(slug="private-draft", title="Private draft")
        archived = self.create_event(
            slug="private-archive",
            title="Private archive",
            status=Event.Status.ARCHIVED,
        )
        published = self.create_event(
            slug="public-event",
            title="Public event",
            status=Event.Status.PUBLISHED,
        )

        list_response = self.client.get(reverse("events:public-event-list"))
        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(
            [item["slug"] for item in list_response.json()["results"]],
            ["public-event"],
        )

        for event in (draft, archived):
            detail = self.client.get(
                reverse("events:public-event-detail", kwargs={"slug": event.slug})
            )
            self.assertEqual(detail.status_code, 404)

        public_detail = self.client.get(
            reverse(
                "events:public-event-detail",
                kwargs={"slug": published.slug},
            )
        )
        self.assertEqual(public_detail.status_code, 200)
        self.assertEqual(public_detail.json()["title"], "Public event")

    def test_reader_creator_admin_and_inactive_manager_cannot_manage_events(self):
        event = self.create_event()
        list_url = reverse("studio:event-list-create")
        detail_url = reverse("studio:event-detail", kwargs={"pk": event.pk})
        tickets_url = reverse(
            "studio:event-ticket-list-create",
            kwargs={"event_id": event.pk},
        )

        for user in (
            self.reader,
            self.creator,
            self.admin,
            self.inactive_manager,
        ):
            with self.subTest(user=user.email):
                self.client.force_login(user)
                self.assertEqual(self.client.get(list_url).status_code, 403)
                self.assertEqual(
                    self.post_with_csrf(list_url, self.event_payload()).status_code,
                    403,
                )
                self.assertEqual(
                    self.patch_with_csrf(detail_url, {"status": "PUBLISHED"}).status_code,
                    403,
                )
                self.assertEqual(
                    self.post_with_csrf(tickets_url, self.ticket_payload()).status_code,
                    403,
                )
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.DRAFT)

    def test_anonymous_user_cannot_use_studio_event_endpoints(self):
        event = self.create_event()
        list_url = reverse("studio:event-list-create")
        detail_url = reverse("studio:event-detail", kwargs={"pk": event.pk})
        self.assertIn(self.client.get(list_url).status_code, (401, 403))
        self.assertIn(self.client.get(detail_url).status_code, (401, 403))
        self.assertIn(
            self.post_with_csrf(list_url, self.event_payload()).status_code,
            (401, 403),
        )

    def test_event_validation_rejects_invalid_dates_location_and_images(self):
        self.client.force_login(self.owner)
        list_url = reverse("studio:event-list-create")
        now = timezone.now()

        invalid_dates = self.post_with_csrf(
            list_url,
            self.event_payload(
                start_at=(now + timedelta(days=2)).isoformat(),
                end_at=(now + timedelta(days=1)).isoformat(),
            ),
        )
        self.assertEqual(invalid_dates.status_code, 400)
        self.assertIn("end_at", invalid_dates.json())

        equal_dates = self.post_with_csrf(
            list_url,
            self.event_payload(
                start_at=(now + timedelta(days=2)).isoformat(),
                end_at=(now + timedelta(days=2)).isoformat(),
            ),
        )
        self.assertEqual(equal_dates.status_code, 400)
        self.assertIn("end_at", equal_dates.json())

        missing_venue = self.post_with_csrf(
            list_url,
            self.event_payload(venue=""),
        )
        self.assertEqual(missing_venue.status_code, 400)
        self.assertIn("venue", missing_venue.json())

        invalid_timezone = self.post_with_csrf(
            list_url,
            self.event_payload(timezone="Not/AZone"),
        )
        self.assertEqual(invalid_timezone.status_code, 400)
        self.assertIn("timezone", invalid_timezone.json())

        invalid_image = self.post_with_csrf(
            list_url,
            self.event_payload(cover_image_url="javascript:alert(1)"),
        )
        self.assertEqual(invalid_image.status_code, 400)
        self.assertIn("cover_image_url", invalid_image.json())

        online = self.post_with_csrf(
            list_url,
            self.event_payload(
                title="Online reading",
                venue="",
                location="",
                delivery_mode="ONLINE",
                cover_image_url="https://example.com/event-cover.jpg",
            ),
        )
        self.assertEqual(online.status_code, 201)

    def test_duplicate_slug_and_client_published_timestamp_are_handled(self):
        self.client.force_login(self.owner)
        list_url = reverse("studio:event-list-create")
        first = self.post_with_csrf(
            list_url,
            self.event_payload(slug="shared-slug"),
        )
        self.assertEqual(first.status_code, 201)
        second = self.post_with_csrf(
            list_url,
            self.event_payload(slug="shared-slug"),
        )
        self.assertEqual(second.status_code, 400)
        self.assertIn("slug", second.json())

        created = self.post_with_csrf(
            list_url,
            self.event_payload(
                title="Draft with spoofed timestamp",
                published_at="2020-01-01T00:00:00Z",
            ),
        )
        self.assertEqual(created.status_code, 201)
        self.assertIsNone(created.json()["published_at"])

    def test_manager_can_manage_ticket_types_and_validate_inputs(self):
        self.client.force_login(self.manager)
        event = self.create_event()
        tickets_url = reverse(
            "studio:event-ticket-list-create",
            kwargs={"event_id": event.pk},
        )
        create = self.post_with_csrf(tickets_url, self.ticket_payload())
        self.assertEqual(create.status_code, 201)
        ticket_id = create.json()["id"]
        self.assertEqual(create.json()["name"], "Standard admission")

        duplicate = self.post_with_csrf(tickets_url, self.ticket_payload())
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("name", duplicate.json())

        detail_url = reverse(
            "studio:event-ticket-detail",
            kwargs={"event_id": event.pk, "pk": ticket_id},
        )
        toggle = self.patch_with_csrf(
            detail_url,
            {"is_active": False, "quantity_available": 25},
        )
        self.assertEqual(toggle.status_code, 200)
        self.assertFalse(toggle.json()["is_active"])
        self.assertEqual(toggle.json()["quantity_available"], 25)

        list_response = self.client.get(tickets_url)
        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)

        now = timezone.now()
        invalid_cases = [
            ({"price": "-1.00"}, "price"),
            ({"quantity_available": 0}, "quantity_available"),
            ({"quantity_available": -3}, "quantity_available"),
            ({"currency": "US"}, "currency"),
            ({"name": "   "}, "name"),
            (
                {
                    "sales_start_at": (now + timedelta(days=3)).isoformat(),
                    "sales_end_at": (now + timedelta(days=1)).isoformat(),
                },
                "sales_end_at",
            ),
        ]
        for index, (overrides, field_name) in enumerate(invalid_cases):
            with self.subTest(overrides=overrides):
                payload = self.ticket_payload(
                    name=f"Invalid ticket {field_name} {index}",
                )
                payload.update(overrides)
                response = self.post_with_csrf(tickets_url, payload)
                self.assertEqual(response.status_code, 400)
                self.assertIn(field_name, response.json())

    def test_public_event_detail_exposes_only_active_tickets(self):
        self.client.force_login(self.manager)
        event = self.create_event(
            slug="open-evening",
            title="Open evening",
            status=Event.Status.PUBLISHED,
        )
        tickets_url = reverse(
            "studio:event-ticket-list-create",
            kwargs={"event_id": event.pk},
        )
        active = self.post_with_csrf(
            tickets_url,
            self.ticket_payload(name="Standard"),
        )
        inactive = self.post_with_csrf(
            tickets_url,
            self.ticket_payload(name="Hidden tier", is_active=False),
        )
        self.assertEqual(active.status_code, 201)
        self.assertEqual(inactive.status_code, 201)

        response = self.client.get(
            reverse("events:public-event-detail", kwargs={"slug": event.slug})
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [ticket["name"] for ticket in response.json()["ticket_types"]],
            ["Standard"],
        )
        self.assertNotIn("status", response.json())
        self.assertNotIn("published_at", response.json()["ticket_types"][0])

        # Inactive ticket can still be edited back by a manager.
        toggle_url = reverse(
            "studio:event-ticket-detail",
            kwargs={"event_id": event.pk, "pk": inactive.json()["id"]},
        )
        reactivated = self.patch_with_csrf(toggle_url, {"is_active": True})
        self.assertEqual(reactivated.status_code, 200)
        self.assertTrue(reactivated.json()["is_active"])

    def test_ticket_detail_is_scoped_to_its_event(self):
        first = self.create_event(slug="first-event", title="First")
        second = self.create_event(slug="second-event", title="Second")
        ticket = TicketType.objects.create(
            event=first,
            name="First ticket",
            price="5.00",
            currency="USD",
            quantity_available=10,
        )
        self.client.force_login(self.manager)
        response = self.client.get(
            reverse(
                "studio:event-ticket-detail",
                kwargs={"event_id": second.pk, "pk": ticket.pk},
            )
        )
        self.assertEqual(response.status_code, 404)
