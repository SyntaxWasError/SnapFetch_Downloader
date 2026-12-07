import os
import shutil
import tempfile
from io import StringIO
from pathlib import Path

import yt_dlp
from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool

from app.config import Settings
from app.schemas import DownloadMode, MediaInfoResponse, OutputFormat, PlatformType
from app.services.formats import CONTENT_TYPES, build_formats, select_native_audio, select_video, validate_download_format
from app.services.pinterest import download_pinterest_image, fetch_pinterest_image_info
from app.services.validators import sanitize_filename


def has_ffmpeg() -> bool:
    return shutil.which("ffmpeg") is not None


def _reject_live(info: dict, *, incomplete: bool = False) -> str | None:
    return "Live streams are unavailable." if info.get("is_live") else None


def _build_base_ydl_opts(settings: Settings) -> dict:
    opts = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "playlist_items": "1",
        "socket_timeout": settings.request_timeout_sec,
        "retries": 2,
        "match_filter": _reject_live,
        "js_runtimes": {"deno": {}, "node": {}},
    }
    if settings.cookies_file and os.path.isfile(settings.cookies_file):
        # yt-dlp saves cookies when it closes. Keep request changes in memory.
        opts["cookiefile"] = StringIO(Path(settings.cookies_file).read_text(encoding="utf-8"))
    return opts


def _single_media(info: dict | None) -> dict:
    if info and "entries" in info:
        info = next(iter(info.get("entries") or ()), None)
    if not info or info.get("is_live"):
        raise HTTPException(status_code=422, detail="No downloadable media found. Use a public, recorded post or video.")
    return info


def _extract_info_sync(url: str, platform: PlatformType, settings: Settings) -> MediaInfoResponse:
    opts = {
        **_build_base_ydl_opts(settings),
        "skip_download": True,
        "format": "best/bestaudio/bestvideo",
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = _single_media(ydl.extract_info(url, download=False))

    formats = build_formats(info, has_ffmpeg())
    if not formats:
        raise HTTPException(status_code=422, detail="No downloadable formats were found for this link.")
    duration = info.get("duration")
    return MediaInfoResponse(
        title=info.get("title") or f"{platform.title()} Media",
        platform=platform,
        media_type="video" if any(option.mode == "video" for option in formats) else "audio",
        thumbnail=info.get("thumbnail"),
        uploader=info.get("uploader") or info.get("channel"),
        duration=int(duration) if isinstance(duration, (int, float)) else None,
        webpage_url=info.get("webpage_url") or url,
        formats=formats,
    )


def _extraction_error(platform: PlatformType, exc: Exception) -> HTTPException:
    message = str(exc).lower()
    if any(text in message for text in ("rate-limit", "rate limit", "not a bot", "too many requests", "http error 429")):
        return HTTPException(status_code=503, detail=f"{platform.title()} is temporarily blocking requests from the download server.")
    return HTTPException(
        status_code=422,
        detail=f"Could not retrieve this {platform.title()} media. Check that the link points to a public, available post.",
    )


async def extract_media_info(url: str, platform: PlatformType, settings: Settings) -> MediaInfoResponse:
    try:
        return await run_in_threadpool(_extract_info_sync, url, platform, settings)
    except (yt_dlp.utils.DownloadError, HTTPException) as exc:
        if platform == "pinterest":
            pin_info, _ = await fetch_pinterest_image_info(url, timeout=settings.request_timeout_sec)
            return pin_info
        if isinstance(exc, HTTPException):
            raise
        raise _extraction_error(platform, exc) from exc


def _download_ytdlp_sync(
    url: str,
    mode: DownloadMode,
    quality: str,
    ext: str,
    temp_dir: str,
    settings: Settings,
) -> tuple[str, str, str]:
    ffmpeg_ready = has_ffmpeg()
    opts = {
        **_build_base_ydl_opts(settings),
        "outtmpl": os.path.join(temp_dir, "output.%(ext)s"),
        "max_filesize": settings.max_filesize_bytes,
    }

    if mode == "video":
        opts["format"] = lambda info: select_video(info, ext, quality, ffmpeg_ready)
    elif ffmpeg_ready:
        processor = {"key": "FFmpegExtractAudio", "preferredcodec": ext}
        if ext == "mp3":
            processor["preferredquality"] = quality.removesuffix("kbps")
        opts["format"] = "bestaudio[ext=m4a]/bestaudio/best" if ext == "m4a" else "bestaudio/best"
        opts["postprocessors"] = [processor]
    elif ext == "m4a":
        opts["format"] = select_native_audio
    else:
        raise HTTPException(status_code=503, detail="This audio format requires FFmpeg on the download server.")

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = _single_media(ydl.extract_info(url, download=True))

    disk_path = os.path.join(temp_dir, f"output.{ext}")
    if not os.path.isfile(disk_path):
        raise HTTPException(
            status_code=422,
            detail=f"The requested file could not be produced. Downloads are limited to {settings.max_filesize_mb} MB.",
        )
    if os.path.getsize(disk_path) > settings.max_filesize_bytes:
        raise HTTPException(status_code=413, detail=f"File exceeds the {settings.max_filesize_mb} MB server limit.")

    download_name = f"{sanitize_filename(info.get('title') or 'media')}.{ext}"
    return disk_path, download_name, CONTENT_TYPES[ext]


async def download_media_file(
    url: str,
    platform: PlatformType,
    mode: DownloadMode,
    quality: str,
    settings: Settings,
    output_format: OutputFormat | None = None,
) -> tuple[str, str, str, str]:
    ext, quality = validate_download_format(mode, quality, output_format)
    if mode == "image" and platform != "pinterest":
        raise HTTPException(status_code=422, detail="This link has no downloadable image on this engine.")

    base_tmp = settings.temp_dir if settings.temp_dir and os.path.isdir(settings.temp_dir) else None
    temp_dir = tempfile.mkdtemp(prefix="mediadl_", dir=base_tmp)
    try:
        if mode == "image":
            disk_path, download_name, media_type = await download_pinterest_image(
                url=url,
                temp_dir=temp_dir,
                max_bytes=settings.max_filesize_bytes,
                timeout=settings.request_timeout_sec,
            )
            if ext and not download_name.endswith(f".{ext}"):
                raise HTTPException(status_code=422, detail="The image format changed. Check the link again.")
        else:
            assert ext is not None
            disk_path, download_name, media_type = await run_in_threadpool(
                _download_ytdlp_sync, url, mode, quality, ext, temp_dir, settings
            )
        return temp_dir, disk_path, download_name, media_type
    except BaseException as exc:
        shutil.rmtree(temp_dir, ignore_errors=True)
        if isinstance(exc, yt_dlp.utils.DownloadError):
            raise _extraction_error(platform, exc) from exc
        raise
