# Deployment Guide — Vercel (Frontend) + Railway / Render (Backend)

Use the FastAPI container on **Railway** or **Render** with the Next.js frontend on **Vercel**. The container uses **`yt-dlp`**, a JavaScript runtime for YouTube, and **FFmpeg** to merge separate video and audio streams and convert audio. Video resolution choices come from the source and use the shorter edge for portrait clips.

For the existing SnapFetch deployment, deploy the container in Step 2, set its CORS origin to `https://snap-fetch-downloader.vercel.app`, set `NEXT_PUBLIC_API_URL` on the existing Vercel project to the backend's HTTPS origin, then redeploy the frontend. The backend's `/api/health` should show `"ffmpeg_available": true`. Test a short public Instagram Reel and a YouTube clip that advertises 1080p after connecting the backend.

When the Vercel API URL is blank, the built-in routes can pass through supported direct streams. A private or authorized [Cobalt API instance](https://github.com/imputnet/cobalt/blob/main/docs/api.md) can serve as an optional fallback via `COBALT_API_URL` and `COBALT_API_KEY`. The full format menu requires the FastAPI container.

---

## Step 1 — Push Your Project to GitHub

1. Create a new repository on GitHub (e.g., `snapfetch-media-downloader`).
2. From `B:\Kwakky Project\AntiGravity's Folder\media-downloader`, link and push:

```bash
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git branch -M main
git push -u origin main
```

---

## Step 2 — Deploy the Backend (Choose Railway OR Render)

### Option A: Railway (Fastest, no cold sleep on Hobby plan)
1. Go to [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub Repo**.
2. Select your repo, then open **Settings → Source → Root Directory** and set it to:
   ```text
   backend
   ```
   Railway automatically picks up `backend/railway.json` and `backend/Dockerfile`.
3. Under **Variables**, add:
   - `APP_ENV` = `production`
   - `WEB_CONCURRENCY` = `2`
   - `MAX_FILESIZE_MB` = `250`
   - `ALLOWED_ORIGINS` = `http://localhost:3000` *(you will update this with your Vercel URL in Step 4)*
4. Under **Settings → Networking**, click **Generate Domain** and copy your backend URL (e.g., `https://snapfetch-api.up.railway.app`).
5. Verify it works by opening `https://<YOUR_BACKEND_URL>/api/health` — you should see `"status": "ok"` and `"ffmpeg_available": true`.

### Option B: Render (Free tier available; sleeps after 15 min idle)
1. Go to [render.com](https://render.com) → **New +** → **Blueprint**.
2. Connect your GitHub repo — Render automatically detects `render.yaml`.
3. When prompted for `ALLOWED_ORIGINS`, temporarily enter `http://localhost:3000` (you will update it in Step 4) and leave `ALLOWED_ORIGIN_REGEX` blank or set `^https://.*\.vercel\.app$` if you want Vercel preview links to work too.
4. Click **Apply** and wait for the Docker build to finish.
5. Copy your Render service URL (e.g., `https://snapfetch-api.onrender.com`) and verify `https://<YOUR_BACKEND_URL>/api/health`.

---

## Step 3 — Deploy the Frontend to Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repo.
2. In **Configure Project**:
   - **Root Directory:** click **Edit** and select `frontend`
   - **Framework Preset:** Next.js (auto-detected)
3. Expand **Environment Variables** and add:
   - `NEXT_PUBLIC_API_URL` = `https://<YOUR_BACKEND_URL>` *(no trailing slash)*
4. Click **Deploy**.
5. Once live, copy your production URL (e.g., `https://snapfetch.vercel.app`).

---

## Step 4 — Lock Down Backend CORS to Your Vercel URL

1. Go back to your **Railway** or **Render** backend environment variables.
2. Set:
   ```text
   ALLOWED_ORIGINS=https://snapfetch.vercel.app
   ```
   *(If you use a custom domain, separate multiple origins with commas: `https://snapfetch.vercel.app,https://yourdomain.com`.)*
3. Trigger a restart/redeploy of the backend service so the new CORS setting takes effect.
4. Open your Vercel site — the status indicator should show **Engine Ready** with the active `yt-dlp` version.

---

## Ongoing Maintenance

- **Keep `yt-dlp` current:** Platforms change their video endpoints frequently. Click **Redeploy (Clear Build Cache)** on Railway/Render weekly so Docker installs the latest `yt-dlp`.
- **Rate-limited Instagram / YouTube links:** If datacenter IPs get challenged, upload a Netscape-format `cookies.txt` as a secret file on Render/Railway and set `COOKIES_FILE` to its path.
