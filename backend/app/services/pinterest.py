import os
import re
from typing import Tuple
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup
from fastapi import HTTPException

from app.schemas import FormatOption, MediaInfoResponse
from app.services.validators import (
    is_allowed_pinterest_host,
    sanitize_filename,
    validate_pinimg_url,
)

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}

PINIMG_SIZE_RE = re.compile(r"(https://i\.pinimg\.com/)(?:\d+x|originals)(/.+)")


async def _fetch_pinterest_html(url: str, timeout: int) -> Tuple[str, str]:
    """Follow redirects safely while keeping every hop within allowed Pinterest domains."""
    current_url = url
    async with httpx.AsyncClient(headers=BROWSER_HEADERS, timeout=timeout, follow_redirects=False) as client:
        for _ in range(6):
            parsed = urlparse(current_url)
            host = (parsed.hostname or "").lower().rstrip(".")
            if parsed.scheme not in ("http", "https") or parsed.username or parsed.password or not is_allowed_pinterest_host(host):
                raise HTTPException(status_code=400, detail="Pinterest redirect left allowed domains.")

            resp = await client.get(current_url)
            if resp.status_code in (301, 302, 303, 307, 308):
                location = resp.headers.get("location")
                if not location:
                    break
                current_url = urljoin(current_url, location)
                continue

            if resp.status_code >= 400:
                raise HTTPException(status_code=400, detail="Could not load Pinterest pin.")
            return resp.text, str(resp.url)

    raise HTTPException(status_code=400, detail="Too many redirects while loading Pinterest pin.")


async def _resolve_best_pinimg_url(og_image: str, timeout: int) -> str:
    verified = validate_pinimg_url(og_image)
    match = PINIMG_SIZE_RE.match(verified)
    if not match:
        return verified

    candidate = f"{match.group(1)}originals{match.group(2)}"
    try:
        async with httpx.AsyncClient(headers=BROWSER_HEADERS, timeout=min(timeout, 10)) as client:
            head = await client.head(candidate)
            if head.status_code == 200:
                return candidate
    except httpx.HTTPError:
        pass
    return verified


def _infer_image_ext(image_url: str, content_type: str = "") -> str:
    lower_ct = content_type.lower()
    if "png" in lower_ct:
        return "png"
    if "webp" in lower_ct:
        return "webp"
    if "gif" in lower_ct:
        return "gif"
    path = urlparse(image_url).path.lower()
    for ext in ("jpg", "jpeg", "png", "webp", "gif"):
        if path.endswith(f".{ext}"):
            return "jpg" if ext == "jpeg" else ext
    return "jpg"


async def fetch_pinterest_image_info(url: str, timeout: int = 20) -> Tuple[MediaInfoResponse, str]:
    html, final_url = await _fetch_pinterest_html(url, timeout)
    soup = BeautifulSoup(html, "html.parser")

    og_image_tag = soup.find("meta", attrs={"property": "og:image"})
    og_title_tag = soup.find("meta", attrs={"property": "og:title"})

    og_image = og_image_tag.get("content", "").strip() if og_image_tag else ""
    if soup.find("meta", property=re.compile(r"^og:video(?::.*)?$")):
        raise HTTPException(status_code=422, detail="Pinterest did not provide a downloadable stream for this video pin.")
    if not og_image:
        raise HTTPException(status_code=400, detail="No downloadable video or image found on this Pinterest link.")

    best_image_url = await _resolve_best_pinimg_url(og_image, timeout)
    ext = _infer_image_ext(best_image_url)
    title = (og_title_tag.get("content", "").strip() if og_title_tag else "") or "Pinterest Pin"

    info = MediaInfoResponse(
        title=title,
        platform="pinterest",
        media_type="image",
        thumbnail=best_image_url,
        uploader="Pinterest",
        duration=None,
        webpage_url=final_url,
        formats=[
            FormatOption(
                id="image-original",
                label="Original image",
                mode="image",
                quality="original",
                ext=ext,
            )
        ],
    )
    return info, best_image_url


async def download_pinterest_image(
    url: str,
    temp_dir: str,
    max_bytes: int,
    timeout: int = 20,
) -> Tuple[str, str, str]:
    info, image_url = await fetch_pinterest_image_info(url, timeout=timeout)
    verified_image_url = validate_pinimg_url(image_url)

    async with httpx.AsyncClient(headers=BROWSER_HEADERS, timeout=timeout, follow_redirects=False) as client:
        async with client.stream("GET", verified_image_url) as resp:
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail="Failed to download Pinterest image.")

            content_type = resp.headers.get("content-type", "image/jpeg").split(";")[0].strip()
            ext = _infer_image_ext(verified_image_url, content_type)
            disk_path = os.path.join(temp_dir, f"pin.{ext}")

            total = 0
            with open(disk_path, "wb") as f:
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    total += len(chunk)
                    if total > max_bytes:
                        raise HTTPException(status_code=413, detail="Image exceeds maximum allowed file size.")
                    f.write(chunk)

    download_name = f"{sanitize_filename(info.title, 'pinterest_pin')}.{ext}"
    return disk_path, download_name, content_type
