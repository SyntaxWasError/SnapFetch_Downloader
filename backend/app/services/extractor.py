import os
import shutil
import tempfile
from typing import Any, Dict, List, Tuple

import yt_dlp
from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool

from app.config import Settings
from app.schemas import DownloadMode, FormatOption, MediaInfoResponse, PlatformType, QualityOption
from app.services.pinterest import download_pinterest_image, fetch_pinterest_image_info
from app.services.validators import sanitize_filename


def has_ffmpeg() -> bool:
    return shutil.which("ffmpeg") is not None


def _build_base_ydl_opts(settings: Settings) -> Dict[str, Any]:
    opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": settings.request_timeout_sec,
        "retries": 2,
    }
    if settings.cookies_file and os.path.isfile(settings.cookies_file):
        opts["cookiefile"] = settings.cookies_file
    return opts


def _build_video_formats(info: Dict[str, Any], platform: PlatformType) -> List[FormatOption]:
    raw_formats = info.get("formats") or []
    heights = sorted(
        {
            int(f["height"])
            for f in raw_formats
            if isinstance(f.get("height"), (int, float)) and f.get("vcodec") != "none"
        },
        reverse=True,
    )

    watermark_note = "No watermark" if platform in ("tiktok", "instagram", "pinterest") else "Best MP4"
    options: List[FormatOption] = [
        FormatOption(
            id="video-best",
            label="Best Quality Video (MP4)",
            mode="video",
            quality="best",
            ext="mp4",
            note=watermark_note,
        )
    ]

    for target, label in ((1080, "Full HD 1080p (MP4)"), (720, "HD 720p (MP4)"), (480, "SD 480p (MP4)")):
        if any(h >= target for h in heights):
            options.append(
                FormatOption(
                    id=f"video-{target}",
                    label=label,
                    mode="video",
                    quality=str(target),  # type: ignore[arg-type]
                    ext="mp4",
                    note="Video + Audio",
                )
            )

    options.extend(
        [
            FormatOption(
                id="audio-320",
                label="Audio Only (MP3 · 320 kbps)",
                mode="audio",
                quality="320kbps",
                ext="mp3",
                note="High quality music",
            ),
            FormatOption(
                id="audio-192",
                label="Audio Only (MP3 · 192 kbps)",
                mode="audio",
                quality="192kbps",
                ext="mp3",
                note="Balanced size",
            ),
        ]
    )
    return options


