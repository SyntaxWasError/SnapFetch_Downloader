import type { DownloadMode, MediaInfoResponse } from "@/lib/api";
import type { PlatformType } from "@/lib/platforms";
import { extractCobaltInfo, resolveWithCobalt, type ResolvedStream } from "./cobalt";
import { extractInstagramInfo, resolveInstagramDownload } from "./instagram";
import { ApiError } from "../validators";
import { extractPinterestInfo, resolvePinterestDownload } from "./pinterest";
import { extractTikTokInfo, resolveTikTokDownload } from "./tiktok";
import { extractYouTubeInfo, resolveYouTubeDownload } from "./youtube";

export async function extractMediaInfoByPlatform(
  url: string,
  platform: PlatformType,
): Promise<MediaInfoResponse> {
  const extractors = { tiktok: extractTikTokInfo, pinterest: extractPinterestInfo, youtube: extractYouTubeInfo, instagram: extractInstagramInfo };
  try {
    return await extractors[platform](url);
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) throw error;
    const fallback = await extractCobaltInfo(url, platform);
    if (fallback) return fallback;
    throw error;
  }
}

export async function resolveDownloadByPlatform(
  url: string,
  platform: PlatformType,
  mode: DownloadMode,
  quality: string,
  format: string | null,
): Promise<ResolvedStream> {
  const allowedFormats = {
    video: ["mp4", "webm"],
    audio: ["mp3", "m4a", "wav", "opus", "flac"],
    image: ["jpg", "png", "webp", "gif"],
  };
  if (format !== null && !allowedFormats[mode].includes(format)) {
    throw new ApiError("Invalid download format for this media type.", 400);
  }
  const resolvers = { tiktok: resolveTikTokDownload, pinterest: resolvePinterestDownload, youtube: resolveYouTubeDownload, instagram: resolveInstagramDownload };
  try {
    return await resolvers[platform](url, mode, quality, format);
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) throw error;
    const fallback = await resolveWithCobalt(url, mode, quality, format);
    if (fallback) return fallback;
    throw error;
  }
}
