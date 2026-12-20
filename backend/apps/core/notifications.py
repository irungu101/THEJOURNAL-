from django.contrib.auth import get_user_model


def notify(user, kind, text, link=""):
    """Create an in-app notification. Never raises into the caller."""
    if user is None or not getattr(user, "pk", None):
        return None
    from .models import Notification

    try:
        return Notification.objects.create(user=user, kind=kind, text=text[:500], link=(link or "")[:500])
    except Exception:
        return None


def notify_user_id(user_id, kind, text, link=""):
    if not user_id:
        return None
    User = get_user_model()
    user = User.objects.filter(pk=user_id).first()
    return notify(user, kind, text, link)
