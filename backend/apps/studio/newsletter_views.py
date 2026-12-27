import csv
from apps.core.security.sanitize import SafeCsvWriter
import logging
import smtplib

from django.core.exceptions import ImproperlyConfigured
from django.http import HttpResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser

from .models import NewsletterActionToken, NewsletterSubscriber
from .newsletter import (
    NewsletterActionError,
    complete_newsletter_action,
    request_newsletter_subscription,
)
from .serializers import (
    NewsletterActionTokenSerializer,
    NewsletterSubscriberEmailSerializer,
)

logger = logging.getLogger(__name__)


@method_decorator(csrf_protect, name="dispatch")
class NewsletterSubscribeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "newsletter_subscribe"

    def post(self, request):
        serializer = NewsletterSubscriberEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            request_newsletter_subscription(serializer.validated_data["email"])
        except (
            ImproperlyConfigured,
            OSError,
            RuntimeError,
            smtplib.SMTPException,
        ):
            logger.exception("Newsletter subscription confirmation could not be sent.")
            return Response(
                {"detail": "Subscription confirmation could not be sent. Please try again later."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            {
                "detail": (
                    "If this address can receive newsletter email, confirmation "
                    "instructions have been sent."
                )
            },
            status=status.HTTP_202_ACCEPTED,
        )


class NewsletterActionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "newsletter_action"

    purpose = None
    success_detail = ""

    def post(self, request):
        serializer = NewsletterActionTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            complete_newsletter_action(
                serializer.validated_data["token"],
                self.purpose,
            )
        except NewsletterActionError:
            return Response(
                {"detail": "This newsletter link is invalid, expired or already used."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"detail": self.success_detail})


@method_decorator(csrf_protect, name="dispatch")
class NewsletterConfirmView(NewsletterActionView):
    purpose = NewsletterActionToken.Purpose.CONFIRM_SUBSCRIPTION
    success_detail = "Your newsletter subscription is confirmed."


@method_decorator(csrf_protect, name="dispatch")
@method_decorator(csrf_protect, name="dispatch")
class NewsletterUnsubscribeView(NewsletterActionView):
    purpose = NewsletterActionToken.Purpose.UNSUBSCRIBE
    success_detail = "You have been unsubscribed from the newsletter."


class StudioNewsletterSubscriberExportView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = (
            'attachment; filename="newsletter-subscribers.csv"'
        )
        writer = SafeCsvWriter(csv.writer(response))
        writer.writerow(
            ("email", "status", "requested_at", "confirmed_at", "unsubscribed_at")
        )
        for subscriber in NewsletterSubscriber.objects.order_by("email").iterator():
            email = subscriber.email
            if email.startswith(("=", "+", "-", "@")):
                email = f"'{email}"
            writer.writerow(
                (
                    email,
                    subscriber.status,
                    subscriber.requested_at.isoformat(),
                    subscriber.confirmed_at.isoformat()
                    if subscriber.confirmed_at
                    else "",
                    subscriber.unsubscribed_at.isoformat()
                    if subscriber.unsubscribed_at
                    else "",
                )
            )
        return response
