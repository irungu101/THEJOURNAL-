from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.articles.models import Article


class Command(BaseCommand):
    help = "Publish articles whose scheduled publication time has arrived."

    def handle(self, *args, **options):
        now = timezone.now()
        with transaction.atomic():
            due_article_ids = list(
                Article.objects.select_for_update()
                .filter(
                    status=Article.Status.SCHEDULED,
                    scheduled_at__isnull=False,
                    scheduled_at__lte=now,
                )
                .values_list("pk", flat=True)
            )
            published_count = Article.objects.filter(
                pk__in=due_article_ids,
                status=Article.Status.SCHEDULED,
                scheduled_at__lte=now,
            ).update(
                status=Article.Status.PUBLISHED,
                published_at=now,
                updated_at=now,
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Published {published_count} scheduled article(s)."
            )
        )
