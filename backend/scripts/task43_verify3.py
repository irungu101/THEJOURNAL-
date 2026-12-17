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
from apps.memberships.views import CreatorPaymentTransactionListView

User = get_user_model()
manager = User.objects.get(email="manager@task42.test")
factory = RequestFactory()
req = factory.get("/api/v1/memberships/creator/transactions/?transaction_type=PRODUCT_PURCHASE")
force_authenticate(req, user=manager)
resp = CreatorPaymentTransactionListView.as_view()(req)
print("STATUS", resp.status_code)
items = resp.data.get("results", resp.data)
found = [x for x in items if x.get("internal_reference") == "PRD-20261217101430-0c5c850d8143b936"]
print("found our transaction:", bool(found))
if found:
    print(json.dumps(found[0], indent=2, default=str))
print("total results:", len(items))
