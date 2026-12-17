import os, sys, json
from pathlib import Path
BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.task41_postgres_settings")
os.environ.setdefault("AUTH_TEST_FRONTEND_URL", "http://localhost:5174")
os.environ.setdefault("PAYSTACK_CALLBACK_URL", "http://localhost:5174/membership/payment/return")

import django
django.setup()

from django.test import RequestFactory
from django.contrib.auth import get_user_model
from rest_framework.test import force_authenticate
from apps.events.views import ReaderTicketOrderListView, StudioEventSettlementView
from apps.memberships.payment_views import EventTicketVerifyView
from apps.studio.finance_views import StudioFinancialSummaryView

User = get_user_model()
reader = User.objects.get(email="reader@example.com")
manager = User.objects.get(email="manager@task42.test")
factory = RequestFactory()
ref = "TKT-20261217103037-abc8a82d8a79d542"

# Reader ticket history
req = factory.get("/api/v1/events/me/tickets/")
force_authenticate(req, user=reader)
resp = ReaderTicketOrderListView.as_view()(req)
print("READER_TICKETS_STATUS", resp.status_code)
items = resp.data.get("results", resp.data)
found = [x for x in items if x.get("transactionReference") == ref or x.get("transaction_reference") == ref]
print("found our ticket order:", bool(found))
if found:
    print(json.dumps(found[0], indent=2, default=str)[:2500])

# Event verify
req2 = factory.post("/api/v1/payments/event/verify/", {"reference": ref}, format="json")
force_authenticate(req2, user=reader)
resp2 = EventTicketVerifyView.as_view()(req2)
print("EVENT_VERIFY_STATUS", resp2.status_code)
print(json.dumps(resp2.data, indent=2, default=str))

# Studio settlement
req3 = factory.get("/api/v1/studio/events/2/settlement/")
force_authenticate(req3, user=manager)
resp3 = StudioEventSettlementView.as_view()(req3, event_id=2)
print("STUDIO_SETTLEMENT_STATUS", resp3.status_code)
print(json.dumps(resp3.data, indent=2, default=str)[:2500])

# Studio finance
req4 = factory.get("/api/v1/studio/finance/")
force_authenticate(req4, user=manager)
resp4 = StudioFinancialSummaryView.as_view()(req4)
print("STUDIO_FINANCE_STATUS", resp4.status_code)
print(json.dumps(resp4.data.get("categories", {}).get("event_tickets"), indent=2, default=str))
