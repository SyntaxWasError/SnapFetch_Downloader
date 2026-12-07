from functools import lru_cache
from typing import List, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "SnapFetch Media Downloader API"
    app_env: str = "development"
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    allowed_origin_regex: Optional[str] = None
    max_filesize_mb: int = 250
    rate_limit_info: str = "30/minute"
    rate_limit_download: str = "10/minute"
    cookies_file: Optional[str] = None
    temp_dir: Optional[str] = None
    request_timeout_sec: int = 25

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def max_filesize_bytes(self) -> int:
        return self.max_filesize_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
