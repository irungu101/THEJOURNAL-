"""Image uploads to Supabase Storage through its plain REST API.

No SDK: the standard library HTTP client is used. When the storage environment
variables are missing, uploads fall back gracefully and callers keep using URLs.
"""
from __future__ import annotations

import json
import os
import secrets
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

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
    return url, key, bucket


def sniff_image_type(data: bytes) -> str | None:
    for content_type, (_ext, magic) in ALLOWED_TYPES.items():
        if data.startswith(magic):
            if content_type == "image/webp" and data[8:12] != b"WEBP":
                continue
            return content_type
    return None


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
        with urlopen(request, timeout=15) as response:  # noqa: S310 (fixed https API)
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
