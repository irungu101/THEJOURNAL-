import re

from django.apps import apps

USERNAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{2,19}$")
MENTION_RE = re.compile(r"(?:^|\s)@([A-Za-z][A-Za-z0-9_]{2,19})")

RESERVED_USERNAMES = {
    "admin",
    "administrator",
    "owner",
    "staff",
    "support",
    "creator",
    "moderator",
    "mod",
    "journal",
    "thejournal",
    "official",
    "system",
    "root",
    "superuser",
    "editor",
    "help",
    "rewards",
    "payments",
    "shop",
    "community",
    "events",
    "studio",
    "membership",
    "member",
    "everyone",
    "here",
    "channel",
    "me",
    "you",
    "null",
    "undefined",
}

INVALID_MESSAGE = (
    "Choose a username with 3 to 20 letters, numbers, or underscores, "
    "starting with a letter."
)
RESERVED_MESSAGE = "That username is reserved. Please choose another."
TAKEN_MESSAGE = "That username is already taken. Try another."


def normalize_username(value):
    return str(value or "").strip().lower()


def validate_username(value):
    username = str(value or "").strip()
    if not USERNAME_RE.match(username):
        return INVALID_MESSAGE
    if username.lower() in RESERVED_USERNAMES:
        return RESERVED_MESSAGE
    return None


def username_taken(username, exclude_user_id=None):
    User = apps.get_model("accounts", "User")
    queryset = User.objects.filter(username_normalized=normalize_username(username))
    if exclude_user_id is not None:
        queryset = queryset.exclude(pk=exclude_user_id)
    return queryset.exists()


def _sanitize_base(value):
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "", str(value or ""))
    cleaned = cleaned[:16]
    if not cleaned or not cleaned[0].isalpha():
        cleaned = f"member{cleaned}" if cleaned else "member"
    return cleaned[:16]


def generate_username_suggestion(display_name="", email="", exclude_user_id=None):
    User = apps.get_model("accounts", "User")
    raw_display = str(display_name or "").strip()
    local_part = str(email or "").split("@")[0]
    base = _sanitize_base(raw_display or local_part or "member")
    candidate = base
    suffix = 1
    while (
        normalize_username(candidate) in RESERVED_USERNAMES
        or (len(candidate) < 3)
        or User.objects.filter(username_normalized=normalize_username(candidate))
        .exclude(pk=exclude_user_id)
        .exists()
    ):
        suffix += 1
        tail = str(suffix)
        candidate = f"{base[: 20 - len(tail)]}{tail}"
    return candidate


def user_needs_username(user):
    return bool(
        user
        and getattr(user, "is_authenticated", False)
        and getattr(user, "needs_username_confirmation", False)
    )
