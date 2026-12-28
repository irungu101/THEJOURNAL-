"""Bump public cache versions whenever public content changes."""
from __future__ import annotations

from .public_cache import bump_public_cache_version


def connect_cache_invalidation_signals():
    from django.db.models.signals import post_delete, post_save

    from apps.articles.models import Article, Category, Tag
    from apps.events.models import Event, EventTicketOrder, TicketType
    from apps.memberships.models import MembershipPlan
    from apps.products.models import (
        Order,
        PickupPoint,
        Product,
        ProductImage,
        ProductVariant,
        ShopCategory,
        ShopSettings,
    )

    groups_by_model = {
        Article: ("articles", "categories"),
        Category: ("categories", "articles"),
        Tag: ("articles",),
        MembershipPlan: ("plans",),
        Event: ("events",),
        TicketType: ("events",),
        EventTicketOrder: ("events",),
        Product: ("shop",),
        ProductVariant: ("shop",),
        ProductImage: ("shop",),
        ShopCategory: ("shop",),
        ShopSettings: ("shop",),
        Order: ("shop",),
        PickupPoint: ("shop",),
    }

    def _bump(sender, **kwargs):
        if kwargs.get("raw"):
            return
        for group in groups_by_model.get(sender, ()):
            bump_public_cache_version(group)

    for index, model in enumerate(groups_by_model):
        for signal in (post_save, post_delete):
            signal.connect(
                _bump,
                sender=model,
                dispatch_uid=f"public-cache-invalidation-{index}-{signal}",
                weak=False,
            )
