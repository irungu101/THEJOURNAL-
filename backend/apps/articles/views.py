import logging
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db.models import Case, Count, F, Q, Value, When
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView, ListCreateAPIView, RetrieveAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Article, ArticleComment, ArticleDailyView, Bookmark, Category, Tag
from .permissions import (
    CanAccessArticleContent,
    CanAccessArticleDiscussion,
    IsArticleAuthorOrAdmin,
    IsCreatorOrAdmin,
    IsReaderOrReadOnly,
)
from .serializers import (
    ArticleCreateSerializer,
    ArticleCommentSerializer,
    BookmarkSerializer,
    CommunityDiscussionSerializer,
    ArticleDetailSerializer,
    ArticleListSerializer,
    ArticleManageDetailSerializer,
    ArticleManageListSerializer,
    ArticleUpdateSerializer,
    CategorySerializer,
    TagSerializer,
)
from apps.accounts.permissions import is_publication_manager
from apps.core.public_cache import PublicCacheListMixin, PublicCacheRetrieveMixin
from apps.core.query_params import clean_search


logger = logging.getLogger(__name__)
BOT_USER_AGENT_PARTS = (
    "bot",
    "crawler",
    "spider",
    "slurp",
    "bingpreview",
    "curl/",
    "wget/",
    "python-requests",
    "headless",
    "uptime",
    "monitor",
)


def _record_daily_view(request, article):
    """Count one view per browser per article per Nairobi day. Never blocks."""
    try:
        if request.method != "GET":
            return None
        user_agent = (request.META.get("HTTP_USER_AGENT") or "").strip().lower()
        if not user_agent or any(part in user_agent for part in BOT_USER_AGENT_PARTS):
            return None
        user = request.user
        if user.is_authenticated and (
            is_publication_manager(user) or getattr(user, "role", "") != "READER"
        ):
            return None
        if not article.published_at or article.published_at > timezone.now():
            return None
        cookie_name = f"jv_{article.pk}"
        if request.COOKIES.get(cookie_name):
            return None
        today = timezone.localdate(timezone=ZoneInfo("Africa/Nairobi"))
        row, _ = ArticleDailyView.objects.get_or_create(
            article=article, date=today, defaults={"view_count": 0}
        )
        ArticleDailyView.objects.filter(pk=row.pk).update(
            view_count=F("view_count") + 1
        )
        return cookie_name
    except Exception:
        logger.exception("daily_view_record_failed article=%s", getattr(article, "pk", None))
        return None


class StandardResultsSetPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 50


class CategoryListView(PublicCacheListMixin, ListAPIView):
    serializer_class = CategorySerializer
    permission_classes = [AllowAny]
    pagination_class = None
    public_cache_group = "categories"

    def get_queryset(self):
        return Category.objects.filter(is_active=True).annotate(
            public_article_count=Count(
                "articles",
                filter=Q(
                    articles__status=Article.Status.PUBLISHED,
                    articles__published_at__lte=timezone.now(),
                )
                | Q(
                    articles__status=Article.Status.SCHEDULED,
                    articles__scheduled_at__lte=timezone.now(),
                ),
                distinct=True,
            )
        )


class CategoryDetailView(PublicCacheRetrieveMixin, RetrieveAPIView):
    serializer_class = CategorySerializer
    permission_classes = [AllowAny]
    lookup_field = "slug"
    lookup_url_kwarg = "slug"
    public_cache_group = "categories"

    def get_queryset(self):
        return Category.objects.filter(is_active=True).annotate(
            public_article_count=Count(
                "articles",
                filter=Q(
                    articles__status=Article.Status.PUBLISHED,
                    articles__published_at__lte=timezone.now(),
                )
                | Q(
                    articles__status=Article.Status.SCHEDULED,
                    articles__scheduled_at__lte=timezone.now(),
                ),
                distinct=True,
            )
        )


