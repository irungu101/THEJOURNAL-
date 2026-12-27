import hashlib
import hmac
import http.client
import json
import re
import time
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPSHandler, HTTPRedirectHandler, Request, build_opener

from django.conf import settings


PAYSTACK_CURRENCY_MINIMUMS = {
    "NGN": Decimal("50.00"),
    "USD": Decimal("2.00"),
    "GHS": Decimal("0.10"),
    "ZAR": Decimal("1.00"),
    "KES": Decimal("3.00"),
    "XOF": Decimal("1.00"),
}
PAYSTACK_CONNECT_TIMEOUT_SECONDS = 3
PAYSTACK_READ_TIMEOUT_SECONDS = 10
PAYSTACK_TIMEOUT_SECONDS = PAYSTACK_READ_TIMEOUT_SECONDS
PAYSTACK_VERIFY_RETRIES = 2
PAYSTACK_RETRY_BACKOFF_SECONDS = (0.25, 0.5)
_REFERENCE_PATTERN = re.compile(r"^[A-Za-z0-9.=-]+$")
_SHA512_HEX_PATTERN = re.compile(r"^[0-9a-f]{128}$")


class PaystackError(Exception):
    http_status = 502
    public_message = "The payment provider could not initialize this payment."
    reason_code = "verify_failed"


class PaystackConfigurationError(PaystackError):
    http_status = 503
    public_message = "Payments are temporarily unavailable."
    reason_code = "verify_configuration_error"


class PaystackRequestError(PaystackError):
    http_status = 400
    public_message = "The membership plan price or currency is not supported."
    reason_code = "verify_invalid_reference"


class PaystackTransportError(PaystackError):
    public_message = "The payment provider could not be reached. Please try again."
    reason_code = "paystack_unreachable"


class PaystackProviderError(PaystackError):
    public_message = "The payment provider rejected the initialization request."
    reason_code = "verify_http_error"


class PaystackTransientProviderError(PaystackProviderError):
    """A provider 5xx response that is safe to retry on an idempotent GET."""


class PaystackResponseError(PaystackError):
    public_message = "The payment provider returned an invalid response."
    reason_code = "verify_invalid_response"


@dataclass(frozen=True)
class PaystackInitialization:
    authorization_url: str
    reference: str
    access_code: str | None


@dataclass(frozen=True)
class PaystackVerification:
    status: str
    reference: str
    amount: int
    currency: str
    customer_email: str | None
    fees: int | None = None