def _extract_info_sync(url: str, platform: PlatformType, settings: Settings) -> MediaInfoResponse:
    ydl_opts = {
        **_build_base_ydl_opts(settings),
        "skip_download": True,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info:
        raise ValueError("Unable to extract media metadata.")

    duration = info.get("duration")
    return MediaInfoResponse(
        title=info.get("title") or f"{platform.title()} Media",
        platform=platform,
        media_type="video",
        thumbnail=info.get("thumbnail"),
        uploader=info.get("uploader") or info.get("channel"),
        duration=int(duration) if isinstance(duration, (int, float)) else None,
        webpage_url=info.get("webpage_url") or url,
        formats=_build_video_formats(info, platform),
    )


async def extract_media_info(
    url: str,
    platform: PlatformType,
    settings: Settings,
) -> MediaInfoResponse:
    try:
        return await run_in_threadpool(_extract_info_sync, url, platform, settings)
    except Exception as exc:
        # Static Pinterest pins have no video stream; gracefully fall back to high-res image parsing.
        if platform == "pinterest":
            pin_info, _ = await fetch_pinterest_image_info(url, timeout=settings.request_timeout_sec)
            return pin_info
        raise HTTPException(
            status_code=400,
            detail=f"Failed to fetch media info from {platform.title()}: {str(exc)}",
        ) from exc


def _build_format_selector(quality: QualityOption, ffmpeg_ready: bool) -> str:
    if ffmpeg_ready:
        if quality == "best":
            return "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best"
        return (
            f"bestvideo[height<={quality}][ext=mp4]+bestaudio[ext=m4a]/"
            f"bestvideo[height<={quality}]+bestaudio/"
            f"best[height<={quality}][ext=mp4]/best[height<={quality}]/best"
        )
    # Without FFmpeg, restrict to single-file progressive streams so playback works cleanly.
    if quality == "best":
        return "best[ext=mp4]/best"
    return f"best[height<={quality}][ext=mp4]/best[height<={quality}]/best"


def _download_ytdlp_sync(
    url: str,
    mode: DownloadMode,
    quality: QualityOption,
    temp_dir: str,
    settings: Settings,
) -> Tuple[str, str, str]:
    ffmpeg_ready = has_ffmpeg()
    if mode == "audio" and not ffmpeg_ready:
        raise HTTPException(
            status_code=503,
            detail="FFmpeg is not installed on the server. Audio MP3 conversion requires FFmpeg.",
        )

    ydl_opts: Dict[str, Any] = {
        **_build_base_ydl_opts(settings),
        "outtmpl": os.path.join(temp_dir, "output.%(ext)s"),
        "max_filesize": settings.max_filesize_bytes,
    }

    if mode == "audio":
        bitrate = "320" if quality == "320kbps" else "192"
        ydl_opts.update(
            {
                "format": "bestaudio/best",
                "postprocessors": [
                    {
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": "mp3",
                        "preferredquality": bitrate,
                    }
                ],
            }
        )
    else:
        ydl_opts["format"] = _build_format_selector(quality, ffmpeg_ready)
        if ffmpeg_ready:
            ydl_opts["merge_output_format"] = "mp4"

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)

    candidates = [
        f
        for f in os.listdir(temp_dir)
        if not f.endswith((".part", ".ytdl", ".temp")) and os.path.isfile(os.path.join(temp_dir, f))
    ]
    if not candidates:
        raise HTTPException(status_code=500, detail="Download completed but no media file was produced.")

    # Pick the largest generated file in temp_dir
    chosen = max(candidates, key=lambda name: os.path.getsize(os.path.join(temp_dir, name)))
    disk_path = os.path.join(temp_dir, chosen)
    ext = os.path.splitext(chosen)[1].lstrip(".") or ("mp3" if mode == "audio" else "mp4")

    if os.path.getsize(disk_path) > settings.max_filesize_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {settings.max_filesize_mb} MB server limit.",
        )

    title = (info or {}).get("title") or "media"
    download_name = f"{sanitize_filename(title)}.{ext}"
    media_type = "audio/mpeg" if ext == "mp3" else "video/mp4" if ext == "mp4" else "application/octet-stream"
    return disk_path, download_name, media_type


async def download_media_file(
    url: str,
    platform: PlatformType,
    mode: DownloadMode,
    quality: QualityOption,
    settings: Settings,
) -> Tuple[str, str, str, str]:
    base_tmp = settings.temp_dir if settings.temp_dir and os.path.isdir(settings.temp_dir) else None
    temp_dir = tempfile.mkdtemp(prefix="mediadl_", dir=base_tmp)

    try:
        if mode == "image":
            if platform != "pinterest":
                raise HTTPException(status_code=400, detail="Image mode is only supported for Pinterest image pins.")
            disk_path, download_name, media_type = await download_pinterest_image(
                url=url,
                temp_dir=temp_dir,
                max_bytes=settings.max_filesize_bytes,
                timeout=settings.request_timeout_sec,
            )
            return temp_dir, disk_path, download_name, media_type

        disk_path, download_name, media_type = await run_in_threadpool(
            _download_ytdlp_sync, url, mode, quality, temp_dir, settings
        )
        return temp_dir, disk_path, download_name, media_type
    except HTTPException:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise HTTPException(status_code=500, detail=f"Download failed: {str(exc)}") from exc
