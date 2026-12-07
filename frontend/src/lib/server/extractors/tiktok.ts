import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import type { ResolvedStream } from "./cobalt";
import { ApiError, BROWSER_UA, isAllowedMediaCdnUrl, sanitizeFilename } from "../validators";

interface TikWmData {
  title?: string;
  cover?: string;
  origin_cover?: string;
  duration?: number;
  play?: string;
  hdplay?: string;
  music?: string;
  author?: {
    unique_id?: string;
    nickname?: string;
  };
}

interface TikWmResponse {
  code?: number;
  data?: TikWmData;
}

function absolutizeTikWmUrl(pathOrUrl?: string): string | null {
  if (!pathOrUrl) return null;
  try {
    const url = new URL(pathOrUrl, "https://www.tikwm.com");
    if (url.protocol === "http:") url.protocol = "https:";
    return isAllowedMediaCdnUrl(url.href) ? url.href : null;
  } catch {
    return null;
  }
}

async function fetchTikWm(url: string): Promise<TikWmData> {
  const form = new URLSearchParams({ url, hd: "1" });
  const res = await fetch("https://www.tikwm.com/api/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "User-Agent": BROWSER_UA,
      Accept: "application/json",
    },
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new ApiError("TikTok extractor service is temporarily unavailable.", 502);
  }
  const payload = (await res.json()) as TikWmResponse;
  if (payload.code !== 0 || !payload.data) {
    throw new ApiError(
      "Could not retrieve this TikTok post. Check that the video is public.",
      422,
    );
  }
  return payload.data;
}

export async function extractTikTokInfo(url: string): Promise<MediaInfoResponse> {
  const data = await fetchTikWm(url);
  const formats: FormatOption[] = [];
  const hd = absolutizeTikWmUrl(data.hdplay);
  const standard = absolutizeTikWmUrl(data.play);
  if (hd || standard) {
    formats.push({
      id: "video-best",
      label: "Best available",
      mode: "video",
      quality: "best",
      ext: "mp4",
    });
  }
  if (hd && standard && hd !== standard) {
    formats.push({
      id: "video-standard",
      label: "Standard",
      mode: "video",
      quality: "standard",
      ext: "mp4",
    });
  }
  if (absolutizeTikWmUrl(data.music)) {
    formats.push({
      id: "audio-mp3-original",
      label: "Original sound · MP3",
      mode: "audio",
      quality: "original",
      ext: "mp3",
    });
  }
  if (formats.length === 0) {
    throw new ApiError("No downloadable streams found for this TikTok post.", 422);
  }
  const author = data.author?.nickname || (data.author?.unique_id ? `@${data.author.unique_id}` : null);
  return {
    title: data.title?.trim() || "TikTok Video",
    platform: "tiktok",
    media_type: formats.some((format) => format.mode === "video") ? "video" : "audio",
    thumbnail: absolutizeTikWmUrl(data.origin_cover || data.cover),
    uploader: author,
    duration: typeof data.duration === "number" ? Math.round(data.duration) : null,
    webpage_url: url,
    formats,
  };
}

export async function resolveTikTokDownload(
  url: string,
  mode: DownloadMode,
  quality: string,
  format: string | null,
): Promise<ResolvedStream> {
  const data = await fetchTikWm(url);
  const baseName = sanitizeFilename(data.title || "", "tiktok_video");

  if (mode === "audio" && (!format || format === "mp3") && (quality === "original" || (!format && ["best", "192kbps"].includes(quality)))) {
    const musicUrl = absolutizeTikWmUrl(data.music);
    if (musicUrl) {
      return { downloadUrl: musicUrl, filename: baseName + ".mp3", contentType: "audio/mpeg" };
    }
  }

  if (mode === "video" && (!format || format === "mp4")) {
    const hd = absolutizeTikWmUrl(data.hdplay);
    const standard = absolutizeTikWmUrl(data.play);
    const chosenUrl = quality === "best"
      ? hd || standard
      : quality === "standard" || (!format && quality === "720") ? standard : null;
    if (chosenUrl) {
      return { downloadUrl: chosenUrl, filename: baseName + ".mp4", contentType: "video/mp4" };
    }
  }

  throw new ApiError("The requested TikTok format is unavailable. Check the link again.", 422);
}
