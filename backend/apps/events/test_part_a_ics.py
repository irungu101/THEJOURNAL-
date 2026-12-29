from django.test import SimpleTestCase

from apps.events.views import _ics_escape


class IcsEscapeTests(SimpleTestCase):
    def test_ics_escape_output_is_unchanged(self):
        self.assertEqual(_ics_escape("Plain title"), "Plain title")
        self.assertEqual(_ics_escape("A; B, C"), r"A\; B\, C")
        self.assertEqual(_ics_escape("Line one\nLine two"), "Line one\nLine two")
        self.assertEqual(_ics_escape("Back\\slash"), "Back\\\\slash")
        self.assertEqual(_ics_escape("Carriage\r return"), "Carriage return")
        self.assertEqual(_ics_escape(None), "")
