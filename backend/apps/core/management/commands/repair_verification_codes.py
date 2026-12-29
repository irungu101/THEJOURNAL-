from django.core.management.base import BaseCommand

from apps.core.verification_resolve import repair_codes


class Command(BaseCommand):
    help = "Create missing ticket, order and receipt codes for paid items."

    def handle(self, *args, **options):
        repaired = repair_codes()
        self.stdout.write(
            self.style.SUCCESS(
                "Codes repaired: "
                f"{repaired['tickets']} tickets, "
                f"{repaired['orders']} orders, "
                f"{repaired['receipts']} receipts."
            )
        )
