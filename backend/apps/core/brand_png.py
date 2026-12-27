"""Small pure-Python PNG renderer for branded ticket cards (no extra deps)."""
from __future__ import annotations

import struct
import zlib

import segno

PLUM = (0x40, 0x20, 0x44)
PURPLE = (0x76, 0x50, 0xA8)
LAVENDER = (0xE9, 0xDF, 0xF1)
IVORY = (0xF8, 0xF5, 0xF0)
INK = (0x24, 0x21, 0x26)
MUTED = (0x68, 0x62, 0x6D)
WHITE = (0xFF, 0xFF, 0xFF)

# 5x7 bitmap font. Each character is 7 rows of 5 bits.
FONT = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    "J": ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    " ": ["00000"] * 7,
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "00110", "00110"],
    ",": ["00000", "00000", "00000", "00000", "00110", "00100", "01000"],
    ":": ["00000", "00110", "00110", "00000", "00110", "00110", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "#": ["01010", "01010", "11111", "01010", "11111", "01010", "01010"],
    "@": ["01110", "10001", "10111", "10101", "10111", "10000", "01110"],
    "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
    "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
    ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
    "'": ["00100", "00100", "00000", "00000", "00000", "00000", "00000"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
    "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
}


class PixelCanvas:
    def __init__(self, width: int, height: int, background=IVORY):
        self.width = width
        self.height = height
        self.rows = [bytearray(background) * width for _ in range(height)]

    def rect(self, x: int, y: int, w: int, h: int, color):
        x0 = max(0, int(x))
        y0 = max(0, int(y))
        x1 = min(self.width, int(x + w))
        y1 = min(self.height, int(y + h))
        if x1 <= x0 or y1 <= y0:
            return
        for yy in range(y0, y1):
            row = self.rows[yy]
            fill = bytes(color)
            row[x0 * 3 : x1 * 3] = fill * (x1 - x0)

    def rounded_rect(self, x: int, y: int, w: int, h: int, radius: int, color):
        self.rect(x + radius, y, w - 2 * radius, h, color)
        self.rect(x, y + radius, radius, h - 2 * radius, color)
        self.rect(x + w - radius, y + radius, radius, h - 2 * radius, color)
        for i in range(radius):
            # Simple corner rounding using a circular mask.
            for j in range(radius):
                dx = radius - i - 0.5
                dy = radius - j - 0.5
                if dx * dx + dy * dy <= radius * radius:
                    self.rect(x + i, y + j, 1, 1, color)
                    self.rect(x + w - 1 - i, y + j, 1, 1, color)
                    self.rect(x + i, y + h - 1 - j, 1, 1, color)
                    self.rect(x + w - 1 - i, y + h - 1 - j, 1, 1, color)

    def text_width(self, text: str, scale: int) -> int:
        return len(text) * 6 * scale

    def text(self, text: str, x: int, y: int, scale: int, color):
        cursor = x
        for char in str(text).upper():
            glyph = FONT.get(char, FONT["?"])
            for gy, row in enumerate(glyph):
                for gx, bit in enumerate(row):
                    if bit == "1":
                        self.rect(
                            cursor + gx * scale,
                            y + gy * scale,
                            scale,
                            scale,
                            color,
                        )
            cursor += 6 * scale

    def fit_text(self, text: str, x: int, y: int, scale: int, color, max_width: int):
        value = str(text or "")
        while self.text_width(value, scale) > max_width and scale > 1:
            scale -= 1
        if self.text_width(value, scale) > max_width:
            while len(value) > 1 and self.text_width(value, scale) > max_width:
                value = value[:-1]
        self.text(value, x, y, scale, color)
        return scale

    def qr(self, data: str, x: int, y: int, size: int):
        matrix = segno.make_qr(data, error="m").matrix
        modules = len(matrix)
        module = max(2, size // max(modules + 4, 1))
        quiet = module * 2
        total = modules * module + quiet * 2
        self.rounded_rect(x, y, total, total, 18, WHITE)
        for row_index, row in enumerate(matrix):
            for col_index, value in enumerate(row):
                if value:
                    self.rect(
                        x + quiet + col_index * module,
                        y + quiet + row_index * module,
                        module,
                        module,
                        INK,
                    )
        return total

    def png(self) -> bytes:
        raw = bytearray()
        for row in self.rows:
            raw.append(0)
            raw.extend(row)
        compressed = zlib.compress(bytes(raw), 9)

        def chunk(kind: bytes, data: bytes) -> bytes:
            return (
                struct.pack(">I", len(data))
                + kind
                + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
            )

        header = struct.pack(">IIBBBBB", self.width, self.height, 8, 2, 0, 0, 0)
        return (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", header)
            + chunk(b"IDAT", compressed)
            + chunk(b"IEND", b"")
        )


def render_ticket_png(
    *,
    site_name: str,
    event_title: str,
    when_label: str,
    venue: str,
    attendee: str,
    ticket_type: str,
    ticket_number: str,
    code: str,
    qr_data: str,
) -> bytes:
    """Render a single branded ticket card as PNG bytes."""
    width, height = 720, 1120
    canvas = PixelCanvas(width, height, IVORY)
    canvas.rounded_rect(24, 24, width - 48, height - 48, 36, PLUM)
    canvas.rounded_rect(34, 34, width - 68, height - 68, 28, IVORY)
    canvas.rect(34, 34, width - 68, 150, PLUM)
    canvas.text("THE JOURNAL", 74, 76, 5, WHITE)
    canvas.text("ADMIT ONE", 74, 128, 3, LAVENDER)

    y = 220
    canvas.fit_text(event_title, 74, y, 4, PLUM, width - 148)
    y += 78
    canvas.fit_text(when_label, 74, y, 2, INK, width - 148)
    y += 42
    canvas.fit_text(venue, 74, y, 2, MUTED, width - 148)
    y += 72

    canvas.text("ATTENDEE", 74, y, 2, MUTED)
    y += 26
    canvas.fit_text(attendee, 74, y, 3, INK, width - 148)
    y += 56

    canvas.text("TICKET TYPE", 74, y, 2, MUTED)
    canvas.text("TICKET NUMBER", 430, y, 2, MUTED)
    y += 26
    canvas.fit_text(ticket_type, 74, y, 3, INK, 330)
    canvas.fit_text(ticket_number, 430, y, 3, INK, 220)
    y += 62

    qr_size = 360
    qr_x = (width - qr_size) // 2 - 24
    total = canvas.qr(qr_data, qr_x, y, qr_size)
    y += total + 28
    code_scale = 4 if canvas.text_width(code, 4) <= width - 148 else 3
    code_width = min(canvas.text_width(code, code_scale), width - 148)
    canvas.text(code, (width - code_width) // 2, y, code_scale, PLUM)
    y += 64

    canvas.rounded_rect(74, y, width - 148, 84, 18, LAVENDER)
    strip = "ADMIT ONE"
    strip_width = canvas.text_width(strip, 3)
    canvas.text(strip, (width - strip_width) // 2, y + 24, 3, PLUM)
    y += 112

    footer = f"{site_name.upper()} - SHOW THIS QR AT THE ENTRANCE"
    canvas.fit_text(footer, 74, y, 2, MUTED, width - 148)
    return canvas.png()
