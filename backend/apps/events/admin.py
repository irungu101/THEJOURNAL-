from django.contrib import admin

from .models import Event, TicketType


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ("title", "slug", "status", "start_at", "end_at", "delivery_mode")
    list_filter = ("status", "delivery_mode")
    search_fields = ("title", "venue", "location")


@admin.register(TicketType)
class TicketTypeAdmin(admin.ModelAdmin):
    list_display = ("name", "event", "price", "currency", "quantity_available", "is_active")
    list_filter = ("is_active", "currency")
    search_fields = ("name", "event__title")
