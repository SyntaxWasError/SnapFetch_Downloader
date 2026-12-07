import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import { PLATFORMS, type PlatformType } from "@/lib/platforms";
import { isAllowedMediaCdnUrl, sanitizeFilename } from "../validators";

export interface ResolvedStream {
  downloadUrl: string;
  filename: string;
  contentType: string;
  headers?: Record<string, string>;
}

const contentTypes = {
  mp4: "video/mp4",
  mp3: "audio/mpeg",
} as const;

export async function resolveWithCobalt(
  sourceUrl: string,
  mode: DownloadMode,
  quality: string,
  format: string | null,
): Promise<ResolvedStream | null> {
  const apiUrl = process.env.COBALT_API_URL?.trim();
  const ext = mode === "audio" ? "mp3" : "mp4";
  if (!apiUrl || mode === "image" || (format && format !== ext)) return null;
  // Cobalt negotiates the output resolution. Advertise it only as best available.
  if (mode === "video" ? quality !== "best" : !["best", "128kbps"].includes(quality)) return null;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const key = process.env.COBALT_API_KEY?.trim();
  if (key) headers.Authorization = "Api-Key " + key;

  try {
    const endpoint = new URL(apiUrl);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) return null;
    const res = await fetch(new URL("/", endpoint), {
      method: "POST",
      redirect: "error",
      headers,
      body: JSON.stringify({
        url: sourceUrl,
        downloadMode: mode === "audio" ? "audio" : "auto",
        videoQuality: "max",
        youtubeVideoContainer: "mp4",
        audioFormat: "mp3",
        audioBitrate: "128",
        localProcessing: "disabled",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      status?: string;
      url?: string;
      filename?: string;
      picker?: Array<{ url?: string; type?: string }>;
    };

    let downloadUrl: string | undefined;
    let filename: string | undefined;
    if (data.status === "tunnel" || data.status === "redirect") {
      downloadUrl = data.url;
      filename = data.filename;
    } else if (data.status === "picker" && mode === "video") {
      downloadUrl = data.picker?.find((item) => item.type === "video")?.url;
      filename = "snapfetch.mp4";
    }
    if (!downloadUrl || !filename?.toLowerCase().endsWith("." + ext) || !isAllowedMediaCdnUrl(downloadUrl)) {
      return null;
    }
    const stem = sanitizeFilename(filename.slice(0, -ext.length - 1), "snapfetch");
    return { downloadUrl, filename: stem + "." + ext, contentType: contentTypes[ext] };
  } catch {
    return null;
  }
}

export async function extractCobaltInfo(url: string, platform: PlatformType): Promise<MediaInfoResponse | null> {
  const [video, audio] = await Promise.all([
    resolveWithCobalt(url, "video", "best", "mp4"),
    resolveWithCobalt(url, "audio", "128kbps", "mp3"),
  ]);
  const formats: FormatOption[] = [];
  if (video) formats.push({ id: "video-mp4-best", label: "Best available", mode: "video", quality: "best", ext: "mp4" });
  if (audio) formats.push({ id: "audio-mp3-128", label: "MP3 · 128 kbps", mode: "audio", quality: "128kbps", ext: "mp3" });
  if (!formats.length) return null;
  return {
    title: PLATFORMS[platform].label + " media",
    platform,
    media_type: video ? "video" : "audio",
    thumbnail: null,
    uploader: null,
    duration: null,
    webpage_url: url,
    formats,
  };
}
