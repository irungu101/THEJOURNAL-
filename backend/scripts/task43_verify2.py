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
from apps.memberships.payment_views import ProductOrderVerifyView

User = get_user_model()
reader = User.objects.get(email="reader@example.com")
factory = RequestFactory()
req = factory.post("/api/v1/payments/product/verify/", {"reference": "PRD-20261217101430-0c5c850d8143b936"}, format="json")
force_authenticate(req, user=reader)
resp = ProductOrderVerifyView.as_view()(req)
print("VERIFY_STATUS", resp.status_code)
print(json.dumps(resp.data, indent=2, default=str))
