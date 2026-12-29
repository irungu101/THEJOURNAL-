"""Logging filters that keep secrets out of log output."""

from __future__ import annotations

import logging
import re

REDACTIONS: list[re.Pattern[str]] = [
    re.compile(r"\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]+"),
    re.compile(r"\bwhsec_[A-Za-z0-9]+"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}"),
    re.compile(r"\bpostgres(?:ql)?://[^\s/:@\"']+:[^\s@\"']+@[^\s\"']+"),
    re.compile(r"(?i)(authorization\s*[:=]\s*bearer\s+)[^\s\"',]+"),
    re.compile(r"(?i)(secret_key\s*[:=]\s*)[^\s\"',]+"),
    re.compile(r"(?i)(apikey\s*[:=]\s*)[^\s\"',]+"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"),
]

MASK = "[REDACTED]"
EMAIL_PATTERN = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_PATTERN = re.compile(r"(?<![\w])(?:\+?254|0)[17]\d{8}(?![\w])|\+\d{10,15}(?![\w])")


def redact_text(value: str) -> str:
    text = str(value)
    for pattern in REDACTIONS:
        if pattern.groups:
            text = pattern.sub(lambda match: match.group(1) + MASK, text)
        else:
            text = pattern.sub(MASK, text)
    text = EMAIL_PATTERN.sub("[REDACTED_EMAIL]", text)
    text = PHONE_PATTERN.sub("[REDACTED_PHONE]", text)
    return text


class RedactSecretsFilter(logging.Filter):
    """Scrub tokens, keys and database URLs from every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:
            message = str(record.msg)
        record.msg = redact_text(message)
        record.args = ()
        if record.exc_info and not record.exc_text:
            formatter = logging.Formatter()
            record.exc_text = redact_text(formatter.formatException(record.exc_info))
            record.exc_info = None
        elif record.exc_text:
            record.exc_text = redact_text(record.exc_text)
        return True
