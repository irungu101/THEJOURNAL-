import json
from decimal import Decimal

from django.test import Client, TestCase
from django.urls import reverse

from apps.accounts.models import PublicationManager, User
from .models import Product


class ProductApiTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.owner = User.objects.create_user(
            email="product-owner@example.com",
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
            email="product-manager@example.com",
            password="Manager-password-123!",
            display_name="Publication Manager",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.manager, is_active=True)
        self.creator = User.objects.create_user(
            email="product-creator@example.com",
            password="Creator-password-123!",
            display_name="Ordinary Creator",
            role=User.Role.CREATOR,
        )
        self.reader = User.objects.create_user(
            email="product-reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.admin = User.objects.create_user(
            email="product-admin@example.com",
            password="Admin-password-123!",
            display_name="System Administrator",
            role=User.Role.ADMIN,
        )
        self.inactive_manager = User.objects.create_user(
            email="product-inactive-manager@example.com",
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

    def product_payload(self, **overrides):
        values = {
            "name": "A printed edition",
            "short_description": "A limited print run.",
            "full_description": "A numbered print edition of the publication.",
            "product_type": Product.ProductType.PHYSICAL,
            "price": "24.50",
            "currency": "USD",
            "sku": "PRINT-001",
            "availability": Product.Availability.AVAILABLE,
            "status": Product.Status.DRAFT,
            "is_featured": False,
        }
        values.update(overrides)
        return values

    def create_product(self, **overrides):
        values = {
            "name": "Stored product",
            "slug": "stored-product",
            "short_description": "Short description.",
            "full_description": "Full description.",
            "product_type": Product.ProductType.PHYSICAL,
            "price": Decimal("15.00"),
            "currency": "USD",
            "sku": "",
            "availability": Product.Availability.AVAILABLE,
            "status": Product.Status.DRAFT,
            "is_featured": False,
        }
        values.update(overrides)
        return Product.objects.create(**values)

    def test_owner_can_create_edit_publish_unpublish_archive_and_toggle_product(self):
        self.client.force_login(self.owner)
        list_url = reverse("studio:product-list-create")

        create = self.post_with_csrf(list_url, self.product_payload())
        self.assertEqual(create.status_code, 201)
        body = create.json()
        product_id = body["id"]
        self.assertEqual(body["status"], "DRAFT")
        self.assertIsNone(body["published_at"])
        self.assertEqual(body["slug"], "a-printed-edition")
        self.assertEqual(body["availability"], "AVAILABLE")
        self.assertFalse(body["is_featured"])

        detail_url = reverse("studio:product-detail", kwargs={"pk": product_id})
        edit = self.patch_with_csrf(
            detail_url,
            {
                "name": "A signed printed edition",
                "short_description": "A signed limited print run.",
                "full_description": "A signed and numbered print edition.",
                "price": "32.00",
                "cover_image_url": "/images/editorial/photos/hero-640.jpg",
            },
        )
        self.assertEqual(edit.status_code, 200)
        self.assertEqual(edit.json()["name"], "A signed printed edition")
        self.assertEqual(edit.json()["price"], "32.00")
        self.assertEqual(edit.json()["slug"], "a-printed-edition")

        publish = self.patch_with_csrf(detail_url, {"status": "PUBLISHED"})
        self.assertEqual(publish.status_code, 200)
        self.assertEqual(publish.json()["status"], "PUBLISHED")
        self.assertIsNotNone(publish.json()["published_at"])

        featured = self.patch_with_csrf(
            detail_url,
            {"is_featured": True, "availability": "UNAVAILABLE"},
        )
        self.assertEqual(featured.status_code, 200)
        self.assertTrue(featured.json()["is_featured"])
        self.assertEqual(featured.json()["availability"], "UNAVAILABLE")

        available = self.patch_with_csrf(
            detail_url,
            {"availability": "AVAILABLE", "is_featured": False},
        )
        self.assertEqual(available.status_code, 200)
        self.assertEqual(available.json()["availability"], "AVAILABLE")
        self.assertFalse(available.json()["is_featured"])

        unpublish = self.patch_with_csrf(detail_url, {"status": "DRAFT"})
        self.assertEqual(unpublish.status_code, 200)
        self.assertIsNone(unpublish.json()["published_at"])

        archive = self.patch_with_csrf(detail_url, {"status": "ARCHIVED"})
        self.assertEqual(archive.status_code, 200)
        self.assertEqual(archive.json()["status"], "ARCHIVED")
        self.assertIsNone(archive.json()["published_at"])

    def test_secondary_manager_can_filter_products(self):
        self.client.force_login(self.manager)
        list_url = reverse("studio:product-list-create")

        draft = self.post_with_csrf(
            list_url,
            self.product_payload(name="Printed edition", sku="PRINT-1"),
        )
        self.assertEqual(draft.status_code, 201)
        digital = self.post_with_csrf(
            list_url,
            self.product_payload(
                name="Digital workbook",
                product_type="DIGITAL",
                availability="UNAVAILABLE",
                is_featured=True,
                sku="DIGITAL-1",
            ),
        )
        self.assertEqual(digital.status_code, 201)

        all_response = self.client.get(list_url)
        self.assertEqual(all_response.status_code, 200)
        self.assertEqual(all_response.json()["count"], 2)

        draft_only = self.client.get(list_url, {"status": "DRAFT"})
        self.assertEqual(draft_only.json()["count"], 2)

        unavailable = self.client.get(list_url, {"availability": "UNAVAILABLE"})
        self.assertEqual(
            [item["name"] for item in unavailable.json()["results"]],
            ["Digital workbook"],
        )

        digital_only = self.client.get(list_url, {"product_type": "DIGITAL"})
        self.assertEqual(
            [item["name"] for item in digital_only.json()["results"]],
            ["Digital workbook"],
        )

        featured = self.client.get(list_url, {"featured": "true"})
        self.assertEqual(
            [item["name"] for item in featured.json()["results"]],
            ["Digital workbook"],
        )

        not_featured = self.client.get(list_url, {"featured": "false"})
        self.assertEqual(
            [item["name"] for item in not_featured.json()["results"]],
            ["Printed edition"],
        )

        search = self.client.get(list_url, {"search": "Printed"})
        self.assertEqual(search.json()["count"], 1)
        self.assertEqual(search.json()["results"][0]["name"], "Printed edition")

        self.assertEqual(
            self.client.get(list_url, {"status": "LIVE"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(list_url, {"availability": "SOLD_OUT"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(list_url, {"product_type": "FOOD"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(list_url, {"featured": "sometimes"}).status_code,
            400,
        )

    def test_draft_and_archived_products_remain_private(self):
        draft = self.create_product(slug="private-draft", name="Private draft")
        archived = self.create_product(
            slug="private-archive",
            name="Private archive",
            status=Product.Status.ARCHIVED,
        )
        published = self.create_product(
            slug="public-product",
            name="Public product",
            status=Product.Status.PUBLISHED,
        )
        published_unavailable = self.create_product(
            slug="public-unavailable",
            name="Public unavailable",
            status=Product.Status.PUBLISHED,
            availability=Product.Availability.UNAVAILABLE,
        )

        list_response = self.client.get(reverse("products:public-product-list"))
        self.assertEqual(list_response.status_code, 200)
        returned_slugs = {
            item["slug"] for item in list_response.json()["results"]
        }
        self.assertEqual(
            returned_slugs,
            {"public-product", "public-unavailable"},
        )

        for product in (draft, archived):
            detail = self.client.get(
                reverse(
                    "products:public-product-detail",
                    kwargs={"slug": product.slug},
                )
            )
            self.assertEqual(detail.status_code, 404)

        public_detail = self.client.get(
            reverse(
                "products:public-product-detail",
                kwargs={"slug": published.slug},
            )
        )
        self.assertEqual(public_detail.status_code, 200)
        detail_body = public_detail.json()
        self.assertEqual(detail_body["name"], "Public product")
        self.assertEqual(detail_body["availability"], "AVAILABLE")
        self.assertNotIn("status", detail_body)
        self.assertIn("published_at", detail_body)

        unavailable_detail = self.client.get(
            reverse(
                "products:public-product-detail",
                kwargs={"slug": published_unavailable.slug},
            )
        )
        self.assertEqual(unavailable_detail.status_code, 200)
        self.assertEqual(
            unavailable_detail.json()["availability"],
            "UNAVAILABLE",
        )

    def test_public_list_orders_featured_products_first(self):
        self.create_product(
            slug="regular-product",
            name="Regular product",
            status=Product.Status.PUBLISHED,
        )
        self.create_product(
            slug="featured-product",
            name="Featured product",
            status=Product.Status.PUBLISHED,
            is_featured=True,
        )
        response = self.client.get(reverse("products:public-product-list"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()["results"][0]["slug"],
            "featured-product",
        )
        self.assertTrue(response.json()["results"][0]["is_featured"])

    def test_reader_creator_admin_and_inactive_manager_cannot_manage_products(self):
        product = self.create_product()
        list_url = reverse("studio:product-list-create")
        detail_url = reverse("studio:product-detail", kwargs={"pk": product.pk})

        for user in (
            self.reader,
            self.creator,
            self.admin,
            self.inactive_manager,
        ):
            with self.subTest(user=user.email):
                self.client.force_login(user)
                self.assertEqual(self.client.get(list_url).status_code, 403)
                self.assertEqual(
                    self.post_with_csrf(list_url, self.product_payload()).status_code,
                    403,
                )
                self.assertEqual(
                    self.patch_with_csrf(
                        detail_url,
                        {"status": "PUBLISHED"},
                    ).status_code,
                    403,
                )
                self.assertEqual(
                    self.patch_with_csrf(
                        detail_url,
                        {"is_featured": True, "availability": "UNAVAILABLE"},
                    ).status_code,
                    403,
                )
        product.refresh_from_db()
        self.assertEqual(product.status, Product.Status.DRAFT)
        self.assertFalse(product.is_featured)
        self.assertEqual(product.availability, Product.Availability.AVAILABLE)

    def test_anonymous_user_cannot_use_studio_product_endpoints(self):
        product = self.create_product()
        list_url = reverse("studio:product-list-create")
        detail_url = reverse("studio:product-detail", kwargs={"pk": product.pk})
        self.assertIn(self.client.get(list_url).status_code, (401, 403))
        self.assertIn(self.client.get(detail_url).status_code, (401, 403))
        self.assertIn(
            self.post_with_csrf(list_url, self.product_payload()).status_code,
            (401, 403),
        )
        self.assertIn(
            self.patch_with_csrf(detail_url, {"status": "PUBLISHED"}).status_code,
            (401, 403),
        )

    def test_product_validation_rejects_invalid_prices_currencies_types_and_images(self):
        self.client.force_login(self.owner)
        list_url = reverse("studio:product-list-create")

        invalid_cases = [
            ({"name": "   "}, "name"),
            ({"price": "-1.00"}, "price"),
            ({"price": "not-a-price"}, "price"),
            ({"currency": "US"}, "currency"),
            ({"currency": "US1"}, "currency"),
            ({"product_type": "MEMBERSHIP"}, "product_type"),
            ({"availability": "SOLD_OUT"}, "availability"),
            ({"status": "LIVE"}, "status"),
            ({"cover_image_url": "javascript:alert(1)"}, "cover_image_url"),
            ({"cover_image_url": "ftp://example.com/product.jpg"}, "cover_image_url"),
        ]
        for index, (overrides, field_name) in enumerate(invalid_cases):
            with self.subTest(overrides=overrides):
                payload = self.product_payload(
                    name=f"Invalid product {index}",
                    sku=f"INVALID-{index}",
                )
                payload.update(overrides)
                response = self.post_with_csrf(list_url, payload)
                self.assertEqual(response.status_code, 400)
                self.assertIn(field_name, response.json())

        valid_image = self.post_with_csrf(
            list_url,
            self.product_payload(
                name="Editorial library cover",
                sku="VALID-IMAGE",
                product_type="SERVICE",
                price="1.00",
                currency="ngn",
                cover_image_url="/images/editorial/photos/hero-640.jpg",
            ),
        )
        self.assertEqual(valid_image.status_code, 201)
        self.assertEqual(valid_image.json()["currency"], "NGN")
        self.assertEqual(valid_image.json()["product_type"], "SERVICE")
        self.assertEqual(valid_image.json()["price"], "1.00")

    def test_slug_sku_and_published_timestamp_are_handled(self):
        self.client.force_login(self.owner)
        list_url = reverse("studio:product-list-create")

        first = self.post_with_csrf(
            list_url,
            self.product_payload(slug="shared-slug", sku="SKU-9"),
        )
        self.assertEqual(first.status_code, 201)
        duplicate_slug = self.post_with_csrf(
            list_url,
            self.product_payload(slug="shared-slug", sku="SKU-10"),
        )
        self.assertEqual(duplicate_slug.status_code, 400)
        self.assertIn("slug", duplicate_slug.json())

        duplicate_sku = self.post_with_csrf(
            list_url,
            self.product_payload(name="Another product", sku="sku-9"),
        )
        self.assertEqual(duplicate_sku.status_code, 400)
        self.assertIn("sku", duplicate_sku.json())

        blank_one = self.post_with_csrf(
            list_url,
            self.product_payload(name="Blank SKU one", sku=""),
        )
        blank_two = self.post_with_csrf(
            list_url,
            self.product_payload(name="Blank SKU two", sku="   "),
        )
        self.assertEqual(blank_one.status_code, 201)
        self.assertEqual(blank_two.status_code, 201)
        self.assertEqual(blank_one.json()["sku"], "")
        self.assertEqual(blank_two.json()["sku"], "")

        spoofed = self.post_with_csrf(
            list_url,
            self.product_payload(
                name="Draft with spoofed timestamp",
                sku="SKU-11",
                published_at="2020-01-01T00:00:00Z",
            ),
        )
        self.assertEqual(spoofed.status_code, 201)
        self.assertIsNone(spoofed.json()["published_at"])

    def test_unpublishing_and_archiving_hide_products_from_public_api(self):
        self.client.force_login(self.manager)
        product = self.create_product(
            slug="temporary-public",
            name="Temporary public",
            status=Product.Status.PUBLISHED,
        )
        detail_url = reverse("studio:product-detail", kwargs={"pk": product.pk})

        unpublish = self.patch_with_csrf(detail_url, {"status": "DRAFT"})
        self.assertEqual(unpublish.status_code, 200)
        self.assertEqual(
            self.client.get(
                reverse(
                    "products:public-product-detail",
                    kwargs={"slug": product.slug},
                )
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(reverse("products:public-product-list")).json()["count"],
            0,
        )

        publish = self.patch_with_csrf(detail_url, {"status": "PUBLISHED"})
        self.assertEqual(publish.status_code, 200)
        archive = self.patch_with_csrf(detail_url, {"status": "ARCHIVED"})
        self.assertEqual(archive.status_code, 200)
        self.assertEqual(
            self.client.get(
                reverse(
                    "products:public-product-detail",
                    kwargs={"slug": product.slug},
                )
            ).status_code,
            404,
        )
