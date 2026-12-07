FROM node:22-bookworm-slim AS js-runtime
FROM python:3.12-slim-bookworm

COPY --from=js-runtime /usr/local/bin/node /usr/local/bin/node

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TEMP_DIR=/tmp/mediadl \
    PORT=8000 \
    WEB_CONCURRENCY=2

# Install FFmpeg (for merging video/audio + MP3 conversion) and Node.js (for yt-dlp JS challenges)
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user (UID 1000 required by Hugging Face Spaces) and ephemeral download directory
RUN useradd -m -u 1000 --shell /usr/sbin/nologin appuser \
    && mkdir -p /app /tmp/mediadl \
    && chown -R appuser:appuser /app /tmp/mediadl

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY --chown=appuser:appuser app ./app

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/health', timeout=4)"

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WEB_CONCURRENCY:-2} --proxy-headers --forwarded-allow-ips='*'"]
