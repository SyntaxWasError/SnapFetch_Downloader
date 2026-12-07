# SnapFetch — Multi-Platform Media Downloader

Full-stack web application for downloading public media from **YouTube**, **TikTok**, **Instagram**, and **Pinterest**. The format menu lists the choices returned for each link. With the FFmpeg backend, these can include MP4 and WebM at the source's available resolutions, MP3 at 128, 192, or 320 kbps, M4A, Opus, FLAC, and WAV.

> **Notice:** Intended for personal archival, Creative Commons content, or media you have permission to download. Respect creator copyrights and each platform's Terms of Service.

---

## Project Structure

```text
media-downloader/
├── docker-compose.yml          # Runs backend + frontend (+ optional Nginx proxy)
├── .env.example                # Shared Docker Compose environment variables
├── nginx/
│   └── nginx.conf              # Optional single-origin reverse proxy (proxy_buffering off)
├── backend/
│   ├── Dockerfile              # Python 3.12 + FFmpeg + Node.js + non-root user
│   ├── requirements.txt
│   └── app/
│       ├── main.py             # FastAPI app, CORS, SlowAPI rate limiter
│       ├── config.py           # Environment-driven Pydantic settings
│       ├── limiter.py          # IP-based SlowAPI limiter instance
│       ├── schemas.py          # Request/response models
│       ├── routers/
│       │   └── media.py        # GET /api/health, POST /api/info, GET /api/download
│       └── services/
│           ├── validators.py   # Strict domain allowlist (SSRF protection) & filename sanitizer
│           ├── extractor.py    # yt-dlp info + video/audio download & FFmpeg merging
│           └── pinterest.py    # Fallback parser for static Pinterest image pins
└── frontend/
    ├── Dockerfile              # Multi-stage standalone Next.js build
    ├── next.config.ts
    └── src/
        ├── app/
        │   ├── globals.css
        │   ├── layout.tsx
        │   └── page.tsx        # Main downloader UI
        ├── components/
        │   ├── MediaPreviewCard.tsx
        │   ├── PlatformBadges.tsx
        │   ├── StatusBanner.tsx
        │   └── UrlInputForm.tsx
        └── lib/
            ├── api.ts          # Typed API helpers
            └── platforms.ts    # Client-side platform detection & formatting
```

---

## Quick Start with Docker (Recommended)

Docker automatically bundles **FFmpeg**, **Python**, **Node.js**, and **Next.js**, so you do not need to install FFmpeg manually.

```bash
cp .env.example .env
docker compose up --build
```

- **Website:** `http://localhost:3000`
- **Backend API:** `http://localhost:8000`
- **Health Check:** `http://localhost:8000/api/health`

### Optional: Run Behind Nginx (Single Origin on Port 80)

Set `NEXT_PUBLIC_API_URL=/` (so requests go to `/api/...` on the same origin) in `.env`, then run:

```bash
docker compose --profile proxy up --build
```

---

## Local Development (Without Docker)

### 1. Backend (FastAPI)

Requires **Python 3.10+**, **FFmpeg** on `PATH` (`winget install Gyan.FFmpeg` on Windows, `brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Linux), and **Node.js 22+** or **Deno 2.6+** for YouTube extraction.

```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js)

Requires **Node.js 18+**.

```bash
cd frontend
npm install
# Set NEXT_PUBLIC_API_URL=http://localhost:8000 in .env.local to use FastAPI.
npm run dev
```

Open `http://localhost:3000`.

If `NEXT_PUBLIC_API_URL` is blank, SnapFetch uses the built-in Next.js routes for direct media streams. See the [deployment guide](DEPLOY.md) to enable the full format menu on Vercel.

---

## Production Maintenance Tips

1. **Keep `yt-dlp` updated weekly:** Platforms change extractors frequently. Rebuild the backend Docker image with `--no-cache` (`docker compose build --no-cache backend`) to pull the newest `yt-dlp`.
2. **Cookies for rate-limited links (optional):** For Instagram or datacenter-blocked YouTube videos, mount a read-only Netscape-format `cookies.txt` and set `COOKIES_FILE=/app/cookies.txt` in `.env`.
3. **HTTPS:** Put Cloudflare or Caddy/Certbot in front of Nginx when deploying to a public domain.
