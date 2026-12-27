"""Shared limits for list filters, search terms and date ranges."""
from datetime import date, datetime, timedelta

from rest_framework.exceptions import ValidationError

MAX_SEARCH_LENGTH = 100
MAX_DATE_RANGE_DAYS = 366


def clean_search(request, key="search", *, strip_at=False, lower=False):
    value = (request.query_params.get(key) or "").strip()
    if strip_at:
        value = value.lstrip("@")
    value = value[:MAX_SEARCH_LENGTH]
    return value.lower() if lower else value


def _as_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return None


def ensure_date_span(start, end, *, field="date_to"):
    """Reject a range longer than 366 calendar days (both ends included)."""
    if isinstance(start, datetime) and isinstance(end, datetime):
        if end < start:
            raise ValidationError(
                {field: "The end date must be on or after the start date."}
            )
        if end - start > timedelta(days=MAX_DATE_RANGE_DAYS):
            raise ValidationError(
                {field: f"Choose a date range of {MAX_DATE_RANGE_DAYS} days or less."}
            )
        return
    start_date = _as_date(start)
    end_date = _as_date(end)
    if start_date is None or end_date is None:
        return
    if end_date < start_date:
        raise ValidationError({field: "The end date must be on or after the start date."})
    if (end_date - start_date) >= timedelta(days=MAX_DATE_RANGE_DAYS):
        raise ValidationError(
            {field: f"Choose a date range of {MAX_DATE_RANGE_DAYS} days or less."}
        )
