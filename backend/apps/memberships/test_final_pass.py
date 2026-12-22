from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from .models import Membership, MembershipPlan, PaymentAuditLog, PaymentTransaction
from .paystack import PaystackTransportError, PaystackVerification


class StudioPaymentReconciliationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.manager = User.objects.create_user(
            email="owner@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.manager, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="Reader-password-123!",
            display_name="Reader",
            role=User.Role.READER,
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly Pass",
            slug="final-monthly-pass",
            price=Decimal("500.00"),
            currency="KES",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            duration_days=30,
            is_active=True,
        )
        self.list_url = reverse("studio:payment-list")

    def create_payment(self, **overrides):
        values = {
            "reader": self.reader,
            "amount": Decimal("500.00"),
            "currency": "KES",
            "transaction_type": PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            "status": PaymentTransaction.Status.PENDING,
            "internal_reference": "MEM-final-1",
            "external_reference": "MEM-final-1",
            "related_membership_plan": self.plan,
        }
        values.update(overrides)
        reference = values["internal_reference"]
        if "external_reference" not in overrides:
            values["external_reference"] = reference
        return PaymentTransaction.objects.create(**values)

    def verification_for(self, payment, **overrides):
        values = {
            "status": "success",
            "reference": payment.external_reference,
            "amount": 50000,
            "currency": "KES",
            "customer_email": payment.reader.email,
        }
        values.update(overrides)
        return PaystackVerification(**values)

    def csrf_headers(self):
        token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        return {"HTTP_X_CSRFTOKEN": token}

    def reverify(self, payment_id, user=None):
        if user is not None:
            self.client.force_login(user)
        return self.client.post(
            reverse("studio:payment-reverify", kwargs={"pk": payment_id}),
            "{}",
            content_type="application/json",
            **self.csrf_headers(),
        )

    def test_anonymous_and_reader_cannot_open_or_reverify_payments(self):
        payment = self.create_payment()
        anon_list = self.client.get(self.list_url)
        self.assertEqual(anon_list.status_code, 403)
        anon_reverify = self.reverify(payment.pk)
        self.assertEqual(anon_reverify.status_code, 403)
        reader_list = self.client.get(self.list_url)
        self.client.force_login(self.reader)
        reader_list = self.client.get(self.list_url)
        self.assertEqual(reader_list.status_code, 403)
        reader_reverify = self.reverify(payment.pk, user=self.reader)
        self.assertEqual(reader_reverify.status_code, 403)
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(Membership.objects.count(), 0)

    def test_unknown_payment_reverify_is_404(self):
        self.client.force_login(self.manager)
        response = self.reverify(999999)
        self.assertEqual(response.status_code, 404)

    def test_reverify_success_fulfils_payment_and_sends_receipt(self):
        payment = self.create_payment()
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["outcome"], "successful")
        self.assertEqual(response.json()["payment"]["status"], "SUCCESSFUL")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(payment.internal_reference, mail.outbox[0].body)
        self.assertEqual(mail.outbox[0].to, [self.reader.email])

    def test_receipt_failure_does_not_block_fulfilment(self):
        payment = self.create_payment(internal_reference="MEM-no-receipt")
        with (
            patch(
                "apps.memberships.studio_views.verify_paystack_transaction",
                return_value=self.verification_for(payment),
            ),
            patch(
                "apps.memberships.services.send_mail",
                side_effect=RuntimeError("mail server down"),
                create=True,
            ),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["outcome"], "successful")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)

    def test_reverify_abandoned_payment_marks_abandoned(self):
        payment = self.create_payment(internal_reference="MEM-abandoned")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="abandoned"),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["outcome"], "failed")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.ABANDONED)
        self.assertEqual(payment.metadata["provider_status"], "abandoned")
        self.assertEqual(Membership.objects.count(), 0)

    def test_reverify_failed_payment_marks_failed(self):
        payment = self.create_payment(internal_reference="MEM-failed")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="failed"),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.json()["outcome"], "failed")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.FAILED)

    def test_reverify_pending_stays_pending(self):
        payment = self.create_payment(internal_reference="MEM-pending")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="pending"),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["outcome"], "pending")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_reverify_mismatch_flags_mismatch_and_grants_nothing(self):
        payment = self.create_payment(internal_reference="MEM-mismatch")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, amount=100),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.json()["outcome"], "mismatch")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(Membership.objects.count(), 0)

    def test_reverify_provider_unavailable_returns_503_and_keeps_pending(self):
        payment = self.create_payment(internal_reference="MEM-down")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            side_effect=PaystackTransportError(),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["outcome"], "unavailable")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_reverify_non_pending_payment_is_409(self):
        payment = self.create_payment(
            internal_reference="MEM-done",
            status=PaymentTransaction.Status.SUCCESSFUL,
        )
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction"
        ) as verify:
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 409)
        verify.assert_not_called()

    def test_duplicate_reverify_after_success_is_conflict_and_not_reprocessed(self):
        payment = self.create_payment(internal_reference="MEM-twice")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ):
            first = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(first.status_code, 200)
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction"
        ) as verify:
            second = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(second.status_code, 409)
        verify.assert_not_called()
        self.assertEqual(Membership.objects.count(), 1)

    def test_list_lazy_reconciles_only_old_pending_payments(self):
        old = self.create_payment(internal_reference="MEM-old")
        fresh = self.create_payment(internal_reference="MEM-fresh")
        PaymentTransaction.objects.filter(pk=old.pk).update(
            created_at=timezone.now() - timedelta(minutes=30)
        )
        self.client.force_login(self.manager)
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(old),
        ) as verify:
            response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200, response.content)
        verify.assert_called_once_with(old.external_reference)
        old.refresh_from_db()
        fresh.refresh_from_db()
        self.assertEqual(old.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(fresh.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)

    def test_list_lazy_reconcile_is_capped_at_three_per_request(self):
        payments = []
        for index in range(5):
            payment = self.create_payment(
                internal_reference=f"MEM-cap-{index}",
            )
            payments.append(payment)
        PaymentTransaction.objects.filter(
            pk__in=[p.pk for p in payments]
        ).update(created_at=timezone.now() - timedelta(minutes=30))
        self.client.force_login(self.manager)
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payments[0], status="pending"),
        ) as verify:
            response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(verify.call_count, 3)

    def test_list_filters_by_status_and_type_and_rejects_unknown_values(self):
        self.create_payment(
            internal_reference="MEM-ok",
            status=PaymentTransaction.Status.SUCCESSFUL,
        )
        self.create_payment(
            internal_reference="MEM-pending",
            status=PaymentTransaction.Status.PENDING,
        )
        self.client.force_login(self.manager)
        success = self.client.get(self.list_url, {"status": "successful"})
        self.assertEqual(success.status_code, 200)
        results = success.json()["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["internal_reference"], "MEM-ok")
        self.assertEqual(
            self.client.get(self.list_url, {"status": "BOGUS"}).status_code, 400
        )
        self.assertEqual(
            self.client.get(self.list_url, {"transaction_type": "BOGUS"}).status_code,
            400,
        )
        typed = self.client.get(
            self.list_url, {"transaction_type": "membership_purchase"}
        )
        self.assertEqual(typed.status_code, 200)
        self.assertEqual(typed.json()["count"], 2)

    def test_different_paystack_email_fulfils_payment(self):
        payment = self.create_payment(internal_reference="MEM-other-email")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(
                payment, customer_email="other-buyer@example.com"
            ),
        ):
            response = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["outcome"], "successful")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)

    def test_mismatch_reason_is_plain_and_recheck_fulfils_once(self):
        payment = self.create_payment(internal_reference="MEM-held")
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, amount=100),
        ):
            first = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(first.json()["outcome"], "mismatch")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        reason = payment.mismatch_reason
        self.assertEqual(reason["reason"], "amount_mismatch")
        self.assertEqual(reason["expected_amount"], "500.00")
        self.assertEqual(reason["received_amount"], "1.00")
        self.assertEqual(reason["expected_currency"], "KES")
        self.assertEqual(reason["received_currency"], "KES")
        self.assertNotIn("customer_email", reason)
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ):
            second = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual(second.json()["outcome"], "successful")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(payment.mismatch_reason, {})
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction"
        ) as verify:
            third = self.reverify(payment.pk, user=self.manager)
        self.assertEqual(third.status_code, 409)
        verify.assert_not_called()
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)

    def test_manual_resolve_is_audited_and_idempotent(self):
        payment = self.create_payment(
            internal_reference="MEM-manual",
            status=PaymentTransaction.Status.MISMATCH,
            mismatch_reason={"reason": "amount_mismatch"},
        )
        url = reverse("studio:payment-resolve", kwargs={"pk": payment.pk})
        self.client.force_login(self.manager)
        headers = self.csrf_headers()
        missing_reason = self.client.post(
            url, "{}", content_type="application/json", **headers
        )
        self.assertEqual(missing_reason.status_code, 400)
        response = self.client.post(
            url,
            {"reason": "Confirmed in Paystack dashboard"},
            content_type="application/json",
            **headers,
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["outcome"], "successful")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        audit = PaymentAuditLog.objects.get(payment=payment)
        self.assertEqual(audit.action, PaymentAuditLog.Action.MANUAL_RESOLVE)
        self.assertEqual(audit.actor, self.manager)
        self.assertEqual(audit.reason, "Confirmed in Paystack dashboard")
        again = self.client.post(
            url,
            {"reason": "Checked twice"},
            content_type="application/json",
            **headers,
        )
        self.assertEqual(again.status_code, 200, again.content)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(PaymentAuditLog.objects.filter(payment=payment).count(), 2)

    def test_reader_cannot_manually_resolve_payment(self):
        payment = self.create_payment(
            internal_reference="MEM-manual-reader",
            status=PaymentTransaction.Status.MISMATCH,
        )
        url = reverse("studio:payment-resolve", kwargs={"pk": payment.pk})
        self.client.force_login(self.reader)
        response = self.client.post(
            url,
            {"reason": "Trying"},
            content_type="application/json",
            **self.csrf_headers(),
        )
        self.assertEqual(response.status_code, 403)
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)

    def test_reverify_is_throttled(self):
        from rest_framework.throttling import ScopedRateThrottle

        self.client.force_login(self.manager)
        with patch.object(
            ScopedRateThrottle,
            "THROTTLE_RATES",
            {"studio_payment_reverify": "2/hour"},
        ):
            cache.clear()
            first = self.reverify(999998)
            second = self.reverify(999998)
            third = self.reverify(999998)
        self.assertEqual(first.status_code, 404)
        self.assertEqual(second.status_code, 404)
        self.assertEqual(third.status_code, 429)


class PaymentInitializeThrottleTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="throttle@example.test",
            password="Reader-password-123!",
            display_name="Reader",
            role=User.Role.READER,
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly Pass",
            slug="final-throttle-monthly",
            price=Decimal("500.00"),
            currency="KES",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            duration_days=30,
            is_active=True,
        )
        self.client.force_login(self.reader)

    def test_membership_initialize_is_rate_limited(self):
        from rest_framework.throttling import ScopedRateThrottle

        url = reverse("payments:membership-initialize")
        token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        with patch.object(
            ScopedRateThrottle,
            "THROTTLE_RATES",
            {"payment_initialize": "2/hour"},
        ):
            cache.clear()
            first = self.client.post(
                url, {"plan_id": 999999}, content_type="application/json",
                HTTP_X_CSRFTOKEN=token,
            )
            second = self.client.post(
                url, {"plan_id": 999999}, content_type="application/json",
                HTTP_X_CSRFTOKEN=token,
            )
            third = self.client.post(
                url, {"plan_id": 999999}, content_type="application/json",
                HTTP_X_CSRFTOKEN=token,
            )
        self.assertEqual(first.status_code, 400)
        self.assertEqual(second.status_code, 400)
        self.assertEqual(third.status_code, 429)
