import type { PlatformType } from "./platforms";

export type DownloadMode = "video" | "audio" | "image";

export interface FormatOption {
  id: string;
  label: string;
  mode: DownloadMode;
  quality: string;
  ext: string;
  note?: string | null;
}

export interface MediaInfoResponse {
  title: string;
  platform: PlatformType;
  media_type: "video" | "image";
  thumbnail: string | null;
  uploader: string | null;
  duration: number | null;
  webpage_url: string;
  formats: FormatOption[];
}

export interface HealthResponse {
  status: "ok" | "degraded";
  ffmpeg_available: boolean;
  yt_dlp_version: string;
}

const rawApiBase = process.env.NEXT_PUBLIC_API_URL;
const API_BASE = (
  rawApiBase === undefined
    ? "http://localhost:8000"
    : rawApiBase === "/"
      ? ""
      : rawApiBase
).replace(/\/+$/, "");

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error("Backend unreachable");
  }
  return res.json();
}

export async function fetchMediaInfo(url: string, signal?: AbortSignal): Promise<MediaInfoResponse> {
  let res: Response;
  try {
    res = await fetch(API_BASE + "/api/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Couldn’t reach the download engine. Check its status in Help.");
  }


  if (!res.ok) {
    let message = "Unable to fetch media details.";
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      }
    } catch {
      // Keep fallback message
    }
    throw new Error(message);
  }

  return res.json();
}

export function buildDownloadUrl(url: string, format: FormatOption): string {
  const params = new URLSearchParams({
    url,
    mode: format.mode,
    quality: format.quality,
  });
  return `${API_BASE}/api/download?${params.toString()}`;
}
