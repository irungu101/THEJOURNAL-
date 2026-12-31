from django.db import transaction
from django.db.models import Count
from django.utils.text import slugify
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser
from apps.core.query_params import clean_search

from .models import Article, Category, Tag


def _unique_slug(model, name, instance=None, max_length=100):
    base = slugify(name)[:max_length] or "item"
    slug = base
    suffix = 2
    queryset = model.objects.all()
    if instance is not None and instance.pk:
        queryset = queryset.exclude(pk=instance.pk)
    while queryset.filter(slug=slug).exists():
        tail = f"-{suffix}"
        slug = f"{base[: max_length - len(tail)]}{tail}"
        suffix += 1
    return slug


def _error(detail):
    return Response({"detail": detail}, status=status.HTTP_400_BAD_REQUEST)


class StudioCategoryListView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        categories = Category.objects.annotate(article_count=Count("articles", distinct=True))
        search = clean_search(request, lower=True)
        if search:
            categories = categories.filter(name__icontains=search)
        return Response(
            {
                "count": categories.count(),
                "results": [
                    {
                        "id": category.pk,
                        "name": category.name,
                        "slug": category.slug,
                        "description": category.description,
                        "display_order": category.display_order,
                        "is_active": category.is_active,
                        "article_count": category.article_count,
                    }
                    for category in categories
                ],
            }
        )

    def post(self, request):
        name = str(request.data.get("name") or "").strip()
        if not name:
            return _error("Enter a category name.")
        if len(name) > 100:
            return _error("Keep the category name under 100 characters.")
        if Category.objects.filter(name__iexact=name).exists():
            return _error("A category with this name already exists.")
        description = str(request.data.get("description") or "").strip()[:500]
        try:
            display_order = int(request.data.get("display_order") or 0)
        except (TypeError, ValueError):
            return _error("Order must be a whole number.")
        if display_order < 0:
            return _error("Order must be 0 or more.")
        category = Category.objects.create(
            name=name,
            slug=_unique_slug(Category, name),
            description=description,
            display_order=display_order,
            is_active=bool(request.data.get("is_active", True)),
        )
        return Response(
            {
                "id": category.pk,
                "name": category.name,
                "slug": category.slug,
                "description": category.description,
                "display_order": category.display_order,
                "is_active": category.is_active,
                "article_count": 0,
            },
            status=status.HTTP_201_CREATED,
        )


class StudioCategoryDetailView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def _get(self, pk):
        return Category.objects.filter(pk=pk).first()

    def patch(self, request, pk):
        category = self._get(pk)
        if category is None:
            return Response({"detail": "Category not found."}, status=status.HTTP_404_NOT_FOUND)
        if "name" in request.data:
            name = str(request.data.get("name") or "").strip()
            if not name:
                return _error("Enter a category name.")
            if len(name) > 100:
                return _error("Keep the category name under 100 characters.")
            if Category.objects.filter(name__iexact=name).exclude(pk=category.pk).exists():
                return _error("A category with this name already exists.")
            category.name = name
        if "description" in request.data:
            category.description = str(request.data.get("description") or "").strip()[:500]
        if "is_active" in request.data:
            category.is_active = bool(request.data.get("is_active"))
        if "display_order" in request.data:
            try:
                order = int(request.data.get("display_order"))
            except (TypeError, ValueError):
                return _error("Order must be a whole number.")
            if order < 0:
                return _error("Order must be 0 or more.")
            category.display_order = order
        category.save()
        return Response(
            {
                "id": category.pk,
                "name": category.name,
                "slug": category.slug,
                "description": category.description,
                "display_order": category.display_order,
                "is_active": category.is_active,
                "article_count": category.articles.count(),
            }
        )

    def delete(self, request, pk):
        category = self._get(pk)
        if category is None:
            return Response({"detail": "Category not found."}, status=status.HTTP_404_NOT_FOUND)
        count = category.articles.count()
        if count:
            raw_target = request.data.get("move_to")
            try:
                target_id = int(raw_target)
            except (TypeError, ValueError):
                return _error("Choose where to move these articles before deleting this category.")
            if target_id == category.pk:
                return _error("Choose a different category for these articles.")
            target = Category.objects.filter(pk=target_id).first()
            if target is None:
                return _error("Choose an existing category for these articles.")
            with transaction.atomic():
                Article.objects.filter(category=category).update(category=target)
                category.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        category.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class StudioTagListView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        tags = Tag.objects.annotate(article_count=Count("articles", distinct=True))
        search = clean_search(request, lower=True)
        if search:
            tags = tags.filter(name__icontains=search)
        return Response(
            {
                "count": tags.count(),
                "results": [
                    {
                        "id": tag.pk,
                        "name": tag.name,
                        "slug": tag.slug,
                        "article_count": tag.article_count,
                    }
                    for tag in tags
                ],
            }
        )

    def post(self, request):
        name = str(request.data.get("name") or "").strip()
        if not name:
            return _error("Enter a tag name.")
        if len(name) > 50:
            return _error("Keep the tag name under 50 characters.")
        if Tag.objects.filter(name__iexact=name).exists():
            return _error("A tag with this name already exists.")
        tag = Tag.objects.create(name=name, slug=_unique_slug(Tag, name, max_length=50))
        return Response(
            {"id": tag.pk, "name": tag.name, "slug": tag.slug, "article_count": 0},
            status=status.HTTP_201_CREATED,
        )


