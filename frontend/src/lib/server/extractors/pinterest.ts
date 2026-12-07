import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import type { ResolvedStream } from "./cobalt";
import { extractMeta, imageContentType, inferImageExt } from "./mediaHtml";
import {
  ApiError,
  BROWSER_UA,
  isAllowedPinterestHost,
  isAllowedMediaCdnUrl,
  sanitizeFilename,
} from "../validators";

const PINIMG_SIZE_RE = /(https:\/\/i\.pinimg\.com\/)(?:\d+x|originals)(\/[^"'\s<>]+)/i;
const PIN_VIDEO_MP4_RE = /https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\]+\.mp4/gi;

async function fetchPinterestHtml(startUrl: string): Promise<{ html: string; finalUrl: string }> {
  let currentUrl = startUrl;
  const signal = AbortSignal.timeout(12_000);
  for (let hop = 0; hop < 6; hop += 1) {
    const parsed = new URL(currentUrl);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.port || parsed.username || parsed.password || !isAllowedPinterestHost(host)) {
      throw new ApiError("Pinterest redirect left allowed domains.", 400);
    }

    const res = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) break;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!res.ok) {
      throw new ApiError("Could not load this Pinterest pin.", 400);
    }

    return { html: await res.text(), finalUrl: currentUrl };
  }

  throw new ApiError("Too many redirects while loading Pinterest pin.", 400);
}

async function resolveBestImageUrl(ogImage: string): Promise<string | null> {
  if (!isAllowedMediaCdnUrl(ogImage) || new URL(ogImage).hostname !== "i.pinimg.com") return null;
  const match = ogImage.match(PINIMG_SIZE_RE);
  if (!match) return ogImage;

  const originalCandidate = `${match[1]}originals${match[2]}`;
  try {
    const head = await fetch(originalCandidate, {
      method: "HEAD",
      redirect: "error",
      headers: { "User-Agent": BROWSER_UA },
      signal: AbortSignal.timeout(6_000),
    });
    if (head.ok) return originalCandidate;
  } catch {
    // Keep og:image fallback
  }
  return ogImage;
}

interface ParsedPin {
  title: string;
  finalUrl: string;
  thumbnail: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
}

async function parsePin(url: string): Promise<ParsedPin> {
  const { html, finalUrl } = await fetchPinterestHtml(url);
  const ogTitle = extractMeta(html, "og:title") || "Pinterest Pin";
  const ogImage = extractMeta(html, "og:image");

  // Search for direct MP4 streams embedded in Pinterest's initial JSON
  const normalizedHtml = html.replace(/\\u002f/gi, "/").replace(/\\\//g, "/");
  const mp4Matches = Array.from(new Set(normalizedHtml.match(PIN_VIDEO_MP4_RE) || []));
  const ogVideo = extractMeta(html, "og:video:secure_url") || extractMeta(html, "og:video");
  if (ogVideo && isAllowedMediaCdnUrl(ogVideo) && /\.mp4$/i.test(new URL(ogVideo).pathname)) {
    mp4Matches.unshift(ogVideo);
  }
  const preferredVideo =
    mp4Matches.find((u) => u.includes("/720p/") || u.includes("expMp4")) ||
    mp4Matches[0] ||
    null;

  const bestImage = ogImage ? await resolveBestImageUrl(ogImage) : null;

  if (!preferredVideo && (ogVideo || !bestImage)) {
    throw new ApiError("Pinterest did not provide a downloadable stream for this pin.", 422);
  }

  return {
    title: ogTitle,
    finalUrl,
    thumbnail: bestImage,
    imageUrl: bestImage,
    videoUrl: preferredVideo,
  };
}

export async function extractPinterestInfo(url: string): Promise<MediaInfoResponse> {
  const pin = await parsePin(url);
  const formats: FormatOption[] = [];

  if (pin.videoUrl) {
    formats.push({
      id: "video-best",
      label: "Best available",
      mode: "video",
      quality: "best",
      ext: "mp4",
    });
  }

  if (pin.imageUrl) {
    const ext = inferImageExt(pin.imageUrl);
    formats.push({
      id: "image-original",
      label: pin.videoUrl ? "Cover image" : "Original image",
      mode: "image",
      quality: "original",
      ext,
    });
  }

  return {
    title: pin.title,
    platform: "pinterest",
    media_type: pin.videoUrl ? "video" : "image",
    thumbnail: pin.thumbnail,
    uploader: "Pinterest",
    duration: null,
    webpage_url: pin.finalUrl,
    formats,
  };
}

export async function resolvePinterestDownload(
  url: string,
  mode: DownloadMode,
  quality: string,
  format: string | null,
): Promise<ResolvedStream> {
  const pin = await parsePin(url);
  const baseName = sanitizeFilename(pin.title, "pinterest_pin");

  if (mode === "video" && pin.videoUrl && quality === "best" && (!format || format === "mp4")) {
    return {
      downloadUrl: pin.videoUrl,
      filename: `${baseName}.mp4`,
      contentType: "video/mp4",
    };
  }

  if (mode === "image" && pin.imageUrl && ["best", "original"].includes(quality)) {
    const ext = inferImageExt(pin.imageUrl);
    if (!format || format === ext) {
      return { downloadUrl: pin.imageUrl, filename: `${baseName}.${ext}`, contentType: imageContentType(ext) };
    }
  }

  throw new ApiError("Requested Pinterest media format is unavailable.", 422);
}
