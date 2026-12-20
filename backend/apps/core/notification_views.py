from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Notification


def serialize(notification):
    return {
        "id": notification.id,
        "kind": notification.kind,
        "text": notification.text,
        "link": notification.link,
        "read": notification.read,
        "created_at": notification.created_at,
    }


class NotificationListView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        queryset = Notification.objects.filter(user=request.user).order_by("-created_at", "-id")
        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            page = 1
        page_size = 30
        start = (page - 1) * page_size
        rows = list(queryset[start : start + page_size + 1])
        has_more = len(rows) > page_size
        return Response(
            {
                "results": [serialize(row) for row in rows[:page_size]],
                "unread_count": queryset.filter(read=False).count(),
                "has_more": has_more,
                "page": page,
            }
        )


class NotificationCountView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        unread = Notification.objects.filter(user=request.user, read=False).count()
        return Response({"unread_count": unread})


class NotificationReadView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        notification = Notification.objects.filter(pk=pk, user=request.user).first()
        if notification is None:
            return Response({"detail": "Notification not found."}, status=404)
        if not notification.read:
            notification.read = True
            notification.save(update_fields=["read"])
        return Response({"id": notification.id, "read": True})


class NotificationReadAllView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        updated = Notification.objects.filter(user=request.user, read=False).update(read=True)
        return Response({"marked_read": updated})