class StudioTagDetailView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def _get(self, pk):
        return Tag.objects.filter(pk=pk).first()

    def patch(self, request, pk):
        tag = self._get(pk)
        if tag is None:
            return Response({"detail": "Tag not found."}, status=status.HTTP_404_NOT_FOUND)
        name = str(request.data.get("name") or "").strip()
        if not name:
            return _error("Enter a tag name.")
        if len(name) > 50:
            return _error("Keep the tag name under 50 characters.")
        if Tag.objects.filter(name__iexact=name).exclude(pk=tag.pk).exists():
            return _error("A tag with this name already exists.")
        tag.name = name
        tag.save(update_fields=("name",))
        return Response(
            {
                "id": tag.pk,
                "name": tag.name,
                "slug": tag.slug,
                "article_count": tag.articles.count(),
            }
        )

    def delete(self, request, pk):
        tag = self._get(pk)
        if tag is None:
            return Response({"detail": "Tag not found."}, status=status.HTTP_404_NOT_FOUND)
        if tag.articles.exists():
            return _error("Merge this tag into another tag before deleting it.")
        tag.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class StudioTagMergeView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, pk):
        source = Tag.objects.filter(pk=pk).first()
        if source is None:
            return Response({"detail": "Tag not found."}, status=status.HTTP_404_NOT_FOUND)
        raw_target = request.data.get("target") or request.data.get("target_id")
        try:
            target_id = int(raw_target)
        except (TypeError, ValueError):
            return _error("Choose the tag to merge into.")
        if target_id == source.pk:
            return _error("Choose a different tag to merge into.")
        target = Tag.objects.filter(pk=target_id).first()
        if target is None:
            return _error("Choose an existing tag to merge into.")
        through = Article.tags.through
        with transaction.atomic():
            article_ids = list(
                through.objects.filter(tag=source).values_list("article_id", flat=True).distinct()
            )
            already = set(
                through.objects.filter(tag=target, article_id__in=article_ids).values_list(
                    "article_id", flat=True
                )
            )
            new_rows = [
                through(article_id=article_id, tag_id=target.pk)
                for article_id in article_ids
                if article_id not in already
            ]
            if new_rows:
                through.objects.bulk_create(new_rows, ignore_conflicts=True)
            through.objects.filter(tag=source).delete()
            source.delete()
        return Response(
            {
                "merged_into": target.pk,
                "moved_articles": len(article_ids),
                "article_count": target.articles.count(),
            }
        )
