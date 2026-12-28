"""Image uploads to Supabase Storage through its plain REST API.

No SDK: the standard library HTTP client is used. When the storage environment
variables are missing, uploads fall back gracefully and callers keep using URLs.
"""
from __future__ import annotations

import json
import os
import secrets
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

MAX_IMAGE_BYTES = 5 * 1024 * 1024

ALLOWED_TYPES = {
    "image/jpeg": ("jpg", b"\xff\xd8\xff"),
    "image/png": ("png", b"\x89PNG\r\n\x1a\n"),
    "image/webp": ("webp", b"RIFF"),
}


class StorageNotConfigured(Exception):
    pass


class ImageUploadError(Exception):
    pass


def storage_config():
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    bucket = os.getenv("SUPABASE_STORAGE_BUCKET", "").strip()
    if not (url and key and bucket):
        return None
    try:
        parsed = urlsplit(url)
    except ValueError:
        return None
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not parsed.hostname.endswith(".supabase.co")
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        return None
    return url, key, bucket


class _StorageNoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def _open_storage_https(request, timeout=15):
    """Open only the configured https Supabase endpoint, with timeouts and no redirects."""
    parsed = urlsplit(request.full_url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not parsed.hostname.endswith(".supabase.co")
        or parsed.username
        or parsed.password
        or parsed.port not in (None, 443)
    ):
        raise URLError("Unsupported storage endpoint.")
    opener = build_opener(_StorageNoRedirectHandler)
    return opener.open(request, timeout=timeout)


def sniff_image_type(data: bytes) -> str | None:
    for content_type, (_ext, magic) in ALLOWED_TYPES.items():
        if data.startswith(magic):
            if content_type == "image/webp" and data[8:12] != b"WEBP":
                continue
            return content_type
    return None



def strip_image_metadata(data: bytes, content_type: str) -> bytes:
    """Remove EXIF, GPS, XMP and text chunks before an image is uploaded."""
    if content_type == "image/jpeg":
        out = bytearray(data[:2])
        index = 2
        length = len(data)
        while index + 4 <= length:
            if data[index] != 0xFF:
                out.extend(data[index:])
                break
            marker = data[index + 1]
            if marker == 0xDA:  # start of scan: keep the rest unchanged
                out.extend(data[index:])
                break
            if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
                out.extend(data[index:index + 2])
                index += 2
                continue
            segment_length = int.from_bytes(data[index + 2:index + 4], "big")
            segment_end = index + 2 + segment_length
            payload = data[index + 4:segment_end]
            if marker in (0xE1, 0xED, 0xFE) and (
                marker != 0xE1
                or payload.startswith(b"Exif")
                or payload.startswith(b"http://ns.adobe.com/xap")
            ):
                index = segment_end
                continue
            out.extend(data[index:segment_end])
            index = segment_end
        return bytes(out)
    if content_type == "image/png":
        out = bytearray(data[:8])
        index = 8
        drop = {b"eXIf", b"tEXt", b"iTXt", b"zTXt", b"tIME"}
        while index + 12 <= len(data):
            length = int.from_bytes(data[index:index + 4], "big")
            chunk_type = data[index + 4:index + 8]
            end = index + 12 + length
            if chunk_type not in drop:
                out.extend(data[index:end])
            index = end
        return bytes(out)
    if content_type == "image/webp":
        out = bytearray(data[:12])
        index = 12
        drop = {b"EXIF", b"XMP "}
        while index + 8 <= len(data):
            fourcc = data[index:index + 4]
            size = int.from_bytes(data[index + 4:index + 8], "little")
            end = index + 8 + size + (size % 2)
            if fourcc not in drop:
                out.extend(data[index:end])
            index = end
        if len(out) >= 12:
            out[4:8] = (len(out) - 8).to_bytes(4, "little")
        return bytes(out)
    return data


def upload_image_to_storage(
    uploaded_file,
    folder: str = "shop",
    *,
    max_bytes: int = MAX_IMAGE_BYTES,
):
    """Validate and upload one image file. Returns its public URL."""
    config = storage_config()
    if config is None:
        raise StorageNotConfigured(
            "Image uploads are not set up. Paste an image URL instead."
        )
    try:
        data = uploaded_file.read(max_bytes + 1)
    except Exception:
        raise ImageUploadError("The image could not be read. Try again.") from None
    if not isinstance(data, (bytes, bytearray)):
        raise ImageUploadError("Upload a valid image file.")
    if len(data) > max_bytes:
        raise ImageUploadError("The image is larger than 5 MB. Choose a smaller file.")
    if not data:
        raise ImageUploadError("The uploaded file is empty.")
    content_type = sniff_image_type(bytes(data))
    if content_type is None:
        raise ImageUploadError("Only JPEG, PNG and WebP images are allowed.")
    data = strip_image_metadata(bytes(data), content_type)

    extension = ALLOWED_TYPES[content_type][0]
    safe_folder = "".join(ch for ch in folder if ch.isalnum() or ch in "-_") or "images"
    path = f"{safe_folder}/{secrets.token_hex(16)}.{extension}"
    url, key, bucket = config
    endpoint = f"{url}/storage/v1/object/{quote(bucket)}/{quote(path)}"
    request = Request(
        endpoint,
        data=bytes(data),
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "apikey": key,
            "Content-Type": content_type,
            "Cache-Control": "31536000",
            "x-upsert": "false",
        },
    )
    try:
        with _open_storage_https(request, timeout=15) as response:
            response.read()
    except HTTPError:
        raise ImageUploadError(
            "The image could not be uploaded. Check storage settings and try again."
        ) from None
    except (URLError, TimeoutError, OSError):
        raise ImageUploadError(
            "Storage is not reachable right now. Paste an image URL instead."
        ) from None
    return f"{url}/storage/v1/object/public/{quote(bucket)}/{quote(path)}"


def public_storage_status():
    return {"configured": storage_config() is not None}
