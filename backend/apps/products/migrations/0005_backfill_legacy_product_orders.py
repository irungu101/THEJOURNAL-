from django.db import migrations


def backfill_legacy_orders(apps, schema_editor):
    """Copy old single-product orders into the new shop order tables once."""
    LegacyOrder = apps.get_model("products", "ProductOrder")
    Order = apps.get_model("products", "Order")
    OrderItem = apps.get_model("products", "OrderItem")
    PaymentTransaction = apps.get_model("memberships", "PaymentTransaction")
    User = apps.get_model("accounts", "User")

    status_map = {
        "SUCCESSFUL": "PAID",
        "FAILED": "CANCELLED",
        "CANCELLED": "CANCELLED",
        "REFUNDED": "CANCELLED",
        "PENDING": "PENDING",
    }

    for legacy in LegacyOrder.objects.order_by("pk").iterator():
        order_number = f"LEGACY-{legacy.pk:06d}"
        order = Order.objects.filter(order_number=order_number).first()
        if order is None:
            reader = User.objects.filter(pk=legacy.reader_id).first()
            email = (reader.email if reader else "") or "unknown@example.invalid"
            display_name = (reader.display_name if reader else "") or ""
            customer_name = (
                (legacy.recipient_name or "").strip()
                or display_name.strip()
                or email
            )[:150]
            is_delivery = bool(
                (legacy.address_line_1 or "").strip()
                or (legacy.city or "").strip()
                or (legacy.recipient_name or "").strip()
            )
            address_parts = [
                part.strip()
                for part in (
                    legacy.address_line_1,
                    legacy.address_line_2,
                    legacy.postal_code,
                )
                if part and part.strip()
            ]
            payment_reference = (legacy.transaction_reference or "").strip() or None
            if payment_reference and Order.objects.filter(
                payment_reference=payment_reference
            ).exists():
                payment_reference = None
            order = Order.objects.create(
                order_number=order_number,
                reader_id=legacy.reader_id,
                status=status_map.get(legacy.status, "PENDING"),
                fulfilment_method="DELIVERY" if is_delivery else "COLLECTION",
                customer_name=customer_name,
                phone=(legacy.phone or "")[:40],
                email=email,
                note="",
                delivery_address=", ".join(address_parts)[:255],
                delivery_city=(legacy.city or "")[:120],
                delivery_region=(legacy.region or "")[:120],
                subtotal=legacy.amount,
                delivery_fee=0,
                total=legacy.amount,
                currency=legacy.currency or "KES",
                payment_reference=payment_reference,
                collection_code=f"L{legacy.pk:07d}"[:16],
                reservation_expires_at=legacy.reservation_expires_at,
                status_note="Migrated from an earlier shop order.",
                paid_at=(
                    legacy.purchased_at
                    if status_map.get(legacy.status) == "PAID"
                    else None
                ),
                refunded_at=(
                    legacy.purchased_at if legacy.status == "REFUNDED" else None
                ),
            )
            # auto_now_add ignores values passed to create; keep the real date.
            if legacy.created_at is not None:
                Order.objects.filter(pk=order.pk).update(created_at=legacy.created_at)
            OrderItem.objects.create(
                order_id=order.pk,
                product_id=legacy.product_id,
                product_name=legacy.product_name,
                variant_name="",
                sku="",
                unit_price=legacy.unit_price,
                quantity=legacy.quantity or 1,
                line_total=legacy.amount,
                image_url="",
            )
        PaymentTransaction.objects.filter(
            related_product_order_id=legacy.pk,
            related_shop_order_id__isnull=True,
        ).update(related_shop_order_id=order.pk)


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("products", "0004_alter_order_status"),
        ("memberships", "0012_paymenttransaction_mismatch_reason_paymentauditlog"),
    ]

    operations = [
        migrations.RunPython(backfill_legacy_orders, noop),
    ]
