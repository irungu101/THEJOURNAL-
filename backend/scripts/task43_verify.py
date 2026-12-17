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
from apps.products.views import ReaderProductOrderListView
from apps.studio.finance_views import StudioFinancialSummaryView

User = get_user_model()
reader = User.objects.get(email="reader@example.com")
manager = User.objects.get(email="manager@task42.test")

factory = RequestFactory()

# Reader orders
req = factory.get("/api/v1/products/me/orders/")
force_authenticate(req, user=reader)
resp = ReaderProductOrderListView.as_view()(req)
print("READER_ORDERS_STATUS", resp.status_code)
data = resp.data if hasattr(resp, "data") else None
print(json.dumps(data, indent=2, default=str)[:4000])

# Studio finance
req2 = factory.get("/api/v1/studio/finance/")
force_authenticate(req2, user=manager)
resp2 = StudioFinancialSummaryView.as_view()(req2)
print("STUDIO_FINANCE_STATUS", resp2.status_code)
data2 = resp2.data if hasattr(resp2, "data") else None
print(json.dumps(data2, indent=2, default=str)[:6000])
