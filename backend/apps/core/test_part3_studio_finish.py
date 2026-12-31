from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category, Tag
from apps.core.models import SiteSettings
from apps.events.models import Event, EventTicketOrder, IssuedTicket, TicketType
from apps.studio.models import NewsletterSubscriber


class Part3StudioFinishTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.owner = User.objects.create_user(
            email="p3-owner@example.test",
            password="Owner-passw0rd!23",
            display_name="Owner",
            username="p3owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="p3-staff@example.test",
            password="Staff-passw0rd!23",
            display_name="Staff",
            username="p3staff",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        self.reader = User.objects.create_user(
            email="p3-reader@example.test",
            password="Reader-passw0rd!23",
            display_name="Reader",
            username="p3reader",
        )
        self.category = Category.objects.create(name="Culture", slug="culture")
        self.other_category = Category.objects.create(name="Ideas", slug="ideas")
        now = timezone.now()
        self.article = Article.objects.create(
            title="Public Story",
            slug="public-story",
            subtitle="A short public excerpt.",
            content=[
                {"type": "paragraph", "text": "Public preview text", "id": "p1"},
                {"type": "paragraph", "text": "TOP-SECRET-PAID-BODY-TOKEN", "id": "p2"},
            ],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=now - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="p1",
            price=Decimal("500.00"),
            currency="KES",
            seo_image_url="https://cdn.example.test/share.jpg",
        )

    def test_new_studio_routes_are_owner_only(self):
        self.article.tags.add(Tag.objects.create(name="Essays", slug="essays"))
        tag = Tag.objects.get(slug="essays")
        routes = [
            ("get", "/api/v1/studio/categories/"),
            ("post", "/api/v1/studio/categories/"),
            ("patch", f"/api/v1/studio/categories/{self.category.pk}/"),
            ("delete", f"/api/v1/studio/categories/{self.other_category.pk}/"),
            ("get", "/api/v1/studio/tags/"),
            ("patch", f"/api/v1/studio/tags/{tag.pk}/"),
            ("post", f"/api/v1/studio/tags/{tag.pk}/merge/"),
            ("get", "/api/v1/studio/newsletter/subscribers/"),
            ("delete", "/api/v1/studio/newsletter/subscribers/999/"),
            ("get", "/api/v1/studio/events/999/dashboard/"),
            ("post", "/api/v1/studio/events/999/resend-ticket/"),
        ]
        for method, url in routes:
            self.client.logout()
            response = getattr(self.client, method)(url, data={}, content_type="application/json")
            self.assertIn(response.status_code, (401, 403), f"anonymous {method} {url}")
            self.client.force_login(self.staff)
            response = getattr(self.client, method)(url, data={}, content_type="application/json")
            self.assertIn(response.status_code, (403, 404), f"staff {method} {url}")
            self.client.force_login(self.reader)
            response = getattr(self.client, method)(url, data={}, content_type="application/json")
            self.assertIn(response.status_code, (403, 404), f"reader {method} {url}")
        self.client.force_login(self.owner)
        self.assertIn(self.client.get("/api/v1/studio/categories/").status_code, (200, 405))

    def test_categories_crud_reorder_and_delete_with_reassignment(self):
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/studio/categories/",
            data={"name": "Travel", "display_order": 3},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201)
        new_id = created.json()["id"]
        duplicate = self.client.post(
            "/api/v1/studio/categories/",
            data={"name": "travel"},
            content_type="application/json",
        )
        self.assertEqual(duplicate.status_code, 400)
        renamed = self.client.patch(
            f"/api/v1/studio/categories/{new_id}/",
            data={"name": "Journeys", "display_order": 1},
            content_type="application/json",
        )
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.json()["name"], "Journeys")
        self.assertEqual(renamed.json()["display_order"], 1)
        listing = self.client.get("/api/v1/studio/categories/").json()
        counts = {row["name"]: row["article_count"] for row in listing["results"]}
        self.assertEqual(counts["Culture"], 1)

        blocked = self.client.delete(
            f"/api/v1/studio/categories/{self.category.pk}/",
            data={},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 400)
        bad_target = self.client.delete(
            f"/api/v1/studio/categories/{self.category.pk}/",
            data={"move_to": self.category.pk},
            content_type="application/json",
        )
        self.assertEqual(bad_target.status_code, 400)
        moved = self.client.delete(
            f"/api/v1/studio/categories/{self.category.pk}/",
            data={"move_to": self.other_category.pk},
            content_type="application/json",
        )
        self.assertEqual(moved.status_code, 204)
        self.article.refresh_from_db()
        self.assertEqual(self.article.category_id, self.other_category.pk)
        empty_delete = self.client.delete(
            f"/api/v1/studio/categories/{new_id}/",
            content_type="application/json",
        )
        self.assertEqual(empty_delete.status_code, 204)

    def test_tag_rename_and_merge(self):
        self.client.force_login(self.owner)
        essays = Tag.objects.create(name="Essays", slug="essays")
        notes = Tag.objects.create(name="Notes", slug="notes")
        self.article.tags.add(essays, notes)
        rename = self.client.patch(
            f"/api/v1/studio/tags/{essays.pk}/",
            data={"name": "Long reads"},
            content_type="application/json",
        )
        self.assertEqual(rename.status_code, 200)
        self.assertEqual(rename.json()["name"], "Long reads")
        conflict = self.client.patch(
            f"/api/v1/studio/tags/{essays.pk}/",
            data={"name": "notes"},
            content_type="application/json",
        )
        self.assertEqual(conflict.status_code, 400)
        merge_same = self.client.post(
            f"/api/v1/studio/tags/{essays.pk}/merge/",
            data={"target": essays.pk},
            content_type="application/json",
        )
        self.assertEqual(merge_same.status_code, 400)
        merged = self.client.post(
            f"/api/v1/studio/tags/{essays.pk}/merge/",
            data={"target": notes.pk},
            content_type="application/json",
        )
        self.assertEqual(merged.status_code, 200)
        self.assertEqual(merged.json()["article_count"], 1)
        self.assertFalse(Tag.objects.filter(pk=essays.pk).exists())
        self.assertEqual(list(self.article.tags.values_list("slug", flat=True)), ["notes"])

    def test_homepage_settings_validation_and_public_payload(self):
        self.client.force_login(self.owner)
        too_many = [
            {"title": f"Work {i}", "url": "/articles/x", "order": i} for i in range(7)
        ]
        response = self.client.patch(
            "/api/v1/studio/settings/",
            data={"selected_work": too_many},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        bad_url = self.client.patch(
            "/api/v1/studio/settings/",
            data={"selected_work": [{"title": "Work", "url": "javascript:alert(1)"}]},
            content_type="application/json",
        )
        self.assertEqual(bad_url.status_code, 400)
        bad_featured = self.client.patch(
            "/api/v1/studio/settings/",
            data={"homepage_featured_slug": "missing-story"},
            content_type="application/json",
        )
        self.assertEqual(bad_featured.status_code, 400)
        saved = self.client.patch(
            "/api/v1/studio/settings/",
            data={
                "homepage_headline": "A quieter front page",
                "homepage_paragraph": "New intro copy.",
                "homepage_featured_slug": "public-story",
                "homepage_categories": ["culture", "culture", "ideas"],
                "selected_work": [
                    {"title": "Second", "url": "/products/notebook", "order": 2, "active": True},
                    {
                        "title": "First",
                        "description": "An essay collection.",
                        "url": "https://example.test/work",
                        "image_url": "/images/editorial/photos/one.jpg",
                        "order": 1,
                        "active": False,
                    },
                ],
            },
            content_type="application/json",
        )
        self.assertEqual(saved.status_code, 200)
        data = saved.json()
        self.assertEqual(data["homepage_categories"], ["culture", "ideas"])
        self.assertTrue(data["selected_work"][0]["title"] == "First")
        self.assertFalse(data["selected_work"][0]["active"])
        public = self.client.get("/api/v1/site/settings/").json()
        self.assertEqual(public["featuredSlug"], "public-story")
        self.assertEqual(public["homepageCategories"], ["culture", "ideas"])
        self.assertEqual(public["headline"], "A quieter front page")

    def test_server_rendered_seo_uses_defaults_and_article_share_image_without_paid_text(self):
        site = SiteSettings.load()
        site.seo_title = "Default share title"
        site.seo_description = "Default share description."
        site.seo_image_url = "https://cdn.example.test/site-share.jpg"
        site.save()
        template = (
            "<html><head><title>The Journal — A space for the in-between</title>"
            '<meta content="Thoughtful writing and good conversation, gathered in one place." name="description" />'
            "</head><body></body></html>"
        )
        with TemporaryDirectory() as tmp:
            dist = Path(tmp)
            (dist / "index.html").write_text(template, encoding="utf-8")
            with override_settings(FRONTEND_DIST_DIR=dist):
                home = self.client.get("/").content.decode()
                article_html = self.client.get("/articles/public-story").content.decode()
        self.assertIn("<title>Default share title</title>", home)
        self.assertIn("Default share description.", home)
        self.assertIn("https://cdn.example.test/site-share.jpg", home)
        self.assertIn('property="og:title" content="Public Story"', article_html)
        self.assertIn("https://cdn.example.test/share.jpg", article_html)
        self.assertNotIn("TOP-SECRET-PAID-BODY-TOKEN", article_html)

    def test_subscriber_list_search_status_remove_and_formula_safe_csv(self):
        NewsletterSubscriber.objects.create(
            email="=hyperlink(1)@example.test", status=NewsletterSubscriber.Status.ACTIVE
        )
        NewsletterSubscriber.objects.create(
            email="pending@example.test", status=NewsletterSubscriber.Status.PENDING
        )
        self.client.force_login(self.owner)
        all_rows = self.client.get("/api/v1/studio/newsletter/subscribers/").json()
        self.assertEqual(all_rows["count"], 2)
        confirmed = self.client.get(
            "/api/v1/studio/newsletter/subscribers/?status=confirmed"
        ).json()
        self.assertEqual(confirmed["count"], 1)
        self.assertEqual(confirmed["results"][0]["status_label"], "Confirmed")
        search = self.client.get(
            "/api/v1/studio/newsletter/subscribers/?search=pending"
        ).json()
        self.assertEqual(search["count"], 1)
        pending_id = search["results"][0]["id"]
        self.assertEqual(
            self.client.delete(
                f"/api/v1/studio/newsletter/subscribers/{pending_id}/"
            ).status_code,
            204,
        )
        self.assertFalse(NewsletterSubscriber.objects.filter(pk=pending_id).exists())
        csv_response = self.client.get("/api/v1/studio/newsletter/subscribers/export/")
        body = csv_response.content.decode()
        self.assertIn("'=hyperlink(1)@example.test", body)
        self.assertNotIn("\n=hyperlink", body.lower())

    def test_event_dashboard_metrics_and_resend_rate_limit(self):
        now = timezone.now()
        event = Event.objects.create(
            title="Reading night",
            slug="reading-night",
            venue="The Hall",
            start_at=now + timedelta(hours=3),
            timezone="UTC",
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        ticket_type = TicketType.objects.create(
            event=event,
            name="Standard",
            price=Decimal("500.00"),
            currency="KES",
            quantity_available=10,
            per_order_limit=4,
        )
        order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=event,
            ticket_type=ticket_type,
            event_title=event.title,
            ticket_type_name=ticket_type.name,
            quantity=2,
            unit_price=Decimal("500.00"),
            amount=Decimal("1000.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TXN-P3-1",
            holder_name="Reader",
            holder_email=self.reader.email,
        )
        IssuedTicket.objects.create(
            order=order,
            event=event,
            ticket_type=ticket_type,
            ticket_index=0,
            code="TICKET-CODE-ONE",
            holder_name="Reader",
        )
        IssuedTicket.objects.create(
            order=order,
            event=event,
            ticket_type=ticket_type,
            ticket_index=1,
            code="TICKET-CODE-TWO",
            holder_name="Reader",
            checked_in_at=now,
        )
        self.client.force_login(self.owner)
        dashboard = self.client.get(f"/api/v1/studio/events/{event.pk}/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        data = dashboard.json()
        self.assertEqual(data["capacity"], 10)
        self.assertEqual(data["tickets_sold"], 2)
        self.assertEqual(data["checked_in"], 1)
        self.assertEqual(data["revenue"], "1000.00")
        self.assertEqual(len(data["orders"]), 1)

        with patch("apps.events.services.send_ticket_receipt", return_value=True) as send:
            first = self.client.post(
                f"/api/v1/studio/events/{event.pk}/resend-ticket/",
                data={"order_id": order.pk},
                content_type="application/json",
            )
            second = self.client.post(
                f"/api/v1/studio/events/{event.pk}/resend-ticket/",
                data={"order_id": order.pk},
                content_type="application/json",
            )
        self.assertEqual(first.status_code, 200)
        self.assertTrue(first.json()["sent"])
        self.assertEqual(send.call_count, 1)
        self.assertEqual(second.status_code, 429)

    def test_owner_can_create_published_article_with_share_image_and_seo_fields(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            "/api/v1/creator/articles/",
            data={
                "title": "SEO Story",
                "subtitle": "Subtitle here",
                "content": [{"type": "paragraph", "text": "Body text", "id": "b1"}],
                "category": self.category.slug,
                "status": "PUBLISHED",
                "access_type": "FREE",
                "seo_title": "Custom search title",
                "seo_description": "Custom search description.",
                "seo_image_url": "https://cdn.example.test/seo-story.jpg",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        article = Article.objects.get(slug=response.json()["slug"])
        self.assertEqual(article.seo_title, "Custom search title")
        self.assertEqual(article.seo_description, "Custom search description.")
        self.assertEqual(article.seo_image_url, "https://cdn.example.test/seo-story.jpg")
