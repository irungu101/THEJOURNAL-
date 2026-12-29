import os
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent
load_dotenv(BASE_DIR / ".env")

FRONTEND_DIST_DIR = Path(
    os.getenv("FRONTEND_DIST_DIR", str(PROJECT_ROOT / "frontend" / "dist"))
).resolve()


def get_bool_setting(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default

    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ImproperlyConfigured(f"{name} must be a boolean value.")


def parse_database_url(database_url: str) -> dict[str, object]:
    try:
        parsed = urlsplit(database_url)
        port = parsed.port
    except ValueError as exc:
        raise ImproperlyConfigured(
            "DATABASE_URL must be a valid PostgreSQL connection URI."
        ) from exc

    if parsed.scheme not in {"postgres", "postgresql"}:
        raise ImproperlyConfigured(
            "DATABASE_URL must use the postgresql:// scheme."
        )
    if not parsed.hostname or not parsed.username:
        raise ImproperlyConfigured(
            "DATABASE_URL must include a database user and host."
        )
    if parsed.fragment or not parsed.path.strip("/"):
        raise ImproperlyConfigured(
            "DATABASE_URL must include a database name and no fragment."
        )

    database_name = unquote(parsed.path.lstrip("/"))
    if "/" in database_name:
        raise ImproperlyConfigured(
            "DATABASE_URL must contain one database name."
        )

    options = dict(parse_qsl(parsed.query, keep_blank_values=True))
    sslmode = options.get("sslmode", "require").lower()
    if sslmode not in {"require", "verify-ca", "verify-full"}:
        raise ImproperlyConfigured(
            "DATABASE_URL must enable PostgreSQL TLS with sslmode=require "
            "or a stricter mode."
        )
    options["sslmode"] = sslmode
    options.setdefault("connect_timeout", "5")

    # Supabase's transaction pooler (port 6543) must not keep session state or
    # server-side cursors between requests. Session pooler/direct (5432) can
    # reuse connections for a minute.
    using_transaction_pooler = port == 6543
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": database_name,
        "USER": unquote(parsed.username),
        "PASSWORD": unquote(parsed.password or ""),
        "HOST": parsed.hostname,
        "PORT": port or 5432,
        "OPTIONS": options,
        "CONN_MAX_AGE": 0 if using_transaction_pooler else 60,
        "CONN_HEALTH_CHECKS": True,
        "DISABLE_SERVER_SIDE_CURSORS": using_transaction_pooler,
    }


SECRET_KEY = os.getenv("SECRET_KEY", "").strip()
if not SECRET_KEY or SECRET_KEY == "replace-with-a-secret-key":
    raise ImproperlyConfigured(
        "Set SECRET_KEY in backend/.env before starting Django."
    )

DEBUG = get_bool_setting("DEBUG", False)
OWNER_STEP_UP_REQUIRED = get_bool_setting("OWNER_STEP_UP_REQUIRED", True)

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
    if host.strip()
]
RENDER_EXTERNAL_HOSTNAME = os.getenv("RENDER_EXTERNAL_HOSTNAME", "").strip()
if RENDER_EXTERNAL_HOSTNAME and RENDER_EXTERNAL_HOSTNAME not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(RENDER_EXTERNAL_HOSTNAME)
if not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS:
    raise ImproperlyConfigured(
        "ALLOWED_HOSTS must contain explicit hostnames and cannot use '*'."
    )

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").strip().rstrip("/")
EMAIL_BACKEND = os.getenv(
    "EMAIL_BACKEND",
    (
        "django.core.mail.backends.console.EmailBackend"
        if DEBUG
        else "django.core.mail.backends.smtp.EmailBackend"
    ),
)
EMAIL_HOST = os.getenv("EMAIL_HOST", "").strip()
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_TIMEOUT = 10
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "").strip()
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = get_bool_setting("EMAIL_USE_TLS", True)
EMAIL_USE_SSL = get_bool_setting("EMAIL_USE_SSL", False)
if EMAIL_USE_TLS and EMAIL_USE_SSL:
    raise ImproperlyConfigured(
        "EMAIL_USE_TLS and EMAIL_USE_SSL cannot both be enabled."
    )
if EMAIL_PORT < 1 or EMAIL_PORT > 65535:
    raise ImproperlyConfigured("EMAIL_PORT must be between 1 and 65535.")
DEFAULT_FROM_EMAIL = os.getenv(
    "EMAIL_FROM_ADDRESS",
    "noreply@creator-platform.local",
).strip()
ACCOUNT_INVITATION_TIMEOUT = int(
    os.getenv("ACCOUNT_INVITATION_TIMEOUT", str(24 * 60 * 60))
)
PASSWORD_RESET_TIMEOUT = int(
    os.getenv("PASSWORD_RESET_TIMEOUT", str(60 * 60))
)
if ACCOUNT_INVITATION_TIMEOUT <= 0 or PASSWORD_RESET_TIMEOUT <= 0:
    raise ImproperlyConfigured("Account action token timeouts must be positive.")
