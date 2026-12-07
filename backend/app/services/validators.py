import re
from typing import Tuple
from urllib.parse import urljoin, urlparse

import httpx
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
INSTAGRAM_POST_RE = re.compile(r"^/(?!share/)(?:[^/]+/)?(p|reels?|tv)/([a-z0-9_-]+)(?:/|$)", re.I)
INSTAGRAM_SHARE_RE = re.compile(r"^/share/(?:(?:reels?|p)/)?[a-z0-9_-]+/?$", re.I)


def is_allowed_pinterest_host(host: str) -> bool:
    return host in PINTEREST_SHORT_HOSTS or bool(PINTEREST_HOST_RE.match(host))


def validate_and_detect_platform(raw_url: str) -> Tuple[str, PlatformType]:
    url = raw_url.strip()
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid media URL.") from exc

    if parsed.scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="URL must start with http:// or https://")

    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="URLs with embedded credentials are not allowed.")

    if port not in (None, 80, 443):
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


async def normalize_instagram_post(url: str) -> str:
    parsed = urlparse(url)
    match = INSTAGRAM_POST_RE.match(parsed.path)
    if not match and INSTAGRAM_SHARE_RE.fullmatch(parsed.path):
        try:
            async with httpx.AsyncClient(timeout=6, follow_redirects=False) as client:
                for _ in range(3):
                    _, platform = validate_and_detect_platform(url)
                    if platform != "instagram":
                        break
                    response = await client.get(url)
                    location = response.headers.get("location")
                    if not response.is_redirect or not location:
                        break
                    url = urljoin(url, location)
                    _, platform = validate_and_detect_platform(url)
                    if platform != "instagram":
                        break
                    match = INSTAGRAM_POST_RE.match(urlparse(url).path)
                    if match:
                        break
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail="Instagram could not resolve the share link. Try the direct Reel or post link.") from exc
        if not match:
            raise HTTPException(status_code=422, detail="Instagram did not resolve this share link. Try the direct Reel or post link.")
    if not match:
        raise HTTPException(status_code=400, detail="Use a public Instagram post or Reel link.")
    kind, shortcode = match.groups()
    kind = "reel" if kind.lower() == "reels" else kind.lower()
    return f"https://www.instagram.com/{kind}/{shortcode}/"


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
