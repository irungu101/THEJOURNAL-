from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.articles.models import Article, Category


class PublishScheduledArticlesCommandTests(TestCase):
    def setUp(self):
        self.creator = User.objects.create_user(
            email="scheduled-creator@example.com",
            password="Creator-password-123!",
            display_name="Scheduled Creator",
            role=User.Role.CREATOR,
        )
        self.category = Category.objects.create(
            name="Scheduled Category",
            slug="scheduled-category",
        )

    def test_command_publishes_due_articles_and_leaves_future_articles_scheduled(self):
        due_article = Article.objects.create(
            title="Due Article",
            content=[{"type": "paragraph", "text": "Due content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.SCHEDULED,
            scheduled_at=timezone.now() - timedelta(minutes=1),
        )
        future_article = Article.objects.create(
            title="Future Article",
            content=[{"type": "paragraph", "text": "Future content"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.SCHEDULED,
            scheduled_at=timezone.now() + timedelta(days=1),
        )
        output = StringIO()

        call_command("publish_scheduled_articles", stdout=output)

        due_article.refresh_from_db()
        future_article.refresh_from_db()
        self.assertEqual(due_article.status, Article.Status.PUBLISHED)
        self.assertIsNotNone(due_article.published_at)
        self.assertEqual(future_article.status, Article.Status.SCHEDULED)
        self.assertIn("Published 1 scheduled article(s).", output.getvalue())
