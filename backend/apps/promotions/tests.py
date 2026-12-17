import json
from datetime import timedelta

from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from .models import Promotion


class PromotionApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.owner = User.objects.create_user(
            email="promotion-owner@example.com",
            password="Owner-password-123!",
            display_name="Publication Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner,
            is_primary_owner=True,
            is_active=True,
        )
        self.manager = User.objects.create_user(
            email="promotion-manager@example.com",
            password="Manager-password-123!",
            display_name="Publication Manager",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.manager, is_active=True)
        self.creator = User.objects.create_user(
            email="promotion-creator@example.com",
            password="Creator-password-123!",
            display_name="Ordinary Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="promotion-reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.admin = User.objects.create_user(
            email="promotion-admin@example.com",
            password="Admin-password-123!",
            display_name="System Administrator",
            role=User.Role.ADMIN,
        )
        self.inactive_manager = User.objects.create_user(
            email="promotion-inactive-manager@example.com",
            password="Inactive-manager-password-123!",
            display_name="Inactive Manager",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.inactive_manager,
            is_active=False,
        )

    def csrf_token(self):
        response = self.client.get(reverse("accounts:csrf"))
        self.assertEqual(response.status_code, 200)
        return response.json()["csrf_token"]

    def post_with_csrf(self, url, data):
        return self.client.post(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )

    def patch_with_csrf(self, url, data):
        return self.client.patch(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )

    def create_promotion(self, **overrides):
        values = {
            "title": "A creator offering",
            "slug": "creator-offering",
            "description": "A publication-owned offer.",
            "promotion_type": Promotion.PromotionType.BOOK,
            "destination_path": "/about",
            "status": Promotion.Status.DRAFT,
            "show_on_offers": True,
            "created_by": self.owner,
        }
        values.update(overrides)
        return Promotion.objects.create(**values)

    def write_payload(self, **overrides):
        values = {
            "title": "A new creator offering",
            "description": "A useful description.",
            "promotion_type": "BOOK",
            "status": "DRAFT",
        }
        values.update(overrides)
        return values

    def test_owner_can_create_edit_publish_deactivate_and_archive(self):
        self.client.force_login(self.owner)
        create = self.post_with_csrf(
            reverse("promotions:creator-promotion-list-create"),
            self.write_payload(),
        )
        self.assertEqual(create.status_code, 201)
        promotion_id = create.json()["id"]
        promotion = Promotion.objects.get(pk=promotion_id)
        self.assertEqual(promotion.created_by, self.owner)
        self.assertTrue(promotion.slug)
        self.assertEqual(promotion.status, Promotion.Status.DRAFT)

        detail_url = reverse(
            "promotions:creator-promotion-detail",
            kwargs={"pk": promotion_id},
        )
        update = self.patch_with_csrf(
            detail_url,
            {
                "title": "Updated offering",
                "destination_path": "/articles/featured-story",
                "show_on_homepage": True,
                "price": "12.50",
                "currency": "USD",
            },
        )
        self.assertEqual(update.status_code, 200)
        promotion.refresh_from_db()
        self.assertEqual(promotion.title, "Updated offering")

        publish = self.patch_with_csrf(
            detail_url,
            {"status": "PUBLISHED"},
        )
        self.assertEqual(publish.status_code, 200)
        promotion.refresh_from_db()
        self.assertEqual(promotion.status, Promotion.Status.PUBLISHED)

        deactivate = self.patch_with_csrf(
            detail_url,
            {"status": "INACTIVE"},
        )
        self.assertEqual(deactivate.status_code, 200)
        promotion.refresh_from_db()
        self.assertEqual(promotion.status, Promotion.Status.INACTIVE)

        archive = self.patch_with_csrf(
            detail_url,
            {"status": "ARCHIVED"},
        )
        self.assertEqual(archive.status_code, 200)
        promotion.refresh_from_db()
        self.assertEqual(promotion.status, Promotion.Status.ARCHIVED)

    def test_active_publication_manager_can_manage_promotions(self):
        self.client.force_login(self.manager)
        response = self.client.get(
            reverse("promotions:creator-promotion-list-create")
        )
        self.assertEqual(response.status_code, 200)
        create = self.post_with_csrf(
            reverse("promotions:creator-promotion-list-create"),
            self.write_payload(title="Manager-created draft"),
        )
        self.assertEqual(create.status_code, 201)

    def test_admin_role_without_manager_record_cannot_manage_promotions(self):
        self.client.force_login(self.admin)
        response = self.client.get(
            reverse("promotions:creator-promotion-list-create")
        )
        self.assertEqual(response.status_code, 403)

    def test_ordinary_creator_and_reader_are_denied_management_access(self):
        promotion = self.create_promotion()
        list_url = reverse("promotions:creator-promotion-list-create")
        detail_url = reverse(
            "promotions:creator-promotion-detail",
            kwargs={"pk": promotion.pk},
        )
        for user in (self.creator, self.reader, self.inactive_manager):
            self.client.force_login(user)
            self.assertEqual(self.client.get(list_url).status_code, 403)
            self.assertEqual(
                self.post_with_csrf(list_url, self.write_payload()).status_code,
                403,
            )
            self.assertEqual(self.client.get(detail_url).status_code, 403)
            self.assertEqual(
                self.patch_with_csrf(detail_url, {"title": "Unauthorized"}).status_code,
                403,
            )

    def test_public_list_exposes_only_published_promotions_within_dates(self):
        now = timezone.now()
        eligible = self.create_promotion(
            slug="eligible-offer",
            status=Promotion.Status.PUBLISHED,
            show_on_offers=True,
            start_at=now - timedelta(days=1),
            end_at=now + timedelta(days=1),
        )
        draft = self.create_promotion(
            slug="draft-offer",
            status=Promotion.Status.DRAFT,
        )
        future = self.create_promotion(
            slug="future-offer",
            status=Promotion.Status.PUBLISHED,
            start_at=now + timedelta(days=1),
        )
        ended = self.create_promotion(
            slug="ended-offer",
            status=Promotion.Status.PUBLISHED,
            end_at=now - timedelta(seconds=1),
        )
        inactive = self.create_promotion(
            slug="inactive-offer",
            status=Promotion.Status.INACTIVE,
        )
        archived = self.create_promotion(
            slug="archived-offer",
            status=Promotion.Status.ARCHIVED,
        )

        response = self.client.get(
            reverse("promotions:public-promotion-list"),
            {"placement": "OFFERS"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [item["slug"] for item in response.json()["results"]],
            ["eligible-offer"],
        )
        self.assertNotIn("destination_url", response.json()["results"][0])
        eligible.refresh_from_db()
        draft.refresh_from_db()
        future.refresh_from_db()
        ended.refresh_from_db()
        inactive.refresh_from_db()
        archived.refresh_from_db()
        self.assertEqual(eligible.view_count, 1)
        self.assertEqual(draft.view_count, 0)
        self.assertEqual(future.view_count, 0)
        self.assertEqual(ended.view_count, 0)
        self.assertEqual(inactive.view_count, 0)
        self.assertEqual(archived.view_count, 0)

    def test_public_placements_and_click_tracking_are_server_controlled(self):
        featured = self.create_promotion(
            slug="featured-offer",
            status=Promotion.Status.PUBLISHED,
            is_featured=True,
            show_on_offers=False,
        )
        homepage_card = self.create_promotion(
            slug="homepage-card",
            status=Promotion.Status.PUBLISHED,
            show_on_homepage=True,
        )
        response = self.client.get(
            reverse("promotions:public-promotion-list"),
            {"placement": "HOME_FEATURED"},
        )
        self.assertEqual(
            [item["slug"] for item in response.json()["results"]],
            ["featured-offer"],
        )
        response = self.client.get(
            reverse("promotions:public-promotion-list"),
            {"placement": "HOME_CARDS"},
        )
        self.assertEqual(
            [item["slug"] for item in response.json()["results"]],
            ["homepage-card"],
        )

        click_url = reverse(
            "promotions:promotion-click",
            kwargs={"slug": featured.slug},
        )
        click_response = self.client.get(click_url, follow=False)
        self.assertEqual(click_response.status_code, 302)
        self.assertEqual(click_response["Location"], "/about")
        featured.refresh_from_db()
        self.assertEqual(featured.click_count, 1)

        featured.refresh_from_db()
        homepage_card.refresh_from_db()
        self.assertEqual(featured.view_count, 1)
        self.assertEqual(homepage_card.view_count, 1)

    def test_duplicate_slug_is_rejected_with_validation_error(self):
        self.client.force_login(self.owner)
        list_url = reverse("promotions:creator-promotion-list-create")
        first = self.post_with_csrf(
            list_url,
            self.write_payload(slug="same-offer"),
        )
        self.assertEqual(first.status_code, 201)
        second = self.post_with_csrf(
            list_url,
            self.write_payload(slug="same-offer"),
        )
        self.assertEqual(second.status_code, 400)
        self.assertIn("slug", second.json())

    def test_ineligible_click_does_not_increment_count(self):
        draft = self.create_promotion(slug="private-draft")
        response = self.client.get(
            reverse(
                "promotions:promotion-click",
                kwargs={"slug": draft.slug},
            ),
            follow=False,
        )
        self.assertEqual(response.status_code, 404)
        draft.refresh_from_db()
        self.assertEqual(draft.click_count, 0)

    def test_invalid_destination_dates_price_and_missing_placement_are_rejected(self):
        list_url = reverse("promotions:creator-promotion-list-create")
        self.client.force_login(self.owner)

        invalid_url = self.post_with_csrf(
            list_url,
            self.write_payload(
                status="PUBLISHED",
                is_featured=True,
                destination_url="javascript:alert(1)",
            ),
        )
        self.assertEqual(invalid_url.status_code, 400)
        self.assertIn("destination_url", invalid_url.json())

        invalid_port = self.post_with_csrf(
            list_url,
            self.write_payload(
                image_url="https://example.com:invalid/image.jpg",
            ),
        )
        self.assertEqual(invalid_port.status_code, 400)
        self.assertIn("image_url", invalid_port.json())

        invalid_path = self.post_with_csrf(
            list_url,
            self.write_payload(
                status="PUBLISHED",
                destination_path="//example.com/path",
                show_on_offers=True,
            ),
        )
        self.assertEqual(invalid_path.status_code, 400)
        self.assertIn("destination_path", invalid_path.json())

        invalid_dates = self.post_with_csrf(
            list_url,
            self.write_payload(
                start_at=(timezone.now() + timedelta(days=2)).isoformat(),
                end_at=(timezone.now() + timedelta(days=1)).isoformat(),
                destination_path="/about",
            ),
        )
        self.assertEqual(invalid_dates.status_code, 400)
        self.assertIn("end_at", invalid_dates.json())

        negative_price = self.post_with_csrf(
            list_url,
            self.write_payload(price="-1.00", destination_path="/about"),
        )
        self.assertEqual(negative_price.status_code, 400)
        self.assertIn("price", negative_price.json())

        no_placement = self.post_with_csrf(
            list_url,
            self.write_payload(
                status="PUBLISHED",
                destination_path="/about",
                is_featured=False,
                show_on_homepage=False,
                show_on_offers=False,
            ),
        )
        self.assertEqual(no_placement.status_code, 400)
        self.assertIn("show_on_offers", no_placement.json())

    def test_manager_filters_and_pagination_use_creator_only_records(self):
        self.create_promotion(
            slug="book-promo",
            title="Book offer",
            promotion_type=Promotion.PromotionType.BOOK,
        )
        self.create_promotion(
            slug="course-promo",
            title="Course offer",
            promotion_type=Promotion.PromotionType.COURSE,
        )
        self.client.force_login(self.owner)
        response = self.client.get(
            reverse("promotions:creator-promotion-list-create"),
            {"search": "Book", "promotion_type": "BOOK", "page_size": 1},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["count"], 1)
        self.assertEqual(response.json()["results"][0]["slug"], "book-promo")
