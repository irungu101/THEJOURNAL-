from django.urls import path

from .views import (
    ArticleDetailView,
    ArticleListView,
    BookmarkDeleteView,
    BookmarkListCreateView,
    ArticleCommentListCreateView,
    CommunityDiscussionListView,
    CategoryDetailView,
    CategoryListView,
    CreatorArticleDetailView,
    CreatorArticleListCreateView,
    TagListView,
)

app_name = "articles"

urlpatterns = [
    path("categories/", CategoryListView.as_view(), name="category-list"),
    path("categories/<slug:slug>/", CategoryDetailView.as_view(), name="category-detail"),
    path("tags/", TagListView.as_view(), name="tag-list"),
    path("bookmarks/", BookmarkListCreateView.as_view(), name="bookmark-list-create"),
    path("bookmarks/<slug:slug>/", BookmarkDeleteView.as_view(), name="bookmark-delete"),
    path(
        "community/discussions/",
        CommunityDiscussionListView.as_view(),
        name="community-discussions",
    ),
    path("articles/", ArticleListView.as_view(), name="article-list"),
    path("articles/<slug:slug>/", ArticleDetailView.as_view(), name="article-detail"),
    path(
        "articles/<slug:slug>/comments/",
        ArticleCommentListCreateView.as_view(),
        name="article-comments",
    ),
    path("creator/articles/", CreatorArticleListCreateView.as_view(), name="creator-article-list-create"),
    path("creator/articles/<int:pk>/", CreatorArticleDetailView.as_view(), name="creator-article-detail"),
]