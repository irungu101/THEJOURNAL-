from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Bookmark, Category, Tag


class RedesignContractTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="contract-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader_a = User.objects.create_user(
            email="contract-a@example.com",
            password="Reader-pass-123!",
            display_name="Reader A",
        )
        self.reader_b = User.objects.create_user(
            email="contract-b@example.com",
            password="Reader-pass-123!",
            display_name="Reader B",
        )
        self.category = Category.objects.create(name="Ideas", slug="ideas")
        self.tag = Tag.objects.create(name="Nairobi", slug="nairobi")
        now = timezone.now()
        self.free = Article.objects.create(
            author=self.owner,
            title="Nairobi budget notes",
            slug="nairobi-budget-notes",
            content=[
                {"type": "heading", "text": "Budget heading"},
                {"type": "paragraph", "text": "Open body about budgets."},
            ],
            category=self.category,
            access_type=Article.AccessType.FREE,
            status=Article.Status.PUBLISHED,
            published_at=now - timedelta(days=2),
        )
        self.free.tags.add(self.tag)
        self.paid = Article.objects.create(
            author=self.owner,
            title="Nairobi secrets",
            slug="nairobi-secrets",
            content=[
                {"type": "heading", "text": "Hidden paid heading"},
                {"type": "paragraph", "text": "SECRET-PAID-BODY-ONLY"},
            ],
            category=self.category,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price="15.00",
            currency="KES",
            status=Article.Status.PUBLISHED,
            published_at=now - timedelta(days=1),
        )
        self.paid.tags.add(self.tag)

    def test_bookmark_add_list_duplicate_remove_and_anonymous(self):
        self.assertEqual(self.client.get("/api/v1/bookmarks/").status_code, 403)
        self.client.force_login(self.reader_a)
        created = self.client.post(
            "/api/v1/bookmarks/",
            {"slug": self.free.slug},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201)
        duplicate = self.client.post(
            "/api/v1/bookmarks/",
            {"slug": self.free.slug},
            content_type="application/json",
        )
        self.assertEqual(duplicate.status_code, 201)
        self.assertEqual(Bookmark.objects.filter(user=self.reader_a).count(), 1)
        listing = self.client.get("/api/v1/bookmarks/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.json()), 1)
        self.assertEqual(listing.json()[0]["article"]["slug"], self.free.slug)
        self.assertEqual(
            self.client.post(
                "/api/v1/bookmarks/", {"slug": "missing"}, content_type="application/json"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(f"/api/v1/bookmarks/{self.free.slug}/").status_code, 204
        )
        self.assertEqual(Bookmark.objects.filter(user=self.reader_a).count(), 0)

    def test_bookmark_delete_is_scoped_to_owner(self):
        Bookmark.objects.create(user=self.reader_a, article=self.free)
        Bookmark.objects.create(user=self.reader_b, article=self.free)
        self.client.force_login(self.reader_b)
        response = self.client.delete(f"/api/v1/bookmarks/{self.free.slug}/")
        self.assertEqual(response.status_code, 204)
        self.assertTrue(Bookmark.objects.filter(user=self.reader_a).exists())
        self.assertFalse(Bookmark.objects.filter(user=self.reader_b).exists())

    def test_search_ranks_title_first_and_hides_paid_body(self):
        body_match = Article.objects.create(
            author=self.owner,
            title="Notes on the city",
            slug="notes-on-city",
            content=[{"type": "paragraph", "text": "A budget walk."}],
            category=self.category,
            access_type=Article.AccessType.FREE,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        self.assertEqual(body_match.slug, "notes-on-city")
        response = self.client.get("/api/v1/articles/?search=budget")
        self.assertEqual(response.status_code, 200)
        slugs = [row["slug"] for row in response.json()["results"]]
        self.assertEqual(slugs[0], self.free.slug)
        self.assertIn(body_match.slug, slugs)

        paid_body = self.client.get("/api/v1/articles/?search=SECRET-PAID-BODY")
        self.assertEqual(paid_body.json()["results"], [])
        self.assertNotIn("SECRET-PAID-BODY", str(paid_body.json()))

    def test_toc_related_and_siblings_never_leak_paid_body(self):
        response = self.client.get(f"/api/v1/articles/{self.paid.slug}/")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["toc"], [])
        self.assertEqual(payload["content"], [])
        self.assertFalse(payload["has_full_content_access"])
        self.assertNotIn("Hidden paid heading", str(payload))
        self.assertNotIn("SECRET-PAID-BODY-ONLY", str(payload))
        self.assertTrue(all("content" not in row for row in payload["related"]))
        self.assertEqual(payload["prev_article"]["slug"], self.free.slug)

        free_response = self.client.get(f"/api/v1/articles/{self.free.slug}/")
        free_payload = free_response.json()
        self.assertEqual(free_payload["toc"][0]["text"], "Budget heading")
        self.assertEqual(free_payload["next_article"]["slug"], self.paid.slug)
        self.assertNotIn("SECRET-PAID-BODY-ONLY", str(free_payload))
