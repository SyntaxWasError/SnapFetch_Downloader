import shutil

import yt_dlp
from fastapi import APIRouter, BackgroundTasks, Query, Request
from fastapi.responses import FileResponse

from app.config import get_settings
from app.limiter import limiter
from app.schemas import DownloadMode, HealthResponse, MediaInfoResponse, OutputFormat, UrlRequest
from app.services.extractor import download_media_file, extract_media_info, has_ffmpeg
from app.services.validators import normalize_instagram_post, validate_and_detect_platform

router = APIRouter(prefix="/api", tags=["media"])
settings = get_settings()


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    ffmpeg_ok = has_ffmpeg()
    return HealthResponse(
        status="ok" if ffmpeg_ok else "degraded",
        ffmpeg_available=ffmpeg_ok,
        yt_dlp_version=yt_dlp.version.__version__,
    )


@router.post("/info", response_model=MediaInfoResponse)
@limiter.limit(settings.rate_limit_info)
async def fetch_media_info(request: Request, payload: UrlRequest) -> MediaInfoResponse:
    url, platform = validate_and_detect_platform(payload.url)
    if platform == "instagram":
        url = await normalize_instagram_post(url)
    return await extract_media_info(url=url, platform=platform, settings=settings)


@router.get("/download")
@limiter.limit(settings.rate_limit_download)
async def download_media(
    request: Request,
    background_tasks: BackgroundTasks,
    url: str = Query(..., min_length=8, max_length=2048),
    mode: DownloadMode = Query("video"),
    quality: str = Query("best", max_length=12),
    output_format: OutputFormat | None = Query(None, alias="format"),
) -> FileResponse:
    validated_url, platform = validate_and_detect_platform(url)
    if platform == "instagram":
        validated_url = await normalize_instagram_post(validated_url)
    temp_dir, file_path, filename, media_type = await download_media_file(
        url=validated_url,
        platform=platform,
        mode=mode,
        quality=quality,
        output_format=output_format,
        settings=settings,
    )
    background_tasks.add_task(shutil.rmtree, temp_dir, ignore_errors=True)
    return FileResponse(
        path=file_path,
        filename=filename,
        media_type=media_type,
        headers={"Cache-Control": "no-store"},
    )
