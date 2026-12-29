from django.apps import AppConfig


class CoreConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.core"

    def ready(self):
        from .cache_invalidation import connect_cache_invalidation_signals
        from .db_security import connect_signals

        connect_signals(self)
        connect_cache_invalidation_signals()
        from .monitoring import init_sentry

        init_sentry()
