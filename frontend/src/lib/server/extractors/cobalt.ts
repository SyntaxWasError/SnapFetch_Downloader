import type { DownloadMode } from "@/lib/api";

export interface ResolvedStream {
  downloadUrl: string;
  filename: string;
  contentType: string;
  headers?: Record<string, string>;
}

/**
 * Optional Cobalt API fallback when `COBALT_API_URL` is configured in Vercel env vars.
 * Compatible with Cobalt v10 REST API (`POST /`).
 */
export async function resolveWithCobalt(
  sourceUrl: string,
  mode: DownloadMode,
  quality: string,
): Promise<ResolvedStream | null> {
  const apiUrl = process.env.COBALT_API_URL?.trim().replace(/\/+$/, "");
  if (!apiUrl) return null;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (process.env.COBALT_API_KEY?.trim()) {
    headers.Authorization = `Api-Key ${process.env.COBALT_API_KEY.trim()}`;
  }

  const videoQuality =
    quality === "1080" || quality === "720" || quality === "480" || quality === "360"
      ? quality
      : "1080";

  const body: Record<string, unknown> = {
    url: sourceUrl,
    downloadMode: mode === "audio" ? "audio" : "auto",
    videoQuality,
    audioFormat: "mp3",
    tiktokFullAudio: true,
  };

  try {
    const res = await fetch(`${apiUrl}/`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      status?: string;
      url?: string;
      filename?: string;
      picker?: Array<{ url?: string; type?: string }>;
    };

    const directUrl =
      data.url ||
      (Array.isArray(data.picker) && data.picker[0]?.url) ||
      null;
    if (!directUrl) return null;

    const fallbackExt = mode === "audio" ? "mp3" : mode === "image" ? "jpg" : "mp4";
    return {
      downloadUrl: directUrl,
      filename: data.filename || `snapfetch.${fallbackExt}`,
      contentType:
        mode === "audio"
          ? "audio/mpeg"
          : mode === "image"
            ? "image/jpeg"
            : "video/mp4",
    };
  } catch {
    return null;
  }
}