PAYSTACK_PUBLIC_KEY = os.getenv("PAYSTACK_PUBLIC_KEY", "").strip()
PAYSTACK_SECRET_KEY = os.getenv("PAYSTACK_SECRET_KEY", "").strip()
PAYSTACK_BASE_URL = os.getenv(
    "PAYSTACK_BASE_URL",
    "https://api.paystack.co",
).strip()
frontend_origin = urlsplit(FRONTEND_URL)
if (
    frontend_origin.scheme not in {"http", "https"}
    or not frontend_origin.netloc
    or frontend_origin.username
    or frontend_origin.password
    or frontend_origin.path
    or frontend_origin.query
    or frontend_origin.fragment
    or (not DEBUG and frontend_origin.scheme != "https")
):
    raise ImproperlyConfigured(
        "FRONTEND_URL must be an HTTP(S) origin without a path or credentials "
        "and must use HTTPS in production."
    )

PAYSTACK_CALLBACK_URL = os.getenv("PAYSTACK_CALLBACK_URL", "").strip() or (
    f"{FRONTEND_URL}/membership/payment/return"
)

GOOGLE_OAUTH_CLIENT_ID = os.getenv("GOOGLE_OAUTH_CLIENT_ID", "").strip()
GOOGLE_OAUTH_CLIENT_SECRET = os.getenv("GOOGLE_OAUTH_CLIENT_SECRET", "").strip()
GOOGLE_OAUTH_REDIRECT_URI = os.getenv(
    "GOOGLE_OAUTH_REDIRECT_URI",
    "http://127.0.0.1:8000/api/v1/auth/google/callback/",
).strip()
try:
    frontend_port = frontend_origin.port
    callback_origin = urlsplit(PAYSTACK_CALLBACK_URL)
    callback_port = callback_origin.port
except ValueError as exc:
    raise ImproperlyConfigured(
        "PAYSTACK_CALLBACK_URL must be a valid frontend payment-return URL."
    ) from exc

if (
    callback_origin.scheme != frontend_origin.scheme
    or callback_origin.netloc.casefold() != frontend_origin.netloc.casefold()
    or callback_origin.username
    or callback_origin.password
    or callback_origin.path != "/membership/payment/return"
    or callback_origin.query
    or callback_origin.fragment
    or callback_port != frontend_port
):
    raise ImproperlyConfigured(
        "PAYSTACK_CALLBACK_URL must be the configured frontend payment-return route."
    )

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if not DATABASE_URL or DATABASE_URL == "postgresql://USER@HOST/DATABASE?sslmode=require":
    raise ImproperlyConfigured(
        "Set DATABASE_URL in backend/.env to the Supabase PostgreSQL "
        "Session Pooler URI before starting Django."
    )

DATABASES = {"default": parse_database_url(DATABASE_URL)}

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "apps.accounts.apps.AccountsConfig",
    "apps.core.apps.CoreConfig",
    "apps.articles.apps.ArticlesConfig",
    "apps.events.apps.EventsConfig",
    "apps.memberships.apps.MembershipsConfig",
    "apps.products.apps.ProductsConfig",
    "apps.promotions.apps.PromotionsConfig",
    "apps.studio.apps.StudioConfig",
    "apps.community.apps.CommunityConfig",
    "apps.rewards.apps.RewardsConfig",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.core.logging_json.RequestIdMiddleware",
    "apps.core.middleware.DeliverySecurityMiddleware",
    "apps.core.middleware.ServiceUnavailableMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.accounts.middleware.BanEnforcementMiddleware",
    "apps.accounts.middleware.MfaEnforcementMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "account_login": "10/hour",
        "account_registration": "10/hour",
        "account_username_check": "60/min",
        "account_google": "60/min",
        "account_sensitive": "10/hour",
        "account_invitation_redeem": "10/hour",
        "account_password_reset_request": "5/hour",
        "account_password_reset_confirm": "10/hour",
        "newsletter_subscribe": "5/hour",
        "newsletter_action": "10/hour",
        "payment_initialize": "30/hour",
        "studio_payment_reverify": "60/hour",
        "contact": "5/hour",
        "public_verify": "60/min",
    },
}

# SENSITIVE LIMITS (login, signup, password reset, payments) survive a worker
# restart, so they use the database cache in production. Public caches and the
# gentle limits stay in process memory: no database write on every request.
RATE_LIMIT_CACHE_BACKEND = os.getenv(
    "RATE_LIMIT_CACHE_BACKEND",
    (
        "django.core.cache.backends.locmem.LocMemCache"
        if DEBUG
        else "django.core.cache.backends.db.DatabaseCache"
    ),
).strip()
RATE_LIMIT_CACHE_LOCATION = os.getenv(
    "RATE_LIMIT_CACHE_LOCATION",
    "creator_platform_throttle_cache",
).strip()
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "creator-platform-public-cache",
        "TIMEOUT": 45,
        "OPTIONS": {"MAX_ENTRIES": 2000},
    },
    "rate_limit": {
        "BACKEND": RATE_LIMIT_CACHE_BACKEND,
        "LOCATION": RATE_LIMIT_CACHE_LOCATION,
        "TIMEOUT": 3600,
    },
}

