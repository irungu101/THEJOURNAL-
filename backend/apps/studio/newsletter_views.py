import csv
import logging
import smtplib

from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager

from .models import (
    NewsletterActionToken,
    NewsletterCampaign,
    NewsletterSubscriber,
)
from .newsletter import (
    NewsletterActionError,
    NewsletterCampaignError,
    complete_newsletter_action,
    request_newsletter_subscription,
    send_newsletter_campaign,
)
from .serializers import (
    NewsletterActionTokenSerializer,
    NewsletterCampaignSerializer,
    NewsletterSubscriberEmailSerializer,
    NewsletterSubscriberSerializer,
)
from .views import StudioPagination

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
class NewsletterUnsubscribeView(NewsletterActionView):
    purpose = NewsletterActionToken.Purpose.UNSUBSCRIBE
    success_detail = "You have been unsubscribed from the newsletter."


class StudioNewsletterSubscriberListView(ListAPIView):
    permission_classes = (IsPublicationManager,)
    serializer_class = NewsletterSubscriberSerializer
    pagination_class = StudioPagination

    def get_queryset(self):
        queryset = NewsletterSubscriber.objects.all()
        status_filter = self.request.query_params.get("status", "").strip().upper()
        if status_filter not in ("", *NewsletterSubscriber.Status.values):
            raise serializers.ValidationError(
                {"status": "Choose pending, active or unsubscribed."}
            )
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        search = self.request.query_params.get("search", "").strip()
        if search:
            queryset = queryset.filter(email__icontains=search)
        return queryset


class StudioNewsletterSubscriberCreateView(APIView):
    permission_classes = (IsPublicationManager,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request):
        serializer = NewsletterSubscriberEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            subscriber = request_newsletter_subscription(
                serializer.validated_data["email"]
            )
        except (
            ImproperlyConfigured,
            OSError,
            RuntimeError,
            smtplib.SMTPException,
        ):
            logger.exception(
                "Newsletter opt-in confirmation could not be sent by a manager."
            )
            return Response(
                {"detail": "The opt-in confirmation could not be sent."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            NewsletterSubscriberSerializer(subscriber).data,
            status=status.HTTP_202_ACCEPTED,
        )


class StudioNewsletterSubscriberRemoveView(APIView):
    permission_classes = (IsPublicationManager,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request, pk):
        if request.data:
            return Response(
                {"detail": "Unsubscribing a managed address does not accept a request body."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            try:
                subscriber = NewsletterSubscriber.objects.select_for_update().get(
                    pk=pk
                )
            except NewsletterSubscriber.DoesNotExist:
                return Response(
                    {"detail": "Newsletter subscriber was not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            now = timezone.now()
            subscriber.status = NewsletterSubscriber.Status.UNSUBSCRIBED
            subscriber.unsubscribed_at = now
            subscriber.save(
                update_fields=("status", "unsubscribed_at", "updated_at")
            )
            NewsletterActionToken.objects.filter(
                subscriber=subscriber,
                purpose=NewsletterActionToken.Purpose.CONFIRM_SUBSCRIPTION,
                consumed_at__isnull=True,
            ).update(consumed_at=now)
        return Response(NewsletterSubscriberSerializer(subscriber).data)


class StudioNewsletterSubscriberExportView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = (
            'attachment; filename="newsletter-subscribers.csv"'
        )
        writer = csv.writer(response)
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


class StudioNewsletterCampaignListView(ListAPIView):
    permission_classes = (IsPublicationManager,)
    serializer_class = NewsletterCampaignSerializer
    pagination_class = StudioPagination
    queryset = NewsletterCampaign.objects.select_related("draft").all()


class StudioNewsletterCampaignSendView(APIView):
    permission_classes = (IsPublicationManager,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request, draft_id):
        if request.data:
            return Response(
                {"detail": "Campaign sending does not accept a request body."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            campaign = send_newsletter_campaign(draft_id, request.user)
        except NewsletterCampaignError as exc:
            status_code = (
                status.HTTP_404_NOT_FOUND
                if str(exc) == "Newsletter draft was not found."
                else status.HTTP_409_CONFLICT
            )
            return Response({"detail": str(exc)}, status=status_code)
        return Response(
            NewsletterCampaignSerializer(campaign).data,
            status=status.HTTP_201_CREATED,
        )
