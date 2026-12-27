from django.http import HttpResponse
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager

from .verification import (
    STAFF_CHECK_NOTICE,
    build_order_pass_pdf,
    build_receipt_pdf,
    build_ticket_pdf,
    build_ticket_png,
    is_staff_checker,
    qr_svg,
    receipt_owned_by,
    resolve_public_code,
    staff_action,
    staff_lookup,
    verification_url,
)


class PublicVerifyView(APIView):
    permission_classes = (AllowAny,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_verify"

    def get(self, request, code):
        result = resolve_public_code(code, request)
        if result is None:
            return Response(
                {"valid": False, "detail": "Not found", "message": "Not found"},
                status=404,
            )
        can_check = is_staff_checker(request.user)
        result["can_check"] = can_check
        if not can_check and result["kind"] in ("ticket", "order"):
            result["notice"] = STAFF_CHECK_NOTICE
        return Response(result)


class VerifyQrView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    def get(self, request, code):
        svg = qr_svg(verification_url(code, request))
        response = HttpResponse(svg, content_type="image/svg+xml")
        response["Cache-Control"] = "public, max-age=3600"
        return response


class StudioVerifyView(APIView):
    permission_classes = (IsPublicationManager,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "studio_payment_reverify"

    def get(self, request):
        code = str(request.query_params.get("code", "")).strip()
        result = staff_lookup(code)
        if result is None:
            return Response({"detail": "Not found"}, status=404)
        return Response(result)

    def post(self, request):
        code = str(request.data.get("code", "")).strip()
        action = str(request.data.get("action", "")).strip().lower()
        http_status, payload = staff_action(code, action, request.user)
        return Response(payload, status=http_status)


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
