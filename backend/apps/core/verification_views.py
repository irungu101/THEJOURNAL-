from django.http import HttpResponse
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from apps.core.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import (
    IsPublicationManager,
    IsPublicationOwnerOrSuperuser,
)

from .verification import (
    STAFF_CHECK_NOTICE,
    build_order_pass_pdf,
    build_receipt_pdf,
    build_ticket_pdf,
    build_ticket_png,
    is_staff_checker,
    qr_svg,
    receipt_owned_by,
    verification_url,
)
from .verification_resolve import (
    log_lookup,
    repair_codes,
    resolve_public_code,
    staff_action,
    staff_lookup,
)


class PublicVerifyView(APIView):
    permission_classes = (AllowAny,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_verify"

    def get(self, request, code):
        http_status, result = resolve_public_code(code, request)
        can_check = is_staff_checker(request.user)
        result["can_check"] = can_check
        if not can_check and result.get("kind") in ("ticket", "order"):
            result["notice"] = STAFF_CHECK_NOTICE
        return Response(result, status=http_status)


class VerifyQrView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    def get(self, request, code):
        svg = qr_svg(verification_url(code, request))
        response = HttpResponse(svg, content_type="image/svg+xml")
        response["Cache-Control"] = "public, max-age=3600"
        return response


class StudioVerifyView(APIView):
    permission_classes = (AllowAny,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "studio_payment_reverify"

    def _check_role(self, request):
        if not request.user.is_authenticated:
            log_lookup("sign_in_needed", None, audience="staff")
            return Response(
                {
                    "code": "sign_in_needed",
                    "reason": "sign_in_needed",
                    "detail": "Sign in as the owner or staff to scan codes.",
                },
                status=401,
            )
        if not is_staff_checker(request.user):
            log_lookup("forbidden", None, audience="staff")
            return Response(
                {
                    "code": "forbidden",
                    "reason": "forbidden",
                    "detail": "Only the owner or staff can scan codes.",
                },
                status=403,
            )
        return None

    def get(self, request):
        denied = self._check_role(request)
        if denied is not None:
            return denied
        code = str(request.query_params.get("code", "")).strip()
        event_id = request.query_params.get("event")
        try:
            event_id = int(event_id) if event_id not in (None, "") else None
        except (TypeError, ValueError):
            event_id = None
        http_status, result = staff_lookup(code, event_id=event_id)
        return Response(result, status=http_status)

    def post(self, request):
        denied = self._check_role(request)
        if denied is not None:
            return denied
        code = str(request.data.get("code", "")).strip()
        action = str(request.data.get("action", "")).strip().lower()
        event_id = request.data.get("event")
        try:
            event_id = int(event_id) if event_id not in (None, "") else None
        except (TypeError, ValueError):
            event_id = None
        http_status, payload = staff_action(
            code, action, request.user, event_id=event_id
        )
        return Response(payload, status=http_status)


class RepairCodesView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request):
        repaired = repair_codes()
        log_lookup("repair_codes", None, audience="owner", action="repair")
        return Response(
            {
                **repaired,
                "detail": (
                    "Codes repaired: "
                    f"{repaired['tickets']} tickets, "
                    f"{repaired['orders']} orders, "
                    f"{repaired['receipts']} receipts."
                ),
            }
        )


class ReceiptPdfView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, reference):
        built = build_receipt_pdf(reference, request.user, request)
        if built is None:
            return Response({"detail": "Receipt not found."}, status=404)
        pdf_bytes, filename = built
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        safe_name = "".join(
            char for char in filename if char.isalnum() or char in "._-"
        )
        response["Content-Disposition"] = f'attachment; filename="{safe_name}"'
        response["Cache-Control"] = "private, no-store"
        return response


class TicketPdfView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        from apps.events.models import EventTicketOrder

        order = (
            EventTicketOrder.objects.select_related("event", "ticket_type")
            .prefetch_related("tickets")
            .filter(pk=pk)
            .first()
        )
        if order is None or not receipt_owned_by(order, request.user):
            return Response({"detail": "Ticket not found."}, status=404)
        pdf_bytes = build_ticket_pdf(order, request)
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = (
            f'attachment; filename="ticket-{order.pk}.pdf"'
        )
        response["Cache-Control"] = "private, no-store"
        return response


class TicketPngView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        from apps.events.models import EventTicketOrder

        order = (
            EventTicketOrder.objects.select_related("event", "ticket_type")
            .prefetch_related("tickets")
            .filter(pk=pk)
            .first()
        )
        if order is None or not receipt_owned_by(order, request.user):
            return Response({"detail": "Ticket not found."}, status=404)
        ticket = None
        ticket_id = request.query_params.get("ticket")
        if ticket_id:
            ticket = order.tickets.filter(pk=ticket_id).first()
        if ticket is None:
            ticket = order.tickets.order_by("ticket_index").first()
        png_bytes = build_ticket_png(order, request, ticket)
        response = HttpResponse(png_bytes, content_type="image/png")
        index = (ticket.ticket_index + 1) if ticket else 1
        response["Content-Disposition"] = (
            f'attachment; filename="ticket-{order.pk}-{index}.png"'
        )
        response["Cache-Control"] = "private, no-store"
        return response


class OrderPassPdfView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, pk):
        from apps.products.models import Order

        order = (
            Order.objects.prefetch_related("items").filter(pk=pk).first()
        )
        if order is None or not receipt_owned_by(order, request.user):
            return Response({"detail": "Order not found."}, status=404)
        pdf_bytes = build_order_pass_pdf(order, request)
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = (
            f'attachment; filename="pass-{order.order_number}.pdf"'
        )
        response["Cache-Control"] = "private, no-store"
        return response
