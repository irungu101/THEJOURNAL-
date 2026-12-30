from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser
from apps.core.throttling import ScopedRateThrottle

from .models import ContactMessage, SiteSettings


def _send_owner_notice(contact):
    """ONE optional plain-text notice to the owner. Never blocks or fails."""
    try:
        owner_email = (SiteSettings.load().owner_notification_email or "").strip()
        if not owner_email:
            return False
        from django.core.mail import send_mail

        from .email import run_email_safely

        body = (
            "You have a new message from the contact page.\n\n"
            f"From: {contact.name} <{contact.email}>\n"
            f"Subject: {contact.subject or '(none)'}\n\n"
            f"{contact.message}\n"
        )
        return run_email_safely(
            lambda: send_mail(
                "New message from the contact page",
                body,
                getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@thejournal.local"),
                [owner_email],
                fail_silently=False,
            ),
            context="contact message notice",
        )
    except Exception:
        return False


class ContactMessageSerializer(serializers.ModelSerializer):
    website = serializers.CharField(required=False, allow_blank=True, write_only=True)
    turnstile_token = serializers.CharField(
        required=False, allow_blank=True, write_only=True
    )

    class Meta:
        model = ContactMessage
        fields = ("name", "email", "subject", "message", "website", "turnstile_token")

    def validate_name(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter your name.")
        if len(value) > 120:
            raise serializers.ValidationError("Keep your name under 120 characters.")
        return value

    def validate_email(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter your email address.")
        try:
            validate_email(value)
        except DjangoValidationError:
            raise serializers.ValidationError("Enter a valid email address.") from None
        return value

    def validate_subject(self, value):
        value = (value or "").strip()
        if len(value) > 200:
            raise serializers.ValidationError("Keep the subject under 200 characters.")
        return value

    def validate_message(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter your message.")
        if len(value) > 5000:
            raise serializers.ValidationError("Keep your message under 5000 characters.")
        return value


class ContactMessageView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "contact"

    def post(self, request):
        serializer = ContactMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        # Honeypot: pretend success and save nothing.
        if (data.get("website") or "").strip():
            return Response({"detail": "Your message has been sent."}, status=201)
        from apps.accounts.turnstile import (
            turnstile_enabled,
            verify_turnstile,
        )

        if turnstile_enabled():
            token = (data.get("turnstile_token") or "").strip()
            if not token or not verify_turnstile(token, request.META.get("REMOTE_ADDR")):
                return Response(
                    {"detail": "Please complete the human check and try again."},
                    status=400,
                )
        contact = ContactMessage.objects.create(
            name=data["name"],
            email=data["email"],
            subject=data.get("subject", ""),
            message=data["message"],
            status="PENDING",
        )
        _send_owner_notice(contact)
        return Response({"detail": "Your message has been sent."}, status=201)


class StudioContactMessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactMessage
        fields = (
            "id",
            "name",
            "email",
            "subject",
            "message",
            "status",
            "owner_note",
            "created_at",
        )
        read_only_fields = ("id", "name", "email", "subject", "message", "created_at")


class StudioContactMessageListView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        queryset = ContactMessage.objects.all()
        status_filter = str(request.query_params.get("status", "")).strip().upper()
        if status_filter in ("PENDING", "READ", "ARCHIVED"):
            queryset = queryset.filter(status=status_filter)
        else:
            queryset = queryset.exclude(status="ARCHIVED")
        search = str(request.query_params.get("search", "")).strip()
        if search:
            from django.db.models import Q

            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(email__icontains=search)
                | Q(subject__icontains=search)
                | Q(message__icontains=search)
            )
        rows = StudioContactMessageSerializer(queryset[:200], many=True).data
        return Response(
            {
                "results": rows,
                "unread_count": ContactMessage.objects.filter(status="PENDING").count(),
            }
        )


class StudioContactMessageDetailView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get_object(self, pk):
        return ContactMessage.objects.filter(pk=pk).first()

    def patch(self, request, pk):
        message = self.get_object(pk)
        if message is None:
            return Response({"detail": "Message not found."}, status=404)
        allowed = {"status", "owner_note"}
        unexpected = set(request.data) - allowed
        if unexpected:
            raise serializers.ValidationError(
                {field: "This field is not accepted." for field in sorted(unexpected)}
            )
        if "status" in request.data:
            status_value = str(request.data.get("status") or "").upper()
            if status_value not in ("PENDING", "READ", "ARCHIVED"):
                raise serializers.ValidationError({"status": "Choose a valid status."})
            message.status = status_value
        if "owner_note" in request.data:
            note = str(request.data.get("owner_note") or "").strip()
            if len(note) > 2000:
                raise serializers.ValidationError(
                    {"owner_note": "Keep the note under 2000 characters."}
                )
            message.owner_note = note
        message.save(update_fields=["status", "owner_note"])
        return Response(StudioContactMessageSerializer(message).data)

    def delete(self, request, pk):
        message = self.get_object(pk)
        if message is None:
            return Response({"detail": "Message not found."}, status=404)
        message.delete()
        return Response(status=204)


class StudioContactUnreadCountView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        return Response(
            {"unread_count": ContactMessage.objects.filter(status="PENDING").count()}
        )
