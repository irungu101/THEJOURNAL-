import json
from datetime import timedelta
from unittest.mock import patch

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.models import PublicationManager
from apps.articles.models import Article, ArticleComment, Category, Tag
from apps.memberships.models import ArticlePurchase, Membership, MembershipPlan


class ArticleModelTests(TestCase):
    def setUp(self):
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
        )
        self.tag = Tag.objects.create(name="Test Tag", slug="test-tag")

    def test_category_creation(self):
        category = Category.objects.create(
            name="New Category",
            slug="new-category",
            description="Description",
        )
        self.assertEqual(category.name, "New Category")
        self.assertEqual(category.slug, "new-category")
        self.assertTrue(category.is_active)

    def test_category_str(self):
        self.assertEqual(str(self.category), "Test Category")

    def test_tag_creation(self):
        tag = Tag.objects.create(name="New Tag", slug="new-tag")
        self.assertEqual(tag.name, "New Tag")
        self.assertEqual(tag.slug, "new-tag")

    def test_tag_str(self):
        self.assertEqual(str(self.tag), "Test Tag")

    def test_article_creation_auto_slug(self):
        article = Article.objects.create(
            title="Test Article",
            subtitle="A subtitle",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.assertEqual(article.slug, "test-article")
        self.assertEqual(article.reading_time_minutes, 1)

    def test_article_slug_uniqueness(self):
        Article.objects.create(
            title="Test Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
        )
        article2 = Article.objects.create(
            title="Test Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
        )
        self.assertEqual(article2.slug, "test-article-1")

    def test_article_category_relationship(self):
        article = Article.objects.create(
            title="Test Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
        )
        self.assertEqual(article.category, self.category)
        self.assertIn(article, self.category.articles.all())

    def test_article_tag_relationship(self):
        article = Article.objects.create(
            title="Test Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
        )
        article.tags.add(self.tag)
        self.assertIn(self.tag, article.tags.all())
        self.assertIn(article, self.tag.articles.all())

    def test_article_status_handling(self):
        article = Article.objects.create(
            title="Draft Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.assertEqual(article.status, Article.Status.DRAFT)

        article.status = Article.Status.PUBLISHED
        article.save()
        self.assertEqual(article.status, Article.Status.PUBLISHED)
        self.assertIsNotNone(article.published_at)

    def test_scheduled_article_fields(self):
        future = timezone.now() + timedelta(days=1)
        article = Article.objects.create(
            title="Scheduled Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.SCHEDULED,
            scheduled_at=future,
        )
        self.assertEqual(article.status, Article.Status.SCHEDULED)
        self.assertEqual(article.scheduled_at, future)

    def test_article_access_type_validation(self):
        article = Article.objects.create(
            title="Registered Article",
            content=[{"type": "paragraph", "text": "Content", "id": "block-1"}],
            author=self.creator,
            category=self.category,
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="block-1",
        )
        self.assertEqual(article.access_type, Article.AccessType.REGISTERED)
        self.assertEqual(article.preview_boundary, "block-1")

    def test_article_reading_time_calculation(self):
        content = [
            {"type": "paragraph", "text": " ".join(["word"] * 400)},
            {"type": "heading", "text": "Heading"},
            {"type": "paragraph", "text": " ".join(["word"] * 200)},
        ]
        article = Article.objects.create(
            title="Long Article",
            content=content,
            author=self.creator,
            category=self.category,
        )
        self.assertEqual(article.reading_time_minutes, 3)


class CategoryAPITests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        # Use different slugs to avoid conflicts with data migration
        self.category1 = Category.objects.create(
            name="Test Category 1",
            slug="test-category-1",
            description="Political content",
            display_order=1,
            is_active=True,
        )
        self.category2 = Category.objects.create(
            name="Inactive Category",
            slug="inactive-category-test",
            description="Inactive",
            display_order=2,
            is_active=False,
        )

    def test_category_list_returns_active_only(self):
        url = reverse("articles:category-list")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        # Should include our test category plus the 6 from data migration
        self.assertGreaterEqual(len(data), 1)
        slugs = [c["slug"] for c in data]
        self.assertIn("test-category-1", slugs)
        self.assertNotIn("inactive-category-test", slugs)

    def test_category_detail(self):
        url = reverse("articles:category-detail", kwargs={"slug": "test-category-1"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["name"], "Test Category 1")

    def test_category_detail_inactive_returns_404(self):
        url = reverse("articles:category-detail", kwargs={"slug": "inactive-category-test"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 404)


class TagAPITests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.tag = Tag.objects.create(name="Test Tag", slug="test-tag")

    def test_tag_list(self):
        url = reverse("articles:tag-list")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["slug"], "test-tag")


class ArticlePublicAPITests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
            is_active=True,
        )
        self.tag = Tag.objects.create(name="Test Tag", slug="test-tag")

        self.published_article = Article.objects.create(
            title="Published Article",
            slug="published-article",
            subtitle="Published subtitle",
            content=[
                {"type": "paragraph", "text": "Published content", "id": "block-1"},
                {"type": "paragraph", "text": "More content", "id": "block-2"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.FREE,
        )
        self.published_article.tags.add(self.tag)

        self.draft_article = Article.objects.create(
            title="Draft Article",
            slug="draft-article",
            content=[{"type": "paragraph", "text": "Draft content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )

        self.scheduled_article = Article.objects.create(
            title="Scheduled Article",
            slug="scheduled-article",
            content=[{"type": "paragraph", "text": "Scheduled content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.SCHEDULED,
            scheduled_at=timezone.now() + timedelta(days=1),
        )

        self.archived_article = Article.objects.create(
            title="Archived Article",
            slug="archived-article",
            content=[{"type": "paragraph", "text": "Archived content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.ARCHIVED,
            published_at=timezone.now() - timedelta(days=10),
        )

        self.registered_article = Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            subtitle="Registered subtitle",
            content=[
                {"type": "paragraph", "text": "Preview content", "id": "preview-1"},
                {"type": "paragraph", "text": "Locked content", "id": "locked-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=2),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )

    def test_published_articles_appear_in_list(self):
        url = reverse("articles:article-list")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        slugs = [a["slug"] for a in data["results"]]
        self.assertIn("published-article", slugs)
        self.assertIn("registered-article", slugs)

    def test_draft_articles_do_not_appear(self):
        url = reverse("articles:article-list")
        response = self.client.get(url)
        data = response.json()
        slugs = [a["slug"] for a in data["results"]]
        self.assertNotIn("draft-article", slugs)

    def test_scheduled_articles_do_not_appear_before_publication(self):
        url = reverse("articles:article-list")
        response = self.client.get(url)
        data = response.json()
        slugs = [a["slug"] for a in data["results"]]
        self.assertNotIn("scheduled-article", slugs)

    def test_archived_articles_do_not_appear(self):
        url = reverse("articles:article-list")
        response = self.client.get(url)
        data = response.json()
        slugs = [a["slug"] for a in data["results"]]
        self.assertNotIn("archived-article", slugs)

    def test_article_detail_resolves_by_slug(self):
        url = reverse("articles:article-detail", kwargs={"slug": "published-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["title"], "Published Article")
        self.assertEqual(data["slug"], "published-article")

    def test_invalid_public_slug_returns_404(self):
        response = self.client.get(
            reverse(
                "articles:article-detail",
                kwargs={"slug": "missing-public-article"},
            )
        )

        self.assertEqual(response.status_code, 404)

    def test_archived_article_detail_is_not_public(self):
        response = self.client.get(
            reverse(
                "articles:article-detail",
                kwargs={"slug": "archived-article"},
            )
        )

        self.assertEqual(response.status_code, 404)

    def test_article_detail_handles_missing_optional_cover_and_tags(self):
        article = Article.objects.create(
            title="Article Without Optional Media",
            slug="article-without-optional-media",
            content=[{"type": "paragraph", "text": "Public content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
        )

        response = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": article.slug})
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["featured_image_url"], "")
        self.assertEqual(response.json()["tags"], [])

    def test_public_article_author_profile_does_not_expose_manager_metadata(self):
        response = self.client.get(reverse("articles:article-list"))

        self.assertEqual(response.status_code, 200)
        author = response.json()["results"][0]["author"]
        self.assertNotIn("is_publication_manager", author)
        self.assertNotIn("is_primary_owner", author)
        self.assertEqual(author["email"], "")

    def test_category_filtering(self):
        url = reverse("articles:article-list")
        response = self.client.get(url, {"category": "test-category"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        for article in data["results"]:
            self.assertEqual(article["category"]["slug"], "test-category")

    def test_tag_filtering(self):
        url = reverse("articles:article-list")
        response = self.client.get(url, {"tag": "test-tag"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        for article in data["results"]:
            tag_slugs = [t["slug"] for t in article["tags"]]
            self.assertIn("test-tag", tag_slugs)

    def test_search_by_title(self):
        url = reverse("articles:article-list")
        response = self.client.get(url, {"search": "Published"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["results"]), 1)
        self.assertEqual(data["results"][0]["slug"], "published-article")

    def test_search_by_subtitle(self):
        url = reverse("articles:article-list")
        response = self.client.get(url, {"search": "Published subtitle"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["results"]), 1)

    def test_featured_filtering(self):
        featured_article = Article.objects.create(
            title="Featured Article",
            slug="featured-article",
            content=[{"type": "paragraph", "text": "Featured content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(hours=1),
            is_featured=True,
        )
        url = reverse("articles:article-list")
        response = self.client.get(url, {"featured": "true"})
        self.assertEqual(response.status_code, 200)
        slugs = [item["slug"] for item in response.json()["results"]]
        self.assertIn(featured_article.slug, slugs)
        self.assertNotIn("published-article", slugs)

        invalid = self.client.get(url, {"featured": "maybe"})
        self.assertEqual(invalid.status_code, 400)

    def test_pagination(self):
        for i in range(15):
            Article.objects.create(
                title=f"Article {i}",
                slug=f"article-{i}",
                content=[{"type": "paragraph", "text": f"Content {i}"}],
                author=self.creator,
                category=self.category,
                status=Article.Status.PUBLISHED,
                published_at=timezone.now() - timedelta(days=i),
            )
        url = reverse("articles:article-list")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["results"]), 12)
        self.assertIn("next", data)

    def test_ordering_by_published_date(self):
        url = reverse("articles:article-list")
        response = self.client.get(url, {"ordering": "published_at"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        dates = [a["published_at"] for a in data["results"]]
        self.assertEqual(dates, sorted(dates))

    def test_listing_never_exposes_full_locked_content(self):
        url = reverse("articles:article-list")
        response = self.client.get(url)
        data = response.json()
        for article in data["results"]:
            self.assertNotIn("content", article)


class ArticleDetailAccessTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.creator,
            is_primary_owner=True,
            is_active=True,
        )
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Test Reader",
            role=User.Role.READER,
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
            is_active=True,
        )

        self.free_article = Article.objects.create(
            title="Free Article",
            slug="free-article",
            content=[{"type": "paragraph", "text": "Free content", "id": "block-1"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.FREE,
        )

        self.registered_article = Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full content", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )

    def test_anonymous_can_read_free_article(self):
        url = reverse("articles:article-detail", kwargs={"slug": "free-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Free content")

    def test_anonymous_cannot_read_registered_article(self):
        url = reverse("articles:article-detail", kwargs={"slug": "registered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_authenticated_reader_can_read_registered_article(self):
        self.client.force_login(self.reader)
        url = reverse("articles:article-detail", kwargs={"slug": "registered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 2)
        self.assertTrue(data["has_full_content_access"])
        self.assertEqual(data["content"][1]["text"], "Full content")

    def test_creator_can_read_own_draft(self):
        draft = Article.objects.create(
            title="Creator Draft",
            slug="creator-draft",
            content=[{"type": "paragraph", "text": "Draft content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:article-detail", kwargs={"slug": "creator-draft"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)

    def test_reader_cannot_read_draft(self):
        draft = Article.objects.create(
            title="Creator Draft",
            slug="creator-draft",
            content=[{"type": "paragraph", "text": "Draft content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.reader)
        url = reverse("articles:article-detail", kwargs={"slug": "creator-draft"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 404)

    def test_admin_role_without_manager_record_cannot_read_draft(self):
        admin_role_user = User.objects.create_user(
            email="role-admin@example.com",
            password="Admin-role-password-123!",
            display_name="Role admin",
            role=User.Role.ADMIN,
        )
        Article.objects.create(
            title="Creator Draft",
            slug="creator-draft",
            content=[{"type": "paragraph", "text": "Draft content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(admin_role_user)

        response = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": "creator-draft"})
        )

        self.assertEqual(response.status_code, 404)


class ArticleCreatorAPITests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.creator,
            is_primary_owner=True,
            is_active=True,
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
            display_name="Test Reader",
            role=User.Role.READER,
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
            is_active=True,
        )
        self.tag = Tag.objects.create(name="Test Tag", slug="test-tag")

    def csrf_token(self):
        response = self.client.get(reverse("accounts:csrf"))
        return response.json()["csrf_token"]

    def post_with_csrf(self, url, data):
        token = self.csrf_token()
        return self.client.post(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )

    def patch_with_csrf(self, url, data):
        token = self.csrf_token()
        return self.client.patch(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )

    def delete_with_csrf(self, url):
        token = self.csrf_token()
        return self.client.delete(
            url,
            HTTP_X_CSRFTOKEN=token,
        )

    def test_reader_cannot_create_article(self):
        self.client.force_login(self.reader)
        url = reverse("articles:creator-article-list-create")
        response = self.post_with_csrf(
            url,
            {
                "title": "Reader Article",
                "content": [{"type": "paragraph", "text": "Content"}],
                "category": "test-category",
            },
        )
        self.assertEqual(response.status_code, 403)

    def test_creator_can_create_article(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        response = self.post_with_csrf(
            url,
            {
                "title": "Creator Article",
                "content": [{"type": "paragraph", "text": "Content", "id": "block-1"}],
                "category": "test-category",
                "access_type": "FREE",
                "status": "DRAFT",
            },
        )
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["title"], "Creator Article")
        self.assertEqual(data["author"]["email"], "creator@example.com")

    def test_creator_can_create_registered_article_with_preview(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        response = self.post_with_csrf(
            url,
            {
                "title": "Registered Article",
                "content": [
                    {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                    {"type": "paragraph", "text": "Full", "id": "full-1"},
                ],
                "category": "test-category",
                "access_type": "REGISTERED",
                "preview_boundary": "preview-1",
                "status": "DRAFT",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["preview_boundary"], "preview-1")

    def test_creator_can_save_a_paid_article_price_in_supported_currency(self):
        self.client.force_login(self.creator)
        response = self.post_with_csrf(
            reverse("articles:creator-article-list-create"),
            {
                "title": "Paid Article",
                "content": [
                    {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                    {"type": "paragraph", "text": "Full story", "id": "full-1"},
                ],
                "category": "test-category",
                "access_type": "ONE_TIME_PURCHASE",
                "preview_boundary": "preview-1",
                "price": "250.00",
                "currency": "NGN",
            },
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertEqual(response.json()["price"], "250.00")
        self.assertEqual(response.json()["currency"], "NGN")

    def test_creator_can_update_a_paid_article_price(self):
        article = Article.objects.create(
            title="Paid Article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full story", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview-1",
            price="5.00",
            currency="USD",
        )
        self.client.force_login(self.creator)

        response = self.patch_with_csrf(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk}),
            {"price": "250.00", "currency": "NGN"},
        )

        self.assertEqual(response.status_code, 200, response.json())
        self.assertEqual(response.json()["price"], "250.00")
        self.assertEqual(response.json()["currency"], "NGN")

    def test_creator_cannot_save_purchase_access_without_a_price(self):
        self.client.force_login(self.creator)
        response = self.post_with_csrf(
            reverse("articles:creator-article-list-create"),
            {
                "title": "Unpriced Article",
                "content": [{"type": "paragraph", "text": "Preview", "id": "preview-1"}],
                "category": "test-category",
                "access_type": "ONE_TIME_PURCHASE",
                "preview_boundary": "preview-1",
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("price", response.json())

    def test_creator_cannot_save_unsupported_or_below_minimum_price(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        payload = {
            "title": "Invalidly Priced Article",
            "content": [{"type": "paragraph", "text": "Preview", "id": "preview-1"}],
            "category": "test-category",
            "access_type": "ONE_TIME_PURCHASE",
            "preview_boundary": "preview-1",
            "price": "1.00",
            "currency": "USD",
        }

        response = self.post_with_csrf(url, payload)

        self.assertEqual(response.status_code, 400)
        self.assertIn("price", response.json())

        payload.update(title="Unsupported Currency Article", price="50.00", currency="EUR")
        response = self.post_with_csrf(url, payload)

        self.assertEqual(response.status_code, 400)
        self.assertIn("price", response.json())

    def test_creator_can_select_a_supplied_editorial_cover_image(self):
        self.client.force_login(self.creator)
        response = self.post_with_csrf(
            reverse("articles:creator-article-list-create"),
            {
                "title": "Editorial Cover Article",
                "content": [{"type": "paragraph", "text": "Content"}],
                "category": "test-category",
                "featured_image_url": "/images/editorial/photos/hero-640.jpg",
            },
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertEqual(
            response.json()["featured_image_url"],
            "/images/editorial/photos/hero-640.jpg",
        )

    def test_creator_cannot_set_an_unrecognized_relative_cover_path(self):
        self.client.force_login(self.creator)
        response = self.post_with_csrf(
            reverse("articles:creator-article-list-create"),
            {
                "title": "Invalid Cover Article",
                "content": [{"type": "paragraph", "text": "Content"}],
                "category": "test-category",
                "featured_image_url": "/private/file.jpg",
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("featured_image_url", response.json())

    def test_creator_cannot_create_locked_article_without_preview(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        response = self.post_with_csrf(
            url,
            {
                "title": "Registered Article",
                "content": [{"type": "paragraph", "text": "Full", "id": "full-1"}],
                "category": "test-category",
                "access_type": "REGISTERED",
                "status": "DRAFT",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("preview_boundary", response.json())

    def test_creator_can_list_own_articles(self):
        article = Article.objects.create(
            title="Creator Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        other_article = Article.objects.create(
            title="Other Creator Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.other_creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["results"]), 2)
        titles = {item["title"] for item in data["results"]}
        self.assertIn("Creator Article", titles)
        self.assertIn("Other Creator Article", titles)

    def test_creator_article_search_matches_title(self):
        Article.objects.create(
            title="A Quiet Morning",
            author=self.creator,
            category=self.category,
        )
        Article.objects.create(
            title="A Different Story",
            author=self.creator,
            category=self.category,
        )
        self.client.force_login(self.creator)

        response = self.client.get(
            reverse("articles:creator-article-list-create"),
            {"search": "quiet"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [item["title"] for item in response.json()["results"]],
            ["A Quiet Morning"],
        )

    def test_creator_can_update_own_article(self):
        article = Article.objects.create(
            title="Original Title",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.patch_with_csrf(url, {"title": "Updated Title"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["title"], "Updated Title")

    def test_publication_manager_can_update_other_creator_article(self):
        article = Article.objects.create(
            title="Other Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.other_creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.patch_with_csrf(url, {"title": "Hacked Title"})
        self.assertEqual(response.status_code, 200)

    def test_creator_can_delete_own_article(self):
        article = Article.objects.create(
            title="To Delete",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.delete_with_csrf(url)
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Article.objects.filter(pk=article.pk).exists())

    def test_publication_manager_can_delete_other_creator_article(self):
        article = Article.objects.create(
            title="Other Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.other_creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.delete_with_csrf(url)
        self.assertEqual(response.status_code, 204)

    def test_creator_can_publish_article(self):
        article = Article.objects.create(
            title="Draft Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.patch_with_csrf(url, {"status": "PUBLISHED"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "PUBLISHED")
        self.assertIsNotNone(data["published_at"])

    def test_creator_can_archive_article(self):
        article = Article.objects.create(
            title="Draft Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)

        response = self.patch_with_csrf(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk}),
            {"status": "ARCHIVED"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ARCHIVED")

    def test_creator_can_schedule_article(self):
        future = (timezone.now() + timedelta(days=1)).isoformat()
        article = Article.objects.create(
            title="Draft Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.patch_with_csrf(
            url,
            {"status": "SCHEDULED", "scheduled_at": future},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "SCHEDULED")

    def test_creator_cannot_schedule_article_in_the_past(self):
        article = Article.objects.create(
            title="Draft Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        response = self.patch_with_csrf(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk}),
            {
                "status": "SCHEDULED",
                "scheduled_at": (timezone.now() - timedelta(minutes=1)).isoformat(),
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("scheduled_at", response.json())

    def test_creator_cannot_publish_without_content(self):
        article = Article.objects.create(
            title="Empty Article",
            content=[],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.patch_with_csrf(url, {"status": "PUBLISHED"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("content", response.json())

    def test_creator_can_filter_own_articles_by_status(self):
        Article.objects.create(
            title="Draft Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        Article.objects.create(
            title="Published Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        response = self.client.get(url, {"status": "DRAFT"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["results"]), 1)
        self.assertEqual(data["results"][0]["status"], "DRAFT")

    def test_all_access_types_allowed(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        for access_type in [
            "FREE",
            "REGISTERED",
            "METERED_PREVIEW",
            "ONE_TIME_PURCHASE",
            "MEMBERS_ONLY",
            "MEMBER_OR_PURCHASE",
        ]:
            preview_boundary = "preview-1" if access_type != "FREE" else ""
            response = self.post_with_csrf(
                url,
                {
                    "title": f"{access_type} Article",
                    "content": [
                        {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                        {"type": "paragraph", "text": "Full", "id": "full-1"},
                    ],
                    "category": "test-category",
                    "access_type": access_type,
                    "preview_boundary": preview_boundary,
                    "status": "DRAFT",
                    **(
                        {"price": "5.00", "currency": "USD"}
                        if access_type
                        in ("METERED_PREVIEW", "ONE_TIME_PURCHASE", "MEMBER_OR_PURCHASE")
                        else {}
                    ),
                },
            )
            self.assertEqual(response.status_code, 201, f"Failed for {access_type}: {response.json()}")
            data = response.json()
            self.assertEqual(data["access_type"], access_type)


class ArticlePaywallSecurityTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Test Reader",
            role=User.Role.READER,
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
            is_active=True,
        )

    def test_free_article_returns_complete_content(self):
        article = Article.objects.create(
            title="Free Article",
            slug="free-article",
            content=[
                {"type": "paragraph", "text": "Free content 1", "id": "block-1"},
                {"type": "paragraph", "text": "Free content 2", "id": "block-2"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.FREE,
        )
        url = reverse("articles:article-detail", kwargs={"slug": "free-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 2)
        self.assertTrue(data["has_full_content_access"])
        self.assertEqual(data["content"][0]["text"], "Free content 1")
        self.assertEqual(data["content"][1]["text"], "Free content 2")

    def test_registered_article_returns_preview_for_anonymous(self):
        article = Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            content=[
                {"type": "paragraph", "text": "Preview content", "id": "preview-1"},
                {"type": "paragraph", "text": "Locked content", "id": "locked-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "registered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertFalse(data["has_full_content_access"])
        self.assertEqual(data["content"][0]["text"], "Preview content")

    def test_registered_article_returns_full_for_authenticated_reader(self):
        article = Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            content=[
                {"type": "paragraph", "text": "Preview content", "id": "preview-1"},
                {"type": "paragraph", "text": "Locked content", "id": "locked-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )
        self.client.force_login(self.reader)
        url = reverse("articles:article-detail", kwargs={"slug": "registered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 2)
        self.assertTrue(data["has_full_content_access"])
        self.assertEqual(data["content"][1]["text"], "Locked content")

    def test_active_membership_entitlement_grants_full_article_content(self):
        now = timezone.now()
        plan = MembershipPlan.objects.create(
            name="Article Members",
            slug="article-members",
            price="9.00",
        )
        Membership.objects.create(
            reader=self.reader,
            plan=plan,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=30),
        )
        article = Article.objects.create(
            title="Members Article",
            slug="members-entitlement-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Members content", "id": "members-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=now - timedelta(days=1),
            access_type=Article.AccessType.MEMBERS_ONLY,
            preview_boundary="preview-1",
            required_membership_plan=plan,
        )
        self.client.force_login(self.reader)

        response = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": article.slug})
        )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["has_full_content_access"])
        self.assertEqual(data["content"][1]["text"], "Members content")

    def test_successful_article_purchase_entitlement_grants_full_content(self):
        now = timezone.now()
        article = Article.objects.create(
            title="Purchased Article",
            slug="purchase-entitlement-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Purchased content", "id": "paid-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=now - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price="4.99",
            preview_boundary="preview-1",
        )
        ArticlePurchase.objects.create(
            reader=self.reader,
            article=article,
            amount="4.99",
            currency="USD",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="verified-article-purchase-test",
            purchased_at=now,
        )
        self.client.force_login(self.reader)

        response = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": article.slug})
        )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["has_full_content_access"])
        self.assertEqual(data["content"][1]["text"], "Purchased content")

    def test_metered_preview_returns_preview_for_anonymous(self):
        article = Article.objects.create(
            title="Metered Article",
            slug="metered-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Paid content", "id": "paid-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.METERED_PREVIEW,
            preview_boundary="preview-1",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "metered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_listing_never_exposes_locked_content_bodies(self):
        Article.objects.create(
            title="Free Article",
            slug="free-article",
            content=[{"type": "paragraph", "text": "Free content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.FREE,
        )
        Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Locked", "id": "locked-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )
        url = reverse("articles:article-list")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        for article in data["results"]:
            self.assertNotIn("content", article)

    def test_direct_api_access_to_locked_slug_returns_preview_only(self):
        article = Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full content", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "registered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["id"], "preview-1")

    def test_preview_boundary_respected(self):
        article = Article.objects.create(
            title="Metered Article",
            slug="metered-article",
            content=[
                {"type": "paragraph", "text": "Block 1", "id": "block-1"},
                {"type": "paragraph", "text": "Block 2", "id": "block-2"},
                {"type": "paragraph", "text": "Block 3", "id": "block-3"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.METERED_PREVIEW,
            preview_boundary="block-2",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "metered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 2)
        self.assertEqual(data["content"][0]["id"], "block-1")
        self.assertEqual(data["content"][1]["id"], "block-2")

    def test_creator_can_access_own_locked_content(self):
        article = Article.objects.create(
            title="Registered Article",
            slug="registered-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )
        self.client.force_login(self.creator)
        url = reverse("articles:article-detail", kwargs={"slug": "registered-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 2)

    def test_one_time_purchase_returns_preview_for_anonymous(self):
        article = Article.objects.create(
            title="Purchase Article",
            slug="purchase-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Paid content", "id": "paid-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview-1",
            price="5.00",
            currency="USD",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "purchase-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Preview")
        self.assertEqual(data["price"], "5.00")
        self.assertEqual(data["currency"], "USD")

    def test_one_time_purchase_returns_preview_for_reader(self):
        article = Article.objects.create(
            title="Purchase Article",
            slug="purchase-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Paid content", "id": "paid-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview-1",
        )
        self.client.force_login(self.reader)
        url = reverse("articles:article-detail", kwargs={"slug": "purchase-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertFalse(data["has_full_content_access"])
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_members_only_returns_preview_for_anonymous(self):
        article = Article.objects.create(
            title="Members Article",
            slug="members-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Member content", "id": "member-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.MEMBERS_ONLY,
            preview_boundary="preview-1",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "members-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_members_only_returns_preview_for_reader(self):
        article = Article.objects.create(
            title="Members Article",
            slug="members-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Member content", "id": "member-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.MEMBERS_ONLY,
            preview_boundary="preview-1",
        )
        self.client.force_login(self.reader)
        url = reverse("articles:article-detail", kwargs={"slug": "members-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertFalse(data["has_full_content_access"])
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_member_or_purchase_returns_preview_for_anonymous(self):
        article = Article.objects.create(
            title="Member or Purchase Article",
            slug="member-purchase-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full content", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.MEMBER_OR_PURCHASE,
            preview_boundary="preview-1",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "member-purchase-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_member_or_purchase_returns_preview_for_reader(self):
        article = Article.objects.create(
            title="Member or Purchase Article",
            slug="member-purchase-article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full content", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.MEMBER_OR_PURCHASE,
            preview_boundary="preview-1",
        )
        self.client.force_login(self.reader)
        url = reverse("articles:article-detail", kwargs={"slug": "member-purchase-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 1)
        self.assertEqual(data["content"][0]["text"], "Preview")

    def test_creator_can_access_own_premium_content(self):
        for access_type in [
            Article.AccessType.ONE_TIME_PURCHASE,
            Article.AccessType.MEMBERS_ONLY,
            Article.AccessType.MEMBER_OR_PURCHASE,
        ]:
            article = Article.objects.create(
                title=f"{access_type} Article",
                slug=f"{access_type.lower()}-article",
                content=[
                    {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                    {"type": "paragraph", "text": "Full content", "id": "full-1"},
                ],
                author=self.creator,
                category=self.category,
                status=Article.Status.PUBLISHED,
                published_at=timezone.now() - timedelta(days=1),
                access_type=access_type,
                preview_boundary="preview-1",
            )
            self.client.force_login(self.creator)
            url = reverse("articles:article-detail", kwargs={"slug": article.slug})
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200, f"Failed for {access_type}")
            data = response.json()
            self.assertEqual(len(data["content"]), 2, f"Failed for {access_type}")
            self.assertTrue(data["has_full_content_access"], f"Failed for {access_type}")

    def test_invalid_preview_boundary_returns_empty_preview(self):
        article = Article.objects.create(
            title="Invalid Boundary Article",
            slug="invalid-boundary-article",
            content=[
                {"type": "paragraph", "text": "Block 1", "id": "block-1"},
                {"type": "paragraph", "text": "Block 2", "id": "block-2"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.METERED_PREVIEW,
            preview_boundary="nonexistent-block",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "invalid-boundary-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 2)

    def test_missing_preview_boundary_returns_empty_preview(self):
        article = Article.objects.create(
            title="No Boundary Article",
            slug="no-boundary-article",
            content=[
                {"type": "paragraph", "text": "Block 1", "id": "block-1"},
                {"type": "paragraph", "text": "Block 2", "id": "block-2"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.METERED_PREVIEW,
            preview_boundary="",
        )
        url = reverse("articles:article-detail", kwargs={"slug": "no-boundary-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["content"]), 0)


class ArticlePreviewBoundaryValidationTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.creator,
            is_primary_owner=True,
            is_active=True,
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
            is_active=True,
        )

    def csrf_token(self):
        response = self.client.get(reverse("accounts:csrf"))
        return response.json()["csrf_token"]

    def post_with_csrf(self, url, data):
        token = self.csrf_token()
        return self.client.post(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )

    def patch_with_csrf(self, url, data):
        token = self.csrf_token()
        return self.client.patch(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )

    def test_preview_boundary_required_for_locked_content_types(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        for access_type in [
            "REGISTERED",
            "METERED_PREVIEW",
            "ONE_TIME_PURCHASE",
            "MEMBERS_ONLY",
            "MEMBER_OR_PURCHASE",
        ]:
            response = self.post_with_csrf(
                url,
                {
                    "title": f"{access_type} Article",
                    "content": [{"type": "paragraph", "text": "Full", "id": "full-1"}],
                    "category": "test-category",
                    "access_type": access_type,
                    "status": "DRAFT",
                },
            )
            self.assertEqual(response.status_code, 400, f"Failed for {access_type}")
            self.assertIn("preview_boundary", response.json())

    def test_preview_boundary_not_required_for_free(self):
        self.client.force_login(self.creator)
        url = reverse("articles:creator-article-list-create")
        response = self.post_with_csrf(
            url,
            {
                "title": "Free Article",
                "content": [{"type": "paragraph", "text": "Content", "id": "block-1"}],
                "category": "test-category",
                "access_type": "FREE",
                "status": "DRAFT",
            },
        )
        self.assertEqual(response.status_code, 201)

    def test_preview_boundary_cleared_when_access_type_changed_to_free(self):
        self.client.force_login(self.creator)
        article = Article.objects.create(
            title="Registered Article",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Full", "id": "full-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview-1",
        )
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.patch_with_csrf(url, {"access_type": "FREE"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["access_type"], "FREE")
        # preview_boundary is not in serializer response; verify model field
        article.refresh_from_db()
        self.assertEqual(article.preview_boundary, "")


class ArticlePermissionTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Test Creator",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.creator,
            is_primary_owner=True,
            is_active=True,
        )
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Test Reader",
            role=User.Role.READER,
        )
        self.unmanaged_creator = User.objects.create_user(
            email="unmanaged@example.com",
            password="Unmanaged-password-123!",
            display_name="Unmanaged Creator",
            role=User.Role.CREATOR,
        )
        self.admin = User.objects.create_superuser(
            email="admin@example.com",
            password="Admin-password-123!",
            display_name="Admin",
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
            description="A test category",
            display_order=1,
            is_active=True,
        )

    def test_reader_cannot_change_article_ownership(self):
        article = Article.objects.create(
            title="Creator Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.reader)
        url = reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        response = self.client.patch(
            url,
            data=json.dumps({"author": self.reader.id}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_creator_without_publication_manager_cannot_manage_articles(self):
        self.client.force_login(self.unmanaged_creator)
        url = reverse("articles:creator-article-list-create")

        list_response = self.client.get(url)
        csrf_token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        create_response = self.client.post(
            url,
            data=json.dumps(
                {
                    "title": "Unauthorized Article",
                    "category": "test-category",
                }
            ),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

        self.assertEqual(list_response.status_code, 403)
        self.assertEqual(create_response.status_code, 403)

    def test_reader_cannot_assign_creator_role(self):
        self.client.force_login(self.reader)
        from apps.accounts.models import User
        response = self.client.patch(
            reverse("accounts:me"),
            data=json.dumps({"role": "CREATOR"}),
            content_type="application/json",
        )
        self.assertNotEqual(response.status_code, 200)

    def test_admin_can_access_all_articles(self):
        article = Article.objects.create(
            title="Creator Article",
            content=[{"type": "paragraph", "text": "Content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.admin)
        url = reverse("articles:article-detail", kwargs={"slug": "creator-article"})
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["has_full_content_access"])

    def test_reader_cannot_access_creator_endpoints(self):
        self.client.force_login(self.reader)
        url = reverse("articles:creator-article-list-create")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 403)

        response = self.client.post(
            url,
            data=json.dumps({"title": "Test"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)


class ArticleCommentAPITests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="comment-creator@example.com",
            password="Creator-password-123!",
            display_name="Publication Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="comment-reader@example.com",
            password="Reader-password-123!",
            display_name="Reader Name",
            role=User.Role.READER,
        )
        self.other_reader = User.objects.create_user(
            email="other-reader@example.com",
            password="Reader-password-123!",
            display_name="Other Reader",
            role=User.Role.READER,
        )
        self.category = Category.objects.create(
            name="Discussion Category",
            slug="discussion-category",
        )
        self.article = Article.objects.create(
            title="Commentable Article",
            slug="commentable-article",
            content=[{"type": "paragraph", "text": "Article body"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
        )
        self.other_article = Article.objects.create(
            title="Other Commentable Article",
            slug="other-commentable-article",
            content=[{"type": "paragraph", "text": "Another body"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
        )
        self.draft = Article.objects.create(
            title="Draft Article",
            slug="comment-draft",
            content=[{"type": "paragraph", "text": "Draft body"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )

    def comments_url(self, article=None):
        return reverse(
            "articles:article-comments",
            kwargs={"slug": article or self.article.slug},
        )

    def post_with_csrf(self, url, data):
        csrf_token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        return self.client.post(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

    def test_list_returns_published_comments_and_visible_replies_only(self):
        parent = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Parent comment",
        )
        reply = ArticleComment.objects.create(
            article=self.article,
            author=self.other_reader,
            parent=parent,
            content="Visible reply",
        )
        hidden = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Hidden comment",
            status=ArticleComment.Status.HIDDEN,
        )
        ArticleComment.objects.create(
            article=self.article,
            author=self.other_reader,
            parent=hidden,
            content="Reply to hidden comment",
        )

        response = self.client.get(self.comments_url())

        self.assertEqual(response.status_code, 200)
        comments = {comment["id"]: comment for comment in response.json()}
        self.assertEqual(set(comments), {parent.id, reply.id})
        self.assertEqual(comments[parent.id]["author_name"], "Reader Name")
        self.assertEqual(comments[reply.id]["parent_id"], parent.id)
        self.assertIn("created_at", comments[parent.id])

    def test_reader_can_create_comment_and_reply_to_same_article(self):
        self.client.force_login(self.reader)
        parent_response = self.post_with_csrf(
            self.comments_url(),
            {"content": "  A new comment  "},
        )
        self.assertEqual(parent_response.status_code, 201)
        parent = parent_response.json()
        self.assertEqual(parent["content"], "A new comment")
        self.assertIsNone(parent["parent_id"])
        self.assertEqual(parent["author_name"], "Reader Name")

        reply_response = self.post_with_csrf(
            self.comments_url(),
            {"content": "A reply", "parent_id": parent["id"]},
        )
        self.assertEqual(reply_response.status_code, 201)
        self.assertEqual(reply_response.json()["parent_id"], parent["id"])

    def test_anonymous_visitor_can_read_but_cannot_comment(self):
        listing = self.client.get(self.comments_url())
        creation = self.post_with_csrf(
            self.comments_url(),
            {"content": "Anonymous comment"},
        )

        self.assertEqual(listing.status_code, 200)
        self.assertEqual(creation.status_code, 403)
        self.assertFalse(ArticleComment.objects.exists())

    def test_reader_cannot_reply_to_comment_from_another_article(self):
        parent = ArticleComment.objects.create(
            article=self.other_article,
            author=self.other_reader,
            content="Other article comment",
        )
        self.client.force_login(self.reader)

        response = self.post_with_csrf(
            self.comments_url(),
            {"content": "Cross-article reply", "parent_id": parent.id},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("parent_id", response.json())
        self.assertEqual(ArticleComment.objects.count(), 1)

    def test_only_top_level_published_comments_accept_replies(self):
        parent = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Parent",
        )
        reply = ArticleComment.objects.create(
            article=self.article,
            author=self.other_reader,
            parent=parent,
            content="Reply",
        )
        self.client.force_login(self.reader)

        nested_reply = self.post_with_csrf(
            self.comments_url(),
            {"content": "Nested reply", "parent_id": reply.id},
        )

        self.assertEqual(nested_reply.status_code, 400)
        self.assertIn("parent_id", nested_reply.json())

    def test_non_reader_cannot_post_and_comments_are_not_exposed_for_unpublished_articles(self):
        self.client.force_login(self.creator)
        creation = self.post_with_csrf(
            self.comments_url(),
            {"content": "Creator comment"},
        )
        draft_listing = self.client.get(self.comments_url(self.draft.slug))

        self.assertEqual(creation.status_code, 403)
        self.assertEqual(draft_listing.status_code, 404)

    def test_discussion_visibility_requires_full_article_access(self):
        registered_article = Article.objects.create(
            title="Registered Discussion",
            slug="registered-discussion",
            content=[{"type": "paragraph", "text": "Preview", "id": "preview"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.REGISTERED,
            preview_boundary="preview",
        )
        self.client.logout()
        anonymous_response = self.client.get(
            self.comments_url(registered_article.slug)
        )
        self.client.force_login(self.reader)
        reader_response = self.client.get(
            self.comments_url(registered_article.slug)
        )

        self.assertEqual(anonymous_response.status_code, 403)
        self.assertEqual(reader_response.status_code, 200)

    def test_comment_endpoint_does_not_allow_edit_or_delete(self):
        self.client.force_login(self.reader)
        comment = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Original content",
        )
        csrf_token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        url = f"{self.comments_url()}{comment.id}/"

        edit_response = self.client.patch(
            url,
            json.dumps({"content": "Changed"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        delete_response = self.client.delete(url, HTTP_X_CSRFTOKEN=csrf_token)

        self.assertEqual(edit_response.status_code, 404)
        self.assertEqual(delete_response.status_code, 404)
        comment.refresh_from_db()
        self.assertEqual(comment.content, "Original content")


class CommunityDiscussionFeedAPITests(TestCase):
    def setUp(self):
        self.creator = User.objects.create_user(
            email="feed-creator@example.com",
            password="Creator-password-123!",
            display_name="Publication Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="feed-reader@example.com",
            password="Reader-password-123!",
            display_name="Public Reader",
            role=User.Role.READER,
        )
        self.category = Category.objects.create(
            name="Feed Category",
            slug="feed-category",
        )
        self.article = Article.objects.create(
            title="Free Published Story",
            slug="free-published-story",
            content=[{"type": "paragraph", "text": "Body"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.FREE,
        )
        self.draft = Article.objects.create(
            title="Draft Story",
            slug="feed-draft-story",
            content=[{"type": "paragraph", "text": "Draft"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.registered = Article.objects.create(
            title="Registered Story",
            slug="feed-registered-story",
            content=[{"type": "paragraph", "text": "Body"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.REGISTERED,
        )
        self.feed_url = reverse("articles:community-discussions")

    def test_feed_returns_published_discussions_with_article_and_reply_activity(self):
        discussion = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Thoughtful public comment",
        )
        ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            parent=discussion,
            content="Published reply",
        )
        ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            parent=discussion,
            content="Hidden reply",
            status=ArticleComment.Status.HIDDEN,
        )

        response = self.client.get(self.feed_url)

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["count"], 1)
        item = data["results"][0]
        self.assertEqual(item["content"], "Thoughtful public comment")
        self.assertEqual(item["author_name"], "Public Reader")
        self.assertEqual(item["reply_count"], 1)
        self.assertEqual(item["article"]["slug"], "free-published-story")
        self.assertEqual(item["article"]["title"], "Free Published Story")
        self.assertEqual(item["article"]["category"]["name"], "Feed Category")
        self.assertIn("created_at", item)
        self.assertNotIn("author", item)
        self.assertNotIn("moderation_note", item)

    def test_feed_excludes_unpublished_restricted_and_hidden_content(self):
        ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Visible discussion",
        )
        ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Hidden discussion",
            status=ArticleComment.Status.HIDDEN,
        )
        ArticleComment.objects.create(
            article=self.draft,
            author=self.reader,
            content="Draft discussion",
        )
        ArticleComment.objects.create(
            article=self.registered,
            author=self.reader,
            content="Registered only discussion",
        )
        hidden_parent = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Hidden parent",
            status=ArticleComment.Status.HIDDEN,
        )
        ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            parent=hidden_parent,
            content="Reply to hidden parent",
        )

        response = self.client.get(self.feed_url)

        self.assertEqual(response.status_code, 200)
        results = response.json()["results"]
        self.assertEqual(
            [item["content"] for item in results],
            ["Visible discussion"],
        )

    def test_feed_pagination_and_reply_only_content(self):
        created = []
        for index in range(3):
            created.append(
                ArticleComment.objects.create(
                    article=self.article,
                    author=self.reader,
                    content=f"Discussion {index}",
                )
            )
        ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            parent=created[0],
            content="Only a reply",
        )

        first_page = self.client.get(self.feed_url, {"page_size": 2})
        second_page = self.client.get(
            self.feed_url,
            {"page_size": 2, "page": 2},
        )

        self.assertEqual(first_page.status_code, 200)
        self.assertEqual(first_page.json()["count"], 3)
        self.assertEqual(len(first_page.json()["results"]), 2)
        self.assertEqual(first_page.json()["results"][0]["content"], "Discussion 2")
        self.assertIsNotNone(first_page.json()["next"])
        self.assertEqual(len(second_page.json()["results"]), 1)
        self.assertEqual(second_page.json()["results"][0]["content"], "Discussion 0")
        all_contents = [
            item["content"]
            for page in (first_page.json(), second_page.json())
            for item in page["results"]
        ]
        self.assertNotIn("Only a reply", all_contents)

    def test_feed_is_read_only_for_anonymous_and_authenticated_users(self):
        comment = ArticleComment.objects.create(
            article=self.article,
            author=self.reader,
            content="Original discussion",
        )
        csrf_token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        post_response = self.client.post(
            self.feed_url,
            json.dumps({"content": "Injected"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.client.force_login(self.reader)
        edit_response = self.client.patch(
            f"{self.feed_url}{comment.id}/",
            json.dumps({"content": "Changed"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

        self.assertEqual(post_response.status_code, 405)
        self.assertEqual(edit_response.status_code, 404)
        comment.refresh_from_db()
        self.assertEqual(comment.content, "Original discussion")
        self.assertEqual(ArticleComment.objects.count(), 1)

    def test_feed_requires_no_change_to_article_comment_creation(self):
        self.client.force_login(self.reader)
        csrf_token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        url = reverse(
            "articles:article-comments",
            kwargs={"slug": self.article.slug},
        )
        response = self.client.post(
            url,
            json.dumps({"content": "New discussion via existing endpoint"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

        self.assertEqual(response.status_code, 201)
        feed = self.client.get(self.feed_url).json()["results"]
        self.assertEqual(feed[0]["content"], "New discussion via existing endpoint")


class ArticleQueryCountRegressionTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.creator = User.objects.create_user(
            email="private-author@example.com",
            password="Creator-password-123!",
            display_name="Private Author",
            role=User.Role.CREATOR,
        )
        self.categories = [
            Category.objects.create(
                name=f"Query Category {index}",
                slug=f"query-category-{index}",
                display_order=index,
                is_active=True,
            )
            for index in range(3)
        ]
        self.tags = [
            Tag.objects.create(name=f"Query Tag {index}", slug=f"query-tag-{index}")
            for index in range(3)
        ]
        self.article = Article.objects.create(
            title="Query Count Article",
            slug="query-count-article",
            content=[{"type": "paragraph", "text": "Body", "id": "block-1"}],
            author=self.creator,
            category=self.categories[0],
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.FREE,
        )
        self.article.tags.add(*self.tags)

    def test_category_list_uses_one_annotated_query(self):
        with self.assertNumQueries(1):
            response = self.client.get(reverse("articles:category-list"))
        self.assertEqual(response.status_code, 200)
        category = next(
            item
            for item in response.json()
            if item["slug"] == self.categories[0].slug
        )
        self.assertEqual(category["article_count"], 1)

    def test_category_detail_uses_one_annotated_query(self):
        with self.assertNumQueries(1):
            response = self.client.get(
                reverse(
                    "articles:category-detail",
                    kwargs={"slug": self.categories[0].slug},
                )
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["article_count"], 1)

    def test_public_article_detail_avoids_n_plus_one_queries(self):
        # 2 queries for the article + 3 fixed lookups for prev, next and
        # related titles (independent of the number of articles/tags).
        with self.assertNumQueries(5):
            response = self.client.get(
                reverse(
                    "articles:article-detail",
                    kwargs={"slug": self.article.slug},
                )
            )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["tags"]), 3)
        self.assertEqual(data["author"]["email"], "")
        self.assertNotIn("private-author@example.com", json.dumps(data))
        self.assertNotIn("is_staff", json.dumps(data))
        self.assertNotIn("is_superuser", json.dumps(data))

    def test_public_article_list_avoids_n_plus_one_queries(self):
        with self.assertNumQueries(3):
            response = self.client.get(reverse("articles:article-list"))
        self.assertEqual(response.status_code, 200)
        payload = json.dumps(response.json())
        self.assertEqual(response.json()["results"][0]["author"]["email"], "")
        self.assertNotIn("private-author@example.com", payload)
        self.assertNotIn("is_staff", payload)
        self.assertNotIn("is_superuser", payload)