class ArticleListView(PublicCacheListMixin, ListAPIView):
    serializer_class = ArticleListSerializer
    permission_classes = [AllowAny]
    pagination_class = StandardResultsSetPagination
    # List only. Article bodies stay uncached: detail is per-reader.
    public_cache_group = "articles"

    def get_queryset(self):
        queryset = Article.objects.publicly_accessible()

        category_slug = self.request.query_params.get("category")
        if category_slug:
            queryset = queryset.filter(category__slug=category_slug)

        access = (self.request.query_params.get("access") or "").strip().lower()
        if access == "paid":
            queryset = queryset.exclude(access_type=Article.AccessType.FREE)
        elif access == "free":
            queryset = queryset.filter(access_type=Article.AccessType.FREE)
        elif access:
            raise serializers.ValidationError({"access": "Choose free or paid."})

        featured = self.request.query_params.get("featured", "").strip().lower()
        if featured:
            if featured in ("true", "1"):
                queryset = queryset.filter(is_featured=True)
            elif featured in ("false", "0"):
                queryset = queryset.filter(is_featured=False)
            else:
                raise serializers.ValidationError(
                    {"featured": "Choose true or false."}
                )

        tag_slug = self.request.query_params.get("tag")
        if tag_slug:
            queryset = queryset.filter(tags__slug=tag_slug)

        search = clean_search(self.request)
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(subtitle__icontains=search)
                | (Q(access_type=Article.AccessType.FREE) & Q(content__icontains=search))
            )
            # Rank title matches first, then subtitle, then tag, then body.
            queryset = queryset.annotate(
                search_rank=Case(
                    When(title__icontains=search, then=Value(0)),
                    When(subtitle__icontains=search, then=Value(1)),
                    When(tags__name__icontains=search, then=Value(2)),
                    default=Value(3),
                )
            )

        if search:
            queryset = queryset.order_by("search_rank", "-published_at")
        else:
            ordering = self.request.query_params.get("ordering", "-published_at")
            valid_orderings = ["-published_at", "published_at", "-created_at", "created_at", "title"]
            if ordering in valid_orderings:
                queryset = queryset.order_by(ordering)

        return queryset.select_related("author", "category").prefetch_related("tags")


