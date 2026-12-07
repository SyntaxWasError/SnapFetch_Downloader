import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import { resolveWithCobalt, type ResolvedStream } from "./cobalt";
import { ApiError, BROWSER_UA, sanitizeFilename } from "../validators";

interface TikWmData {
  id?: string;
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
  msg?: string;
  data?: TikWmData;
}

function absolutizeTikWmUrl(pathOrUrl?: string): string | null {
  if (!pathOrUrl) return null;
  if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) {
    return pathOrUrl;
  }
  return `https://www.tikwm.com${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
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
      payload.msg || "Could not extract this TikTok link. Make sure the video is public.",
      400,
    );
  }
  return payload.data;
}

export async function extractTikTokInfo(url: string): Promise<MediaInfoResponse> {
  const data = await fetchTikWm(url);
  const formats: FormatOption[] = [];

  if (data.hdplay) {
    formats.push({
      id: "video-best",
      label: "Best HD Video (MP4)",
      mode: "video",
      quality: "best",
      ext: "mp4",
      note: "No watermark · HD",
    });
  }

  if (data.play) {
    formats.push({
      id: "video-720",
      label: data.hdplay ? "Standard Video (MP4)" : "Best Video (MP4)",
      mode: "video",
      quality: data.hdplay ? "720" : "best",
      ext: "mp4",
      note: "No watermark",
    });
  }

  if (data.music) {
    formats.push({
      id: "audio-192",
      label: "Original Sound (MP3)",
      mode: "audio",
      quality: "192kbps",
      ext: "mp3",
      note: "Audio only",
    });
  }

  if (formats.length === 0) {
    throw new ApiError("No downloadable streams found for this TikTok post.", 400);
  }

  const author = data.author?.nickname || (data.author?.unique_id ? `@${data.author.unique_id}` : null);
  return {
    title: data.title?.trim() || "TikTok Video",
    platform: "tiktok",
    media_type: "video",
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
): Promise<ResolvedStream> {
  try {
    const data = await fetchTikWm(url);
    const baseName = sanitizeFilename(data.title || "", "tiktok_video");

    if (mode === "audio") {
      const musicUrl = absolutizeTikWmUrl(data.music);
      if (!musicUrl) throw new ApiError("No audio track available for this TikTok.", 400);
      return {
        downloadUrl: musicUrl,
        filename: `${baseName}.mp3`,
        contentType: "audio/mpeg",
      };
    }

    const chosenUrl =
      quality === "best"
        ? absolutizeTikWmUrl(data.hdplay || data.play)
        : absolutizeTikWmUrl(data.play || data.hdplay);

    if (!chosenUrl) {
      throw new ApiError("No video stream available for this TikTok.", 400);
    }

    return {
      downloadUrl: chosenUrl,
      filename: `${baseName}.mp4`,
      contentType: "video/mp4",
    };
  } catch (err) {
    const fallback = await resolveWithCobalt(url, mode, quality);
    if (fallback) return fallback;
    throw err;
  }
}
