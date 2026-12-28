from django.urls import path

from .views import (
    PublicEventCalendarView,
    PublicEventDetailView,
    PublicEventListView,
    ReaderTicketOrderDetailView,
    ReaderTicketOrderListView,
    ReaderTicketResendView,
)

app_name = "events"

urlpatterns = [
    path("me/tickets/", ReaderTicketOrderListView.as_view(), name="reader-ticket-orders"),
    path("me/tickets/<int:pk>/", ReaderTicketOrderDetailView.as_view(), name="reader-ticket-detail"),
    path("me/tickets/<int:pk>/resend/", ReaderTicketResendView.as_view(), name="reader-ticket-resend"),
    path("", PublicEventListView.as_view(), name="public-event-list"),
    path("<slug:slug>/", PublicEventDetailView.as_view(), name="public-event-detail"),
    path("<slug:slug>/calendar.ics/", PublicEventCalendarView.as_view(), name="public-event-calendar"),
    path("<slug:slug>/ics/", PublicEventCalendarView.as_view(), name="public-event-ics"),
]
