"""Check text/background contrast pairs used by The Journal.

Reads colour tokens from frontend/src/index.css, checks the WCAG contrast ratio
of documented text/background pairs, and exits non-zero when a pair fails the
threshold for its text size class (4.5 normal, 3.0 large/bold).

Run:  python scripts/contrast_check.py
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX_CSS = ROOT / "frontend" / "src" / "index.css"

# (foreground, background, minimum ratio, note)
# Tokens starting with @ are literal hex colours; others are CSS variables.
PAIRS = [
    ("--color-ink", "--color-white", 4.5, "body text on white"),
    ("--color-ink", "--color-ivory", 4.5, "body text on ivory"),
    ("--color-ink-soft", "--color-white", 4.5, "soft text on white"),
    ("--color-ink-soft", "--color-ivory", 4.5, "soft text on ivory"),
    ("--color-muted", "--color-white", 4.5, "muted text on white"),
    ("--color-muted", "--color-ivory", 4.5, "muted text on ivory"),
    ("--color-plum", "--color-white", 4.5, "plum text on white"),
    ("--color-plum", "--color-ivory", 4.5, "plum text on ivory"),
    ("--color-plum", "--color-lavender", 4.5, "plum text on lavender"),
    ("--color-purple", "--color-white", 4.5, "purple link/accent on white"),
    ("@#ffffff", "--color-plum", 4.5, "white text on plum buttons"),
    ("@#ffffff", "--color-purple", 4.5, "white text on purple"),
    ("@#ffffff", "--color-purple-hover", 4.5, "white text on purple hover"),
    ("--color-plum", "@#f0eaf3", 4.5, "plum notice text on pale lavender"),
    ("@#295e39", "@#e6f0e8", 4.5, "published status green"),
    ("@#76500d", "@#fff2d6", 4.5, "scheduled status amber"),
    ("@#625e63", "@#efedef", 4.5, "archived status grey"),
    ("@#812c2c", "@#fff7f7", 4.5, "error text on error background"),
    ("@#68626d", "@#ffffff", 4.5, "small muted captions on white"),
    ("@#49434c", "@#ffffff", 4.5, "small soft captions on white"),
]


def parse_tokens(css: str) -> dict[str, str]:
    tokens: dict[str, str] = {}
    for name, value in re.findall(r"(--[a-z0-9-]+)\s*:\s*([^;]+);", css):
        value = value.strip()
        if re.fullmatch(r"#[0-9a-fA-F]{3,6}", value):
            tokens[name] = value
    return tokens


def resolve(token: str, tokens: dict[str, str]) -> str:
    if token.startswith("@"):
        return token[1:]
    if token not in tokens:
        raise KeyError(f"Unknown colour token: {token}")
    return tokens[token]


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    if len(value) == 3:
        value = "".join(char * 2 for char in value)
    if len(value) != 6:
        raise ValueError(f"Unsupported colour: {value}")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def luminance(value: str) -> float:
    def channel(part: int) -> float:
        srgb = part / 255
        return srgb / 12.92 if srgb <= 0.03928 else ((srgb + 0.055) / 1.055) ** 2.4

    red, green, blue = hex_to_rgb(value)
    return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)


def contrast_ratio(foreground: str, background: str) -> float:
    first = luminance(foreground)
    second = luminance(background)
    lighter, darker = max(first, second), min(first, second)
    return (lighter + 0.05) / (darker + 0.05)


def main() -> int:
    tokens = parse_tokens(INDEX_CSS.read_text(encoding="utf-8"))
    failures = 0
    for foreground_token, background_token, minimum, note in PAIRS:
        foreground = resolve(foreground_token, tokens)
        background = resolve(background_token, tokens)
        ratio = contrast_ratio(foreground, background)
        passed = ratio >= minimum
        if not passed:
            failures += 1
        print(
            f"{'PASS' if passed else 'FAIL'} {ratio:5.2f}:1 (min {minimum}) "
            f"{foreground} on {background} — {note}"
        )
    print(f"\n{len(PAIRS) - failures}/{len(PAIRS)} pairs pass.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