class ArticleDetailView(RetrieveAPIView):
    serializer_class = ArticleDetailSerializer
    permission_classes = [CanAccessArticleContent]
    lookup_field = "slug"
    lookup_url_kwarg = "slug"

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        cookie_name = _record_daily_view(request, instance)
        user = request.user
        if user.is_authenticated:
            from apps.memberships.studio_views import lazy_reconcile_reader_payments

            lazy_reconcile_reader_payments(user)
        if (
            user.is_authenticated
            and getattr(instance, "access_type", None) != Article.AccessType.FREE
        ):
            from django.core.cache import cache

            hour_bucket = timezone.now().replace(
                minute=0, second=0, microsecond=0
            ).timestamp()
            cache_key = f"paid_article_fetch:{user.pk}:{int(hour_bucket)}"
            count = cache.get(cache_key, 0)
            if count >= 60:
                return Response(
                    {"detail": "You are reading too quickly. Please slow down."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            cache.set(cache_key, count + 1, timeout=3600)
        serializer = self.get_serializer(instance)
        response = Response(serializer.data)
        if cookie_name:
            response.set_cookie(
                cookie_name,
                "1",
                max_age=86400,
                httponly=True,
                samesite="Lax",
                secure=getattr(settings, "SESSION_COOKIE_SECURE", False),
            )
        return response

    def get_queryset(self):
        user = self.request.user if self.request.user.is_authenticated else None
        if user and is_publication_manager(user):
            queryset = Article.objects.for_creator(user)
        elif user is not None:
            # Archived articles stay readable for readers who bought them.
            now = timezone.now()
            queryset = Article.objects.filter(
                Q(status=Article.Status.PUBLISHED, published_at__lte=now)
                | Q(
                    status=Article.Status.SCHEDULED,
                    scheduled_at__isnull=False,
                    scheduled_at__lte=now,
                )
                | Q(
                    purchases__reader=user,
                    purchases__status="SUCCESSFUL",
                )
            ).distinct()
        else:
            queryset = Article.objects.publicly_accessible()
        return queryset.select_related(
            "author",
            "category",
            "required_membership_plan",
        ).prefetch_related("tags")


class ArticleCommentListCreateView(ListCreateAPIView):
    serializer_class = ArticleCommentSerializer
    permission_classes = (IsReaderOrReadOnly, CanAccessArticleDiscussion)
    pagination_class = None

    def get_article(self):
        if not hasattr(self, "_article"):
            self._article = get_object_or_404(
                Article.objects.publicly_accessible(),
                slug=self.kwargs["slug"],
            )
            self.check_object_permissions(self.request, self._article)
        return self._article

    def get_queryset(self):
        article = self.get_article()
        return (
            ArticleComment.objects.filter(
                article=article,
                status=ArticleComment.Status.PUBLISHED,
            )
            .filter(
                Q(parent__isnull=True)
                | Q(
                    parent__article=article,
                    parent__status=ArticleComment.Status.PUBLISHED,
                )
            )
            .select_related("author", "parent")
            .order_by("-created_at", "-pk")
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["article"] = self.get_article()
        return context

    def perform_create(self, serializer):
        article = self.get_article()
        serializer.save(
            article=article,
            author=self.request.user,
            author_name=self.request.user.display_name or "Reader",
            status=ArticleComment.Status.PUBLISHED,
        )


class CommunityDiscussionListView(ListAPIView):
    serializer_class = CommunityDiscussionSerializer
    permission_classes = [AllowAny]
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        return (
            ArticleComment.objects.filter(
                status=ArticleComment.Status.PUBLISHED,
                parent__isnull=True,
                article__access_type=Article.AccessType.FREE,
            )
            .filter(
                Q(
                    article__status=Article.Status.PUBLISHED,
                    article__published_at__lte=timezone.now(),
                )
                | Q(
                    article__status=Article.Status.SCHEDULED,
                    article__scheduled_at__lte=timezone.now(),
                )
            )
            .annotate(
                reply_count=Count(
                    "replies",
                    filter=Q(replies__status=ArticleComment.Status.PUBLISHED),
                    distinct=True,
                )
            )
            .select_related("article", "article__category", "author")
            .order_by("-created_at", "-pk")
        )


class BookmarkListCreateView(ListCreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = BookmarkSerializer
    pagination_class = None

    def get_queryset(self):
        return Bookmark.objects.filter(user=self.request.user).select_related(
            "article", "article__author", "article__category"
        ).prefetch_related("article__tags")

    def create(self, request, *args, **kwargs):
        slug = (request.data.get("slug") or request.data.get("article_slug") or "").strip()
        if not slug:
            return Response({"detail": "Article slug is required."}, status=status.HTTP_400_BAD_REQUEST)
        article = get_object_or_404(Article.objects.publicly_accessible(), slug=slug)
        bookmark, _ = Bookmark.objects.get_or_create(user=request.user, article=article)
        serializer = self.get_serializer(bookmark)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class BookmarkDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, slug):
        deleted, _ = Bookmark.objects.filter(
            user=request.user, article__slug=slug
        ).delete()
        if not deleted:
            return Response({"detail": "Bookmark not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TagListView(ListAPIView):
    serializer_class = TagSerializer
    permission_classes = [AllowAny]
    pagination_class = None

    def get_queryset(self):
        return Tag.objects.all()


class CreatorArticleListCreateView(APIView):
    permission_classes = [IsCreatorOrAdmin]

    def get(self, request):
        queryset = Article.objects.for_creator(request.user)

        search = clean_search(request)
        if search:
            queryset = queryset.filter(title__icontains=search)

        status_filter = request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        category_slug = request.query_params.get("category")
        if category_slug:
            queryset = queryset.filter(category__slug=category_slug)

        ordering = request.query_params.get("ordering", "-updated_at")
        valid_orderings = ["-updated_at", "updated_at", "-created_at", "created_at", "-published_at", "title"]
        if ordering in valid_orderings:
            queryset = queryset.order_by(ordering)

        queryset = queryset.select_related("category").prefetch_related("tags")
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = ArticleManageListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = ArticleCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        article = serializer.save()
        response_serializer = ArticleManageDetailSerializer(
            article,
            context={"request": request},
        )
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)


class CreatorArticleDetailView(APIView):
    permission_classes = [IsCreatorOrAdmin, IsArticleAuthorOrAdmin]

    def get_object(self, pk):
        try:
            return (
                Article.objects.for_creator(self.request.user)
                .select_related("author", "category", "required_membership_plan")
                .prefetch_related("tags")
                .get(pk=pk)
            )
        except Article.DoesNotExist:
            return None

    def get(self, request, pk):
        article = self.get_object(pk)
        if not article:
            return Response(
                {"detail": "Article not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        serializer = ArticleManageDetailSerializer(
            article,
            context={"request": request},
        )
        return Response(serializer.data)

    def patch(self, request, pk):
        article = self.get_object(pk)
        if not article:
            return Response(
                {"detail": "Article not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        serializer = ArticleUpdateSerializer(
            article,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        article = serializer.save()
        response_serializer = ArticleManageDetailSerializer(
            article,
            context={"request": request},
        )
        return Response(response_serializer.data)

    def delete(self, request, pk):
        article = self.get_object(pk)
        if not article:
            return Response(
                {"detail": "Article not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if article.purchases.exists():
            # Never hard-delete an article that readers paid for. Archive it so
            # purchase history and buyer access remain intact.
            article.status = Article.Status.ARCHIVED
            article.published_at = None
            article.save(update_fields=("status", "published_at", "updated_at"))
            return Response(
                {"status": "archived", "detail": "This article has buyers, so it was archived instead of deleted."},
                status=status.HTTP_200_OK,
            )
        article.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)