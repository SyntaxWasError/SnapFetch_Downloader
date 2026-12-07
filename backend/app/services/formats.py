import re
from typing import Any

from fastapi import HTTPException

from app.schemas import DownloadMode, FormatOption, OutputFormat

Stream = dict[str, Any]

AUDIO_FORMATS = (
    ("mp3", "320kbps", "MP3 · 320 kbps"),
    ("mp3", "192kbps", "MP3 · 192 kbps"),
    ("mp3", "128kbps", "MP3 · 128 kbps"),
    ("m4a", "best", "M4A · AAC"),
    ("opus", "best", "Opus"),
    ("flac", "best", "FLAC"),
    ("wav", "best", "WAV"),
)
CONTENT_TYPES = {
    "mp4": "video/mp4",
    "webm": "video/webm",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "opus": "audio/ogg",
    "flac": "audio/flac",
    "wav": "audio/wav",
}


def _has_track(stream: Stream, codec: str) -> bool:
    return bool(stream.get(codec) and stream[codec] != "none")


def _short_edge(stream: Stream) -> int:
    dimensions = [int(stream[key]) for key in ("width", "height") if stream.get(key)]
    return min(dimensions, default=0)


def _streams(info: Stream) -> list[Stream]:
    return [
        stream for stream in (info.get("formats") or [info])
        if stream.get("url") and not stream.get("has_drm") and stream.get("protocol") != "mhtml"
    ]


def video_choices(streams: list[Stream], ext: str, ffmpeg_ready: bool) -> dict[int, Stream]:
    audio_ext = "m4a" if ext == "mp4" else "webm"
    audio = next((
        stream for stream in reversed(streams)
        if stream.get("ext") == audio_ext and _has_track(stream, "acodec") and not _has_track(stream, "vcodec")
    ), None)
    has_audio = any(_has_track(stream, "acodec") for stream in streams)
    choices: dict[int, Stream] = {}
    # yt-dlp orders streams from lowest to highest preference.
    for stream in streams:
        if stream.get("ext") != ext or not _has_track(stream, "vcodec"):
            continue
        if _has_track(stream, "acodec") or not has_audio:
            selected = stream
        elif ffmpeg_ready and audio:
            selected = {
                "format_id": f"{stream['format_id']}+{audio['format_id']}",
                "ext": ext,
                "protocol": f"{stream['protocol']}+{audio['protocol']}",
                "requested_formats": [stream, audio],
            }
        else:
            continue
        choices[_short_edge(stream)] = selected
    return choices


def build_formats(info: Stream, ffmpeg_ready: bool) -> list[FormatOption]:
    streams = _streams(info)
    formats = []
    for ext in ("mp4", "webm"):
        choices = video_choices(streams, ext, ffmpeg_ready)
        if not choices:
            continue
        heights = sorted((height for height in choices if 0 < height <= 9999), reverse=True)
        quality_labels = [("best", "Best available")]
        quality_labels.extend((str(height), f"{height}p") for height in heights)
        for quality, label in quality_labels:
            formats.append(FormatOption(
                id=f"video-{ext}-{quality}", label=label, mode="video", quality=quality, ext=ext
            ))

    has_audio = any(_has_track(stream, "acodec") for stream in streams)
    if ffmpeg_ready and has_audio:
        for ext, quality, label in AUDIO_FORMATS:
            formats.append(FormatOption(
                id=f"audio-{ext}-{quality}", label=label, mode="audio", quality=quality, ext=ext
            ))
    elif any(
        stream.get("ext") == "m4a" and _has_track(stream, "acodec") and not _has_track(stream, "vcodec")
        for stream in streams
    ):
        formats.append(FormatOption(id="audio-m4a-best", label="M4A · AAC", mode="audio", quality="best", ext="m4a"))
    return formats


def validate_download_format(mode: DownloadMode, quality: str, ext: OutputFormat | None) -> tuple[str | None, str]:
    if mode == "video" and ext in (None, "mp4", "webm") and (
        quality == "best" or re.fullmatch(r"[1-9][0-9]{0,3}", quality)
    ):
        return ext or "mp4", quality
    if mode == "audio":
        ext = ext or "mp3"
        quality = "192kbps" if ext == "mp3" and quality == "best" else quality
        if any((ext, quality) == (codec, rate) for codec, rate, _ in AUDIO_FORMATS):
            return ext, quality
    if mode == "image" and ext in (None, "jpg", "png", "webp", "gif") and quality in ("best", "original"):
        return ext, "original"
    raise HTTPException(status_code=400, detail="Invalid download format or quality.")


def select_video(info: Stream, ext: str, quality: str, ffmpeg_ready: bool):
    choices = video_choices(_streams(info), ext, ffmpeg_ready)
    height = max(choices, default=0) if quality == "best" else int(quality)
    if height not in choices:
        raise HTTPException(status_code=422, detail="This video quality is unavailable. Check the link again.")
    yield choices[height]


def select_native_audio(info: Stream):
    audio = next((
        stream for stream in reversed(_streams(info))
        if stream.get("ext") == "m4a" and _has_track(stream, "acodec") and not _has_track(stream, "vcodec")
    ), None)
    if audio is None:
        raise HTTPException(status_code=422, detail="This link has no downloadable M4A audio.")
    yield audio
