import json
from decimal import Decimal
from unittest.mock import patch
from urllib.error import URLError

from django.db import connection
from django.test import Client, TransactionTestCase, override_settings
from django.urls import reverse

from apps.accounts.models import User
from . import payment_views
from .models import Membership, MembershipPlan, PaymentTransaction
from .paystack import (
    PaystackTransportError,
    PaystackVerification,
    verify_paystack_transaction,
)

PAYSTACK_TEST_SETTINGS = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_public",
    "PAYSTACK_SECRET_KEY": "sk_test_secret",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}


class FakePaystackResponse:
    def __init__(self, body, status_code=200):
        self.body = json.dumps(body).encode("utf-8")
        self.status_code = status_code

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        return False

    def getcode(self):
        return self.status_code

    def read(self, size=-1):
        return self.body[:size]


def success_body(reference="MEM-retry-1"):
    return {
        "status": True,
        "data": {
            "status": "success",
            "reference": reference,
            "amount": 1525,
            "currency": "USD",
            "customer": {"email": "reader@example.test"},
        },
    }


@override_settings(**PAYSTACK_TEST_SETTINGS)
class PaystackVerificationRetryTests(TransactionTestCase):
    def test_verify_retries_twice_with_backoff_then_succeeds(self):
        calls = []
        responses = [
            URLError("first network error"),
            URLError("second network error"),
            FakePaystackResponse(success_body()),
        ]

        def fake_open(request, timeout):
            calls.append(request.full_url)
            outcome = responses[len(calls) - 1]
            if isinstance(outcome, Exception):
                raise outcome
            return outcome

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            with patch("apps.memberships.paystack.time.sleep") as sleep:
                verified = verify_paystack_transaction("MEM-retry-1")

        self.assertEqual(len(calls), 3)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [0.25, 0.5])
        self.assertEqual(verified.status, "success")
        self.assertEqual(verified.reference, "MEM-retry-1")

    def test_verify_stops_after_two_retries(self):
        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=URLError("still offline"),
        ) as open_request:
            with patch("apps.memberships.paystack.time.sleep") as sleep:
                with self.assertRaises(PaystackTransportError):
                    verify_paystack_transaction("MEM-retry-2")

        self.assertEqual(open_request.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    def test_initialize_is_not_retried(self):
        from .paystack import initialize_paystack_transaction

        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=URLError("offline"),
        ) as open_request:
            with self.assertRaises(PaystackTransportError):
                initialize_paystack_transaction(
                    email="reader@example.test",
                    amount_subunits=1525,
                    currency="USD",
                    reference="MEM-init-1",
                    metadata={},
                )
        self.assertEqual(open_request.call_count, 1)

    def test_timeout_constants_use_three_second_connect_and_ten_second_read(self):
        from . import paystack

        self.assertEqual(paystack.PAYSTACK_CONNECT_TIMEOUT_SECONDS, 3)
        self.assertEqual(paystack.PAYSTACK_READ_TIMEOUT_SECONDS, 10)
        connection_obj = paystack._TimeoutHTTPSConnection("api.paystack.co")
        self.assertEqual(connection_obj.timeout, 3)


@override_settings(**PAYSTACK_TEST_SETTINGS)
class PaymentVerificationTransactionSafetyTests(TransactionTestCase):
    def setUp(self):
        self.client = Client()
        self.reader = User.objects.create_user(
            email="reader11@example.test",
            password="Reader-password-123!",
            display_name="Reader Eleven",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly-11",
            price=Decimal("15.25"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("15.25"),
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="MEM-no-lock-1",
            external_reference="MEM-no-lock-1",
            related_membership_plan=self.plan,
        )
        self.client.force_login(self.reader)

    def test_external_verify_call_has_no_open_transaction_or_row_lock(self):
        events = []
        executed_sql = []

        def wrapper(execute, sql, params, many, context):
            executed_sql.append(sql)
            return execute(sql, params, many, context)

        def fake_verify(reference):
            events.append("verify")
            self.assertFalse(connection.in_atomic_block)
            self.assertEqual(connection.savepoint_ids, [])
            upper_sql = [statement.upper() for statement in executed_sql]
            self.assertFalse(
                any("FOR UPDATE" in statement for statement in upper_sql),
                "A row lock was held before the external verification call.",
            )
            self.assertFalse(
                any(statement.strip().startswith("BEGIN") for statement in upper_sql),
                "A database transaction was open before the external verification call.",
            )
            return PaystackVerification(
                status="success",
                reference=reference,
                amount=1525,
                currency="USD",
                customer_email=self.reader.email,
            )

        original_activate = payment_views.process_verified_membership_payment

        def wrapped_activate(*args, **kwargs):
            events.append("activate")
            return original_activate(*args, **kwargs)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            side_effect=fake_verify,
        ), patch(
            "apps.memberships.payment_views.process_verified_membership_payment",
            side_effect=wrapped_activate,
        ), connection.execute_wrapper(wrapper):
            response = self.client.post(
                reverse("payments:payment-verify"),
                json.dumps({"reference": self.payment.internal_reference}),
                content_type="application/json",
            )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(events, ["verify", "activate"])
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertTrue(Membership.objects.filter(reader=self.reader).exists())
