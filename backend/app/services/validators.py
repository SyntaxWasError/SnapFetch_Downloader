import re
from typing import Tuple
from urllib.parse import urlparse

from fastapi import HTTPException

from app.schemas import PlatformType

YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}

TIKTOK_HOSTS = {
    "tiktok.com",
    "www.tiktok.com",
    "m.tiktok.com",
    "vm.tiktok.com",
    "vt.tiktok.com",
}

INSTAGRAM_HOSTS = {
    "instagram.com",
    "www.instagram.com",
    "instagr.am",
    "www.instagr.am",
}

PINTEREST_SHORT_HOSTS = {"pin.it", "www.pin.it"}
PINTEREST_HOST_RE = re.compile(
    r"^(?:[a-z]{2,3}\.)?(?:www\.)?pinterest\.(?:com|co\.uk|ca|de|fr|jp|es|it|com\.au|com\.mx|ph|cl|pt|at|ch|dk|ie|nz|se|kr|id)$"
)
PINIMG_HOST_RE = re.compile(r"^i\.pinimg\.com$")


def is_allowed_pinterest_host(host: str) -> bool:
    return host in PINTEREST_SHORT_HOSTS or bool(PINTEREST_HOST_RE.match(host))


def validate_and_detect_platform(raw_url: str) -> Tuple[str, PlatformType]:
    url = raw_url.strip()
    parsed = urlparse(url)

    if parsed.scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="URL must start with http:// or https://")

    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="URLs with embedded credentials are not allowed.")

    if parsed.port not in (None, 80, 443):
        raise HTTPException(status_code=400, detail="Non-standard ports are not allowed.")

    host = (parsed.hostname or "").lower().rstrip(".")
    if not host:
        raise HTTPException(status_code=400, detail="Invalid URL hostname.")

    if host in YOUTUBE_HOSTS:
        return url, "youtube"
    if host in TIKTOK_HOSTS:
        return url, "tiktok"
    if host in INSTAGRAM_HOSTS:
        return url, "instagram"
    if is_allowed_pinterest_host(host):
        return url, "pinterest"

    raise HTTPException(
        status_code=400,
        detail="Unsupported platform. Only YouTube, TikTok, Instagram, and Pinterest links are supported.",
    )


def validate_pinimg_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "https" or not PINIMG_HOST_RE.match(host) or parsed.port not in (None, 443):
        raise HTTPException(status_code=400, detail="Invalid Pinterest image source.")
    return raw_url.strip()


def sanitize_filename(name: str, fallback: str = "media") -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", name or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    # Restrict to safe ASCII-friendly characters for reliable Content-Disposition headers
    cleaned = cleaned.encode("ascii", "ignore").decode("ascii").strip(" .")
    if not cleaned:
        return fallback
    return cleaned[:90]
