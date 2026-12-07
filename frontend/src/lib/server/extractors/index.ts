import type { DownloadMode, MediaInfoResponse } from "@/lib/api";
import type { PlatformType } from "@/lib/platforms";
import type { ResolvedStream } from "./cobalt";
import { extractInstagramInfo, resolveInstagramDownload } from "./instagram";
import { extractPinterestInfo, resolvePinterestDownload } from "./pinterest";
import { extractTikTokInfo, resolveTikTokDownload } from "./tiktok";
import { extractYouTubeInfo, resolveYouTubeDownload } from "./youtube";

export async function extractMediaInfoByPlatform(
  url: string,
  platform: PlatformType,
): Promise<MediaInfoResponse> {
  switch (platform) {
    case "tiktok":
      return extractTikTokInfo(url);
    case "pinterest":
      return extractPinterestInfo(url);
    case "youtube":
      return extractYouTubeInfo(url);
    case "instagram":
      return extractInstagramInfo(url);
  }
}

export async function resolveDownloadByPlatform(
  url: string,
  platform: PlatformType,
  mode: DownloadMode,
  quality: string,
): Promise<ResolvedStream> {
  switch (platform) {
    case "tiktok":
      return resolveTikTokDownload(url, mode, quality);
    case "pinterest":
      return resolvePinterestDownload(url, mode);
    case "youtube":
      return resolveYouTubeDownload(url, mode, quality);
    case "instagram":
      return resolveInstagramDownload(url, mode, quality);
  }
}
