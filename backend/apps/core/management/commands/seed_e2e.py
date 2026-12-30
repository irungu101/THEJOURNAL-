"""Fill a LOCAL SQLite database with deterministic data for browser tests.

This command NEVER touches Postgres or Supabase. It refuses to run unless the
active database is SQLite or the test settings module is in use.
"""
import os
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.utils import timezone

E2E_PASSWORD = "E2e-passw0rd!23"


def _set_optional(instance, **values):
    """Set only the fields that exist on this model (keeps seed forward-compatible)."""
    model_fields = {field.name for field in instance._meta.get_fields()}
    changed = []
    for name, value in values.items():
        if name in model_fields:
            setattr(instance, name, value)
            changed.append(name)
    if changed:
        instance.save(update_fields=changed)
    return instance


class Command(BaseCommand):
    help = "Seed a local SQLite database with data for Playwright browser tests."

    def add_arguments(self, parser):
        parser.add_argument(
            "--yes",
            action="store_true",
            help="Skip the interactive reminder (kept for scripted runs).",
        )

    def handle(self, *args, **options):
        settings_module = os.environ.get("DJANGO_SETTINGS_MODULE", "")
        if connection.vendor != "sqlite" and settings_module != "config.test_settings":
            raise CommandError(
                "seed_e2e refuses to run against a non-SQLite database. "
                "Use the local SQLite settings only."
            )

        from apps.accounts.models import PublicationManager, User
        from apps.articles.models import Article, Category
        from apps.community.models import (
            CommunityChannel,
            CommunityMembershipState,
            CommunityMessage,
        )
        from apps.community.views import ensure_channels
        from apps.core.models import SiteSettings
        from apps.core.verification import ensure_receipt_code
        from apps.events.models import Event, EventTicketOrder, TicketType
        from apps.events.services import issue_tickets
        from apps.memberships.models import (
            ArticlePurchase,
            Membership,
            MembershipPlan,
            PaymentTransaction,
        )
        from apps.products.models import (
            DeliveryArea,
            Order,
            OrderItem,
            PickupPoint,
            Product,
            ShopSettings,
        )

        now = timezone.now()

        def ensure_user(email, username, display_name, role, **extra):
            user = User.objects.filter(email=email).first()
            if user is None:
                user = User(email=email)
            user.username = username
            user.display_name = display_name
            user.role = role
            user.needs_username_confirmation = False
            user.terms_accepted_at = user.terms_accepted_at or now
            for key, value in extra.items():
                setattr(user, key, value)
            user.set_password(E2E_PASSWORD)
            user.save()
            return user

        owner = ensure_user(
            "owner@e2e.test", "owner_e2e", "Njeri Kimani", User.Role.CREATOR
        )
        PublicationManager.objects.update_or_create(
            user=owner,
            defaults={"is_primary_owner": True, "is_active": True},
        )
        staff = ensure_user(
            "staff@e2e.test", "staff_e2e", "Sam Moderator", User.Role.CREATOR
        )
        PublicationManager.objects.update_or_create(
            user=staff,
            defaults={
                "is_primary_owner": False,
                "is_active": True,
                "can_moderate_community": True,
                "granted_by": owner,
            },
        )
        reader = ensure_user(
            "reader@e2e.test", "reader_e2e", "Amina Njeri", User.Role.READER
        )
        member = ensure_user(
            "member@e2e.test", "member_e2e", "Maya Wanjiku", User.Role.READER
        )
        banned = ensure_user(
            "banned@e2e.test",
            "banned_e2e",
            "Banned Reader",
            User.Role.READER,
            banned_at=now - timedelta(days=1),
            banned_reason="Repeated spam in the community.",
            banned_by=owner,
        )

        SiteSettings.load()
        site = SiteSettings.load()
        site.site_name = "The Journal"
        site.tagline = "A space for the in-between"
        site.events_enabled = True
        site.shop_enabled = True
        site.usd_display_enabled = True
        site.save()

        # --- Articles and categories ---
        culture, _ = Category.objects.get_or_create(
            slug="culture", defaults={"name": "Culture", "display_order": 1}
        )
        ideas, _ = Category.objects.get_or_create(
            slug="ideas", defaults={"name": "Ideas", "display_order": 2}
        )
        travel, _ = Category.objects.get_or_create(
            slug="travel", defaults={"name": "Travel", "display_order": 3}
        )
        article_defs = [
            ("Notes from a Quiet Sunday", "notes-from-a-quiet-sunday", culture, "FREE", None),
            ("The Art of Slow Reading", "the-art-of-slow-reading", ideas, "FREE", None),
            ("Small Towns, Long Roads", "small-towns-long-roads", travel, "FREE", None),
            ("What the Garden Taught Me", "what-the-garden-taught-me", culture, "FREE", None),
            ("Inside the Editorial Desk", "inside-the-editorial-desk", ideas, "ONE_TIME_PURCHASE", Decimal("150")),
            ("Letters from the Coast", "letters-from-the-coast", travel, "ONE_TIME_PURCHASE", Decimal("200")),
        ]
        articles = []
        for index, (title, slug, category, access_type, price) in enumerate(article_defs):
            article, _ = Article.objects.update_or_create(
                slug=slug,
                defaults={
                    "title": title,
                    "subtitle": f"A short subtitle for {title.lower()}.",
                    "author": owner,
                    "category": category,
                    "content": [
                        {"id": "p1", "type": "paragraph", "text": f"Opening paragraph for {title}."},
                        {"id": "p2", "type": "paragraph", "text": "A second paragraph with more detail for readers."},
                        {"id": "p3", "type": "paragraph", "text": "Closing thoughts from The Journal."},
                    ],
                    "status": Article.Status.PUBLISHED,
                    "access_type": access_type,
                    "price": price,
                    "currency": "KES",
                    "is_featured": index == 0,
                    "published_at": now - timedelta(days=index + 1),
                    "reading_time_minutes": 4,
                },
            )
            articles.append(article)
        paid_articles = [a for a in articles if a.access_type == "ONE_TIME_PURCHASE"]

        # --- Membership pass for the member ---
        plan, _ = MembershipPlan.objects.get_or_create(
            slug="e2e-monthly",
            defaults={
                "name": "Monthly Pass",
                "description": "Unlimited reading and community for 30 days.",
                "price": Decimal("500"),
                "currency": "KES",
                "duration_days": 30,
                "billing_interval": MembershipPlan.BillingInterval.MONTHLY,
                "is_active": True,
            },
        )
        membership, _ = Membership.objects.update_or_create(
            paystack_reference="E2E-MEMBER-PASS-1",
            defaults={
                "reader": member,
                "plan": plan,
                "plan_name": plan.name,
                "price_paid": Decimal("500"),
                "duration_days": 30,
                "status": Membership.Status.ACTIVE,
                "start_date": now - timedelta(days=5),
                "period_start": now - timedelta(days=5),
                "period_end": now + timedelta(days=25),
            },
        )
        if membership.period_end and membership.period_end <= now:
            membership.period_start = now
            membership.period_end = now + timedelta(days=30)
            membership.status = Membership.Status.ACTIVE
            membership.save()

        # Member unlocked one paid article directly.
        purchase, _ = ArticlePurchase.objects.update_or_create(
            transaction_reference="E2E-ARTICLE-UNLOCK-1",
            defaults={
                "reader": member,
                "article": paid_articles[0],
                "amount": paid_articles[0].price or Decimal("150"),
                "currency": "KES",
                "status": ArticlePurchase.Status.SUCCESSFUL,
                "purchased_at": now - timedelta(days=2),
            },
        )
        purchase_payment, _ = PaymentTransaction.objects.update_or_create(
            internal_reference="E2E-PAY-ARTICLE-1",
            defaults={
                "reader": member,
                "amount": purchase.amount,
                "currency": "KES",
                "transaction_type": PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                "status": PaymentTransaction.Status.SUCCESSFUL,
                "related_purchase": purchase,
                "related_article": paid_articles[0],
                "confirmed_at": now - timedelta(days=2),
            },
        )
        ensure_receipt_code(purchase_payment)

        # --- Shop settings, pickup points, delivery areas ---
        shop_settings, _ = ShopSettings.objects.update_or_create(
            pk=1,
            defaults={
                "collection_address": "Kenyatta Avenue, Nairobi",
                "collection_hours": "Mon to Fri, 9am to 5pm",
                "instructions": "Bring your pickup pass or order number.",
                "confirmation_time_message": "within 1 to 2 hours",
                "delivery_enabled": True,
                "delivery_fee": Decimal("200"),
                "low_stock_threshold": 3,
            },
        )
        westlands, _ = PickupPoint.objects.update_or_create(
            name="Westlands",
            defaults={
                "address": "Westlands Market, Waiyaki Way, Nairobi",
                "hours": "Mon to Sat, 9am to 6pm",
                "notes": "Ask at the counter with your pickup pass.",
                "is_active": True,
                "display_order": 1,
            },
        )
        cbd, _ = PickupPoint.objects.update_or_create(
            name="CBD",
            defaults={
                "address": "Kenyatta Avenue, Nairobi",
                "hours": "Mon to Fri, 8am to 5pm",
                "notes": "Ground floor reception.",
                "is_active": True,
                "display_order": 2,
            },
        )
        _set_optional(westlands, phone="0711000001", map_url="https://maps.google.com/?q=Westlands+Nairobi")
        _set_optional(cbd, phone="0711000002", map_url="https://maps.google.com/?q=Kenyatta+Avenue+Nairobi")

        area_defs = [
            ("Westlands", Decimal("200"), "1 to 2 days"),
            ("Kilimani", Decimal("250"), "1 to 2 days"),
            ("CBD", Decimal("150"), "Same day or next day"),
        ]
        areas = []
        for order_index, (name, fee, estimate) in enumerate(area_defs, start=1):
            area, _ = DeliveryArea.objects.update_or_create(
                name=name,
                defaults={"fee": fee, "is_active": True, "display_order": order_index},
            )
            _set_optional(area, estimate=estimate)
            areas.append(area)

        tote, _ = Product.objects.update_or_create(
            slug="journal-tote",
            defaults={
                "name": "Journal Tote",
                "short_description": "Heavy cotton tote for books and market days.",
                "full_description": "A sturdy ivory tote with the Journal wordmark.",
                "product_type": Product.ProductType.PHYSICAL,
                "price": Decimal("1500"),
                "currency": "KES",
                "stock_quantity": 12,
                "availability": Product.Availability.AVAILABLE,
                "status": Product.Status.PUBLISHED,
                "is_featured": True,
                "published_at": now - timedelta(days=3),
            },
        )
        tote.pickup_points.set([westlands, cbd])
        _set_optional(tote, allows_pickup=True, allows_delivery=False)

        notebook, _ = Product.objects.update_or_create(
            slug="journal-notebook",
            defaults={
                "name": "Journal Notebook",
                "short_description": "Linen-bound notebook with cream pages.",
                "full_description": "A5 notebook made for morning pages and field notes.",
                "product_type": Product.ProductType.PHYSICAL,
                "price": Decimal("800"),
                "currency": "KES",
                "stock_quantity": 4,
                "availability": Product.Availability.AVAILABLE,
                "status": Product.Status.PUBLISHED,
                "is_featured": False,
                "published_at": now - timedelta(days=2),
            },
        )
        notebook.pickup_points.set([westlands, cbd])
        _set_optional(notebook, allows_pickup=True, allows_delivery=True)

        # --- Paid pickup order ---
        pickup_order, _ = Order.objects.update_or_create(
            order_number="JNL-E2E-0001",
            defaults={
                "reader": member,
                "status": Order.Status.PAID,
                "fulfilment_method": Order.FulfilmentMethod.COLLECTION,
                "customer_name": "Maya Wanjiku",
                "phone": "0712345678",
                "email": member.email,
                "note": "Please pack in a paper bag.",
                "pickup_point_name": westlands.name,
                "pickup_point_address": westlands.address,
                "pickup_point_hours": westlands.hours,
                "subtotal": Decimal("1500"),
                "delivery_fee": Decimal("0"),
                "total": Decimal("1500"),
                "currency": "KES",
                "payment_reference": "E2E-ORD-PICKUP-1",
                "collection_code": "E2EPICKUP000000000001",
                "paid_at": now - timedelta(hours=3),
            },
        )
        OrderItem.objects.update_or_create(
            order=pickup_order,
            product=tote,
            defaults={
                "product_name": tote.name,
                "unit_price": Decimal("1500"),
                "quantity": 1,
                "line_total": Decimal("1500"),
            },
        )
        pickup_payment, _ = PaymentTransaction.objects.update_or_create(
            internal_reference="E2E-PAY-ORDER-PICKUP-1",
            defaults={
                "reader": member,
                "amount": pickup_order.total,
                "currency": "KES",
                "transaction_type": PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
                "status": PaymentTransaction.Status.SUCCESSFUL,
                "related_shop_order": pickup_order,
                "confirmed_at": now - timedelta(hours=3),
            },
        )
        ensure_receipt_code(pickup_payment)

        # --- Paid delivery order ---
        delivery_order, _ = Order.objects.update_or_create(
            order_number="JNL-E2E-0002",
            defaults={
                "reader": member,
                "status": Order.Status.PAID,
                "fulfilment_method": Order.FulfilmentMethod.DELIVERY,
                "customer_name": "Maya Wanjiku",
                "phone": "0712345678",
                "email": member.email,
                "note": "Call on arrival at the gate.",
                "delivery_address": "12 Argwings Kodhek Road",
                "delivery_city": "Nairobi",
                "delivery_region": "Nairobi",
                "delivery_area_name": "Kilimani",
                "delivery_area_fee": Decimal("250"),
                "subtotal": Decimal("800"),
                "delivery_fee": Decimal("250"),
                "total": Decimal("1050"),
                "currency": "KES",
                "payment_reference": "E2E-ORD-DELIVERY-1",
                "collection_code": "E2EDELIVERY0000000001",
                "paid_at": now - timedelta(hours=1),
            },
        )
        OrderItem.objects.update_or_create(
            order=delivery_order,
            product=notebook,
            defaults={
                "product_name": notebook.name,
                "unit_price": Decimal("800"),
                "quantity": 1,
                "line_total": Decimal("800"),
            },
        )
        delivery_payment, _ = PaymentTransaction.objects.update_or_create(
            internal_reference="E2E-PAY-ORDER-DELIVERY-1",
            defaults={
                "reader": member,
                "amount": delivery_order.total,
                "currency": "KES",
                "transaction_type": PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
                "status": PaymentTransaction.Status.SUCCESSFUL,
                "related_shop_order": delivery_order,
                "confirmed_at": now - timedelta(hours=1),
            },
        )
        ensure_receipt_code(delivery_payment)

        # --- Event with two ticket types and sold tickets ---
        # Never move an existing event: Event.clean blocks start-time changes
        # once tickets are sold, which keeps seed_e2e safe to run twice.
        event = Event.objects.filter(slug="an-evening-of-letters").first()
        if event is None:
            event = Event.objects.create(
                slug="an-evening-of-letters",
                title="An Evening of Letters",
                description="Readings, music and warm drinks in the garden.",
                venue="Alliance Française Garden, Nairobi",
                location="Nairobi",
                delivery_mode=Event.DeliveryMode.IN_PERSON,
                # Starts 6 hours from seed time so event check-in (which opens
                # 12 hours before the start) is open for the browser journey.
                start_at=now + timedelta(hours=6),
                end_at=now + timedelta(hours=8),
                timezone="Africa/Nairobi",
                status=Event.Status.PUBLISHED,
                published_at=now - timedelta(days=1),
            )
        standard, _ = TicketType.objects.update_or_create(
            event=event,
            name="Standard",
            defaults={
                "price": Decimal("500"),
                "currency": "KES",
                "quantity_available": 50,
                "is_active": True,
            },
        )
        supporter, _ = TicketType.objects.update_or_create(
            event=event,
            name="Supporter",
            defaults={
                "price": Decimal("1500"),
                "currency": "KES",
                "quantity_available": 10,
                "is_active": True,
            },
        )
        ticket_order, _ = EventTicketOrder.objects.update_or_create(
            transaction_reference="E2E-TICKET-1",
            defaults={
                "reader": member,
                "event": event,
                "ticket_type": standard,
                "event_title": event.title,
                "ticket_type_name": standard.name,
                "quantity": 2,
                "unit_price": standard.price,
                "amount": standard.price * 2,
                "currency": "KES",
                "status": EventTicketOrder.Status.SUCCESSFUL,
                "holder_name": "Maya Wanjiku",
                "holder_email": member.email,
                "purchased_at": now - timedelta(days=1),
            },
        )
        issue_tickets(ticket_order)
        ticket_payment, _ = PaymentTransaction.objects.update_or_create(
            internal_reference="E2E-PAY-TICKET-1",
            defaults={
                "reader": member,
                "amount": ticket_order.amount,
                "currency": "KES",
                "transaction_type": PaymentTransaction.TransactionType.EVENT_TICKET,
                "status": PaymentTransaction.Status.SUCCESSFUL,
                "related_ticket_order": ticket_order,
                "confirmed_at": now - timedelta(days=1),
            },
        )
        ensure_receipt_code(ticket_payment)

        # A second sold ticket order for the reader without a pass.
        reader_ticket_order, _ = EventTicketOrder.objects.update_or_create(
            transaction_reference="E2E-TICKET-2",
            defaults={
                "reader": reader,
                "event": event,
                "ticket_type": supporter,
                "event_title": event.title,
                "ticket_type_name": supporter.name,
                "quantity": 1,
                "unit_price": supporter.price,
                "amount": supporter.price,
                "currency": "KES",
                "status": EventTicketOrder.Status.SUCCESSFUL,
                "holder_name": "Amina Njeri",
                "holder_email": reader.email,
                "purchased_at": now - timedelta(hours=20),
            },
        )
        reader_tickets = issue_tickets(reader_ticket_order)
        if reader_tickets:
            first_ticket = reader_tickets[0]
            if first_ticket.checked_in_at is None:
                first_ticket.checked_in_at = now - timedelta(hours=12)
                first_ticket.save(update_fields=["checked_in_at"])
        reader_ticket_payment, _ = PaymentTransaction.objects.update_or_create(
            internal_reference="E2E-PAY-TICKET-2",
            defaults={
                "reader": reader,
                "amount": reader_ticket_order.amount,
                "currency": "KES",
                "transaction_type": PaymentTransaction.TransactionType.EVENT_TICKET,
                "status": PaymentTransaction.Status.SUCCESSFUL,
                "related_ticket_order": reader_ticket_order,
                "confirmed_at": now - timedelta(hours=20),
            },
        )
        ensure_receipt_code(reader_ticket_payment)

        # --- Community ---
        ensure_channels()
        general = CommunityChannel.objects.filter(slug="general").first()
        announcements = CommunityChannel.objects.filter(slug="announcements").first()
        for user in (reader, member, owner, staff):
            CommunityMembershipState.objects.update_or_create(
                user=user, defaults={"guidelines_accepted_at": now}
            )
        if general is not None:
            message_defs = [
                (owner, "Welcome to the community. Be kind and share thoughtfully."),
                (reader, "Good morning from a rainy Nairobi. What is everyone reading?"),
                (member, "I just finished the piece on slow reading. It stayed with me."),
                (staff, "Reminder: keep spoilers behind a gentle warning, please."),
                (owner, "We are hosting an evening of letters next week. Come say hello."),
                (member, "Count me in. I will bring a friend."),
            ]
            for author, body in message_defs:
                message, _ = CommunityMessage.objects.get_or_create(
                    channel=general,
                    author=author,
                    body=body,
                    defaults={"created_at": now - timedelta(minutes=30)},
                )
                _set_optional(message, created_at=message.created_at)
        if announcements is not None:
            CommunityMessage.objects.get_or_create(
                channel=announcements,
                author=owner,
                body="The Journal is open. Thank you for reading with us.",
            )

        self.stdout.write(
            self.style.SUCCESS(
                "Seeded local E2E data: "
                f"{User.objects.filter(email__endswith='@e2e.test').count()} users, "
                f"{Article.objects.filter(slug__in=[a[1] for a in article_defs]).count()} articles, "
                f"{Product.objects.filter(slug__in=['journal-tote', 'journal-notebook']).count()} products, "
                f"{PickupPoint.objects.count()} pickup points, "
                f"{DeliveryArea.objects.count()} delivery areas, "
                f"{Event.objects.filter(slug='an-evening-of-letters').count()} event."
            )
        )
        _ = (settings, banned, shop_settings, area_defs)