def verify_paystack_webhook_signature(raw_body, *, signature):
    """Verify Paystack's HMAC-SHA512 signature over the raw request body.

    Paystack signs the raw webhook body with the secret API key and sends the
    lowercase hex digest in the X-Paystack-Signature header.
    """
    if not isinstance(raw_body, bytes):
        return False

    secret_key = settings.PAYSTACK_SECRET_KEY
    if not isinstance(secret_key, str) or not secret_key.strip():
        raise PaystackConfigurationError
    if not isinstance(signature, str):
        return False

    signature = signature.strip()
    if not _SHA512_HEX_PATTERN.fullmatch(signature):
        return False
    expected = hmac.new(
        secret_key.strip().encode("utf-8"),
        raw_body,
        hashlib.sha512,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


def _key_mode(key, test_prefix, live_prefix):
    if key.startswith(test_prefix) and len(key) > len(test_prefix):
        return "test"
    if key.startswith(live_prefix) and len(key) > len(live_prefix):
        return "live"
    return None


def validate_paystack_configuration():
    public_key = settings.PAYSTACK_PUBLIC_KEY
    secret_key = settings.PAYSTACK_SECRET_KEY
    if not isinstance(public_key, str) or not isinstance(secret_key, str):
        raise PaystackConfigurationError
    public_key = public_key.strip()
    secret_key = secret_key.strip()
    if not public_key or not secret_key:
        raise PaystackConfigurationError

    public_mode = _key_mode(public_key, "pk_test_", "pk_live_")
    secret_mode = _key_mode(secret_key, "sk_test_", "sk_live_")
    if not public_mode or not secret_mode or public_mode != secret_mode:
        raise PaystackConfigurationError

    base_url = settings.PAYSTACK_BASE_URL
    if not isinstance(base_url, str):
        raise PaystackConfigurationError
    base_url = base_url.strip()
    try:
        parsed = urlsplit(base_url)
        port = parsed.port
    except ValueError as error:
        raise PaystackConfigurationError from error

    if (
        parsed.scheme != "https"
        or parsed.hostname != "api.paystack.co"
        or port not in (None, 443)
        or parsed.username
        or parsed.password
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
    ):
        raise PaystackConfigurationError
    return secret_key


def amount_to_paystack_subunits(amount, currency):
    normalized_currency = str(currency or "").strip().upper()
    minimum = PAYSTACK_CURRENCY_MINIMUMS.get(normalized_currency)
    if minimum is None:
        raise PaystackRequestError

    try:
        decimal_amount = (
            amount if isinstance(amount, Decimal) else Decimal(str(amount))
        )
    except (InvalidOperation, TypeError, ValueError) as error:
        raise PaystackRequestError from error

    if not decimal_amount.is_finite() or decimal_amount < minimum:
        raise PaystackRequestError
    if normalized_currency == "XOF" and decimal_amount != decimal_amount.to_integral_value():
        raise PaystackRequestError

    subunits = decimal_amount * 100
    if subunits != subunits.to_integral_value():
        raise PaystackRequestError
    return int(subunits)


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


class _TimeoutHTTPSConnection(http.client.HTTPSConnection):
    """Connect quickly (3 seconds), then allow 10 seconds to read the reply."""

    def __init__(self, host, port=None, timeout=None, **kwargs):
        super().__init__(
            host,
            port,
            timeout=PAYSTACK_CONNECT_TIMEOUT_SECONDS,
            **kwargs,
        )

    def connect(self):
        super().connect()
        if self.sock is not None:
            self.sock.settimeout(PAYSTACK_READ_TIMEOUT_SECONDS)


class _TimeoutHTTPSHandler(HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_TimeoutHTTPSConnection, req, context=self._context)


def _open_request(request, timeout):
    parsed = urlsplit(request.full_url)
    if (
        parsed.scheme != "https"
        or parsed.hostname != "api.paystack.co"
        or parsed.username
        or parsed.password
        or parsed.port not in (None, 443)
    ):
        raise URLError("Unsupported Paystack endpoint.")
    opener = build_opener(_NoRedirectHandler, _TimeoutHTTPSHandler)
    return opener.open(request, timeout=timeout)


def _request_json(request):
    try:
        with _open_request(request, timeout=PAYSTACK_TIMEOUT_SECONDS) as response:
            response_status = response.getcode()
            if (
                not isinstance(response_status, int)
                or response_status < 200
                or response_status >= 300
            ):
                if isinstance(response_status, int) and response_status >= 500:
                    raise PaystackTransientProviderError
                raise PaystackProviderError
            response_body = response.read(1_048_577)
    except HTTPError as error:
        status_code = error.code
        error.close()
        if isinstance(status_code, int) and status_code >= 500:
            raise PaystackTransientProviderError from None
        raise PaystackProviderError from None
    except (TimeoutError, URLError, OSError):
        raise PaystackTransportError from None

    if len(response_body) > 1_048_576:
        raise PaystackResponseError
    try:
        result = json.loads(response_body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise PaystackResponseError from None
    if not isinstance(result, dict):
        raise PaystackResponseError
    return result


def _request_json_with_retry(request):
    """Retry only idempotent GET verification requests on transient failures."""
    attempt = 0
    while True:
        try:
            return _request_json(request)
        except (PaystackTransportError, PaystackTransientProviderError):
            if attempt >= PAYSTACK_VERIFY_RETRIES:
                raise
            delay = PAYSTACK_RETRY_BACKOFF_SECONDS[
                min(attempt, len(PAYSTACK_RETRY_BACKOFF_SECONDS) - 1)
            ]
            time.sleep(delay)
            attempt += 1


def _is_authorization_url(value):
    if not isinstance(value, str) or not value:
        return False
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError:
        return False
    return bool(
        parsed.scheme == "https"
        and parsed.hostname == "checkout.paystack.com"
        and port in (None, 443)
        and not parsed.username
        and not parsed.password
    )


PAYMENT_CALLBACK_PATHS = {
    "/membership/payment/return",
    "/article-payment/return",
    "/product-payment/return",
    "/event-payment/return",
}


def _is_payment_callback_url(value):
    if not isinstance(value, str):
        return False
    try:
        frontend = urlsplit(settings.FRONTEND_URL)
        callback = urlsplit(value)
        frontend_port = frontend.port
        callback_port = callback.port
    except (AttributeError, TypeError, ValueError):
        return False
    return bool(
        frontend.scheme in ("http", "https")
        and frontend.hostname
        and callback.scheme == frontend.scheme
        and callback.hostname == frontend.hostname
        and callback_port == frontend_port
        and callback.path in PAYMENT_CALLBACK_PATHS
        and not callback.username
        and not callback.password
        and not callback.query
        and not callback.fragment
    )


def initialize_paystack_transaction(
    *,
    email,
    amount_subunits,
    currency,
    reference,
    metadata,
    callback_url=None,
):
    secret_key = validate_paystack_configuration()
    normalized_currency = (
        currency.strip().upper() if isinstance(currency, str) else ""
    )
    minimum = PAYSTACK_CURRENCY_MINIMUMS.get(normalized_currency)
    if (
        not isinstance(email, str)
        or not email.strip()
        or not isinstance(amount_subunits, int)
        or isinstance(amount_subunits, bool)
        or amount_subunits <= 0
        or minimum is None
        or amount_subunits < int(minimum * 100)
        or not isinstance(reference, str)
        or len(reference) > 100
        or not _REFERENCE_PATTERN.fullmatch(reference)
        or (
            callback_url is not None
            and not _is_payment_callback_url(callback_url)
        )
    ):
        raise PaystackRequestError

    payload = {
        "email": email.strip(),
        "amount": str(amount_subunits),
        "currency": normalized_currency,
        "reference": reference,
        "callback_url": callback_url or settings.PAYSTACK_CALLBACK_URL,
        "metadata": json.dumps(metadata, separators=(",", ":"), sort_keys=True),
    }
    request = Request(
        f"{settings.PAYSTACK_BASE_URL.rstrip('/')}/transaction/initialize",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Accept": "application/json",
            "Authorization": f"Bearer {secret_key}",
            "Content-Type": "application/json",
            "User-Agent": "CreatorPlatform/1.0",
        },
        method="POST",
    )

    result = _request_json(request)
    if result.get("status") is not True:
        raise PaystackProviderError
    data = result.get("data")
    if not isinstance(data, dict):
        raise PaystackResponseError

    authorization_url = data.get("authorization_url")
    provider_reference = data.get("reference")
    access_code = data.get("access_code")
    if (
        not _is_authorization_url(authorization_url)
        or not isinstance(provider_reference, str)
        or provider_reference != reference
        or (
            access_code is not None
            and (not isinstance(access_code, str) or not access_code)
        )
    ):
        raise PaystackResponseError

    return PaystackInitialization(
        authorization_url=authorization_url,
        reference=provider_reference,
        access_code=access_code,
    )


def verify_paystack_transaction(reference):
    secret_key = validate_paystack_configuration()
    if (
        not isinstance(reference, str)
        or len(reference) > 100
        or not _REFERENCE_PATTERN.fullmatch(reference)
    ):
        raise PaystackRequestError

    request = Request(
        (
            f"{settings.PAYSTACK_BASE_URL.rstrip('/')}/transaction/verify/"
            f"{quote(reference, safe='')}"
        ),
        headers={
            "Accept": "application/json",
            "Authorization": f"Bearer {secret_key}",
            "User-Agent": "CreatorPlatform/1.0",
        },
        method="GET",
    )
    result = _request_json_with_retry(request)
    if result.get("status") is not True:
        raise PaystackProviderError
    data = result.get("data")
    if not isinstance(data, dict):
        raise PaystackResponseError

    provider_status = data.get("status")
    provider_reference = data.get("reference")
    amount = data.get("amount")
    currency = data.get("currency")
    customer = data.get("customer")
    if (
        not isinstance(provider_status, str)
        or not provider_status.strip()
        or not isinstance(provider_reference, str)
        or not provider_reference
        or not isinstance(amount, int)
        or isinstance(amount, bool)
        or not isinstance(currency, str)
        or len(currency.strip()) != 3
        or not currency.strip().isalpha()
        or (customer is not None and not isinstance(customer, dict))
    ):
        raise PaystackResponseError

    customer_email = customer.get("email") if customer else None
    if customer_email is not None and (
        not isinstance(customer_email, str) or not customer_email.strip()
    ):
        raise PaystackResponseError

    fees = data.get("fees")
    if fees is not None and (
        not isinstance(fees, int) or isinstance(fees, bool) or fees < 0
    ):
        raise PaystackResponseError

    return PaystackVerification(
        status=provider_status.strip().lower(),
        reference=provider_reference,
        amount=amount,
        currency=currency.strip().upper(),
        customer_email=customer_email.strip() if customer_email else None,
        fees=fees,
    )


def refund_paystack_transaction(*, reference, amount_subunits=None):
    secret_key = validate_paystack_configuration()
    if (
        not isinstance(reference, str)
        or len(reference) > 100
        or not _REFERENCE_PATTERN.fullmatch(reference)
    ):
        raise PaystackRequestError
    payload = {"transaction": reference}
    if amount_subunits is not None:
        if (
            not isinstance(amount_subunits, int)
            or isinstance(amount_subunits, bool)
            or amount_subunits <= 0
        ):
            raise PaystackRequestError
        payload["amount"] = str(amount_subunits)
    request = Request(
        f"{settings.PAYSTACK_BASE_URL.rstrip('/')}/refund",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Accept": "application/json",
            "Authorization": f"Bearer {secret_key}",
            "Content-Type": "application/json",
            "User-Agent": "CreatorPlatform/1.0",
        },
        method="POST",
    )
    result = _request_json(request)
    if result.get("status") is not True:
        raise PaystackProviderError
    data = result.get("data")
    if not isinstance(data, dict):
        raise PaystackResponseError
    return data
