from typing import List, Literal, Optional

from pydantic import BaseModel, Field

PlatformType = Literal["youtube", "tiktok", "instagram", "pinterest"]
DownloadMode = Literal["video", "audio", "image"]
QualityOption = Literal["best", "1080", "720", "480", "360", "320kbps", "192kbps", "original"]


class UrlRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048, description="Media URL to inspect")


class FormatOption(BaseModel):
    id: str
    label: str
    mode: DownloadMode
    quality: QualityOption
    ext: str
    note: Optional[str] = None


class MediaInfoResponse(BaseModel):
    title: str
    platform: PlatformType
    media_type: Literal["video", "image"]
    thumbnail: Optional[str] = None
    uploader: Optional[str] = None
    duration: Optional[int] = None
    webpage_url: str
    formats: List[FormatOption]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    ffmpeg_available: bool
    yt_dlp_version: str
