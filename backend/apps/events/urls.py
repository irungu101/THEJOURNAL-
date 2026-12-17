from django.urls import path

from .views import (
    PublicEventDetailView,
    PublicEventListView,
    ReaderTicketOrderListView,
)

app_name = "events"

urlpatterns = [
    path("me/tickets/", ReaderTicketOrderListView.as_view(), name="reader-ticket-orders"),
    path("", PublicEventListView.as_view(), name="public-event-list"),
    path("<slug:slug>/", PublicEventDetailView.as_view(), name="public-event-detail"),
]