# Transactional email is best effort: failures are logged, not raised, and
# production sends after the database commit so a rollback never mails.
EMAIL_ON_COMMIT = get_bool_setting("EMAIL_ON_COMMIT", not DEBUG)

FRONTEND_ORIGINS = [FRONTEND_URL]
if DEBUG and frontend_origin.hostname in {"localhost", "127.0.0.1"}:
    loopback_alias = (
        "127.0.0.1" if frontend_origin.hostname == "localhost" else "localhost"
    )
    port_suffix = f":{frontend_port}" if frontend_port else ""
    FRONTEND_ORIGINS.append(
        f"{frontend_origin.scheme}://{loopback_alias}{port_suffix}"
    )

FRONTEND_HOST = frontend_origin.hostname or ""
if FRONTEND_HOST and FRONTEND_HOST not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(FRONTEND_HOST)

CORS_ALLOWED_ORIGINS = FRONTEND_ORIGINS
CORS_ALLOW_CREDENTIALS = True
CORS_URLS_REGEX = r"^/api/.*$"
CSRF_TRUSTED_ORIGINS = list(FRONTEND_ORIGINS)
if RENDER_EXTERNAL_HOSTNAME:
    render_origin = f"https://{RENDER_EXTERNAL_HOSTNAME}"
    if render_origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(render_origin)

# Path of the Django admin. Change it with ADMIN_URL_PATH if needed; the
# default keeps the existing /admin/ path working.
ADMIN_URL_PATH = os.getenv("ADMIN_URL_PATH", "admin/").strip().strip("/") or "admin"
if any(char in ADMIN_URL_PATH for char in "/\\ ."):
    raise ImproperlyConfigured("ADMIN_URL_PATH must be a single URL segment.")

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
WHITENOISE_ROOT = FRONTEND_DIST_DIR
WHITENOISE_INDEX_FILE = False
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
    },
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_AGE = 14 * 24 * 60 * 60
SESSION_SAVE_EVERY_REQUEST = True
AUTH_PROGRESSIVE_DELAY_BASE = float(os.getenv("AUTH_PROGRESSIVE_DELAY_BASE", "0.25"))
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin-allow-popups"
X_FRAME_OPTIONS = "DENY"
SECURE_HSTS_SECONDS = int(os.getenv("SECURE_HSTS_SECONDS", "3600"))
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SECURE_HSTS_PRELOAD = False

# CSP starts as report-only so nothing breaks. Set CSP_ENFORCE=true later.
CSP_ENFORCE = get_bool_setting("CSP_ENFORCE", False)
CONTENT_SECURITY_POLICY = "; ".join(
    [
        "default-src 'self'",
        (
            "script-src 'self' 'unsafe-inline' https://js.paystack.co "
            "https://checkout.paystack.com https://accounts.google.com "
            "https://apis.google.com https://www.qaladesk.com "
            "https://*.qaladesk.com"
        ),
        (
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com "
            "https://www.qaladesk.com https://*.qaladesk.com"
        ),
        "font-src 'self' data: https://fonts.gstatic.com",
        (
            "img-src 'self' data: blob: https://*.supabase.co https://*.supabase.in "
            "https://www.qaladesk.com https://*.qaladesk.com"
        ),
        (
            "connect-src 'self' https://api.paystack.co https://accounts.google.com "
            "https://oauth2.googleapis.com https://*.supabase.co https://*.supabase.in "
            "https://www.qaladesk.com https://*.qaladesk.com"
        ),
        (
            "frame-src 'self' https://checkout.paystack.com https://accounts.google.com "
            "https://www.qaladesk.com https://*.qaladesk.com"
        ),
        "frame-ancestors 'none'",
        "base-uri 'self'",
        (
            "form-action 'self' https://checkout.paystack.com "
            "https://accounts.google.com"
        ),
        "object-src 'none'",
        "worker-src 'self' blob:",
    ]
)
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = get_bool_setting("SECURE_SSL_REDIRECT", True)
    SECURE_REDIRECT_EXEMPT = [r"^health/?$"]

REWARD_REDEEM_PER_HOUR = 10

TURNSTILE_SITE_KEY = os.getenv("TURNSTILE_SITE_KEY", "")
TURNSTILE_SECRET_KEY = os.getenv("TURNSTILE_SECRET_KEY", "")


LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {
        "redact_secrets": {"()": "apps.core.logging_filters.RedactSecretsFilter"},
    },
    "formatters": {
        "json": {"()": "apps.core.logging_json.JsonFormatter"},
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "filters": ["redact_secrets"],
            "formatter": "json",
        },
    },
    "root": {"handlers": ["console"], "level": os.getenv("LOG_LEVEL", "INFO").upper()},
}
