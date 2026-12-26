"""Output-safety helpers: HTML sanitising (nh3) and CSV formula neutralising."""

import nh3

ALLOWED_TAGS = {
    "p",
    "br",
    "strong",
    "em",
    "b",
    "i",
    "u",
    "s",
    "h2",
    "h3",
    "h4",
    "blockquote",
    "ul",
    "ol",
    "li",
    "a",
    "img",
    "hr",
    "code",
    "pre",
    "figure",
    "figcaption",
}

ALLOWED_ATTRIBUTES = {
    "a": {"href", "title"},
    "img": {"src", "alt", "title", "width", "height"},
}

URL_SCHEMES = {"http", "https", "mailto"}


def _attribute_filter(tag, attribute, value):
    if tag == "img" and attribute == "src":
        lowered = (value or "").strip().lower()
        if not lowered.startswith("https://"):
            return None
        if len(lowered) > 2000:
            return None
    if tag == "a" and attribute == "href":
        lowered = (value or "").strip().lower()
        allowed = lowered.startswith(("http://", "https://", "mailto:", "/", "#"))
        if not allowed:
            return None
    return value


def sanitize_html(value, *, link_rel="noopener noreferrer nofollow"):
    """Return safe HTML for a rich-text string.

    Only a small set of text tags survive. Scripts, styles, iframes, objects
    and event-handler attributes are removed. Images must use https.
    """
    if value is None:
        return ""
    text = str(value)
    return nh3.clean(
        text,
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRIBUTES,
        url_schemes=URL_SCHEMES,
        link_rel=link_rel,
        attribute_filter=_attribute_filter,
        strip_comments=True,
    )


def csv_safe(value):
    """Neutralise spreadsheet formula injection in one CSV cell."""
    if value is None:
        return ""
    if not isinstance(value, str):
        value = str(value)
    if value and value[0] in ("=", "+", "-", "@", "\t", "\r", "\n"):
        return "'" + value
    return value


class SafeCsvWriter:
    """csv.writer wrapper that neutralises every cell before writing."""

    def __init__(self, writer):
        self._writer = writer

    def writerow(self, row):
        self._writer.writerow([csv_safe(cell) for cell in row])

    def writerows(self, rows):
        for row in rows:
            self.writerow(row)
