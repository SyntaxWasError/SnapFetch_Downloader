import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import type { ResolvedStream } from "./cobalt";
import {
  ApiError,
  BROWSER_UA,
  isAllowedPinterestHost,
  sanitizeFilename,
} from "../validators";

const PINIMG_SIZE_RE = /(https:\/\/i\.pinimg\.com\/)(?:\d+x|originals)(\/[^"'\s<>]+)/i;
const PIN_VIDEO_MP4_RE = /https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\]+\.mp4/gi;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function extractMeta(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, "i"),
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match?.[1]) return decodeHtmlEntities(match[1]);
  }
  return null;
}

async function fetchPinterestHtml(startUrl: string): Promise<{ html: string; finalUrl: string }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop < 6; hop += 1) {
    const parsed = new URL(currentUrl);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !isAllowedPinterestHost(host)) {
      throw new ApiError("Pinterest redirect left allowed domains.", 400);
    }

    const res = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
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

async function resolveBestImageUrl(ogImage: string): Promise<string> {
  const match = ogImage.match(PINIMG_SIZE_RE);
  if (!match) return ogImage;

  const originalCandidate = `${match[1]}originals${match[2]}`;
  try {
    const head = await fetch(originalCandidate, {
      method: "HEAD",
      headers: { "User-Agent": BROWSER_UA },
      signal: AbortSignal.timeout(6_000),
    });
    if (head.ok) return originalCandidate;
  } catch {
    // Keep og:image fallback
  }
  return ogImage;
}

function inferImageExt(imageUrl: string): string {
  const path = new URL(imageUrl).pathname.toLowerCase();
  if (path.endsWith(".png")) return "png";
  if (path.endsWith(".webp")) return "webp";
  if (path.endsWith(".gif")) return "gif";
  return "jpg";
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
  const normalizedHtml = html.replace(/\\u002F/g, "/").replace(/\\\//g, "/");
  const mp4Matches = Array.from(new Set(normalizedHtml.match(PIN_VIDEO_MP4_RE) || []));
  const preferredVideo =
    mp4Matches.find((u) => u.includes("/720p/") || u.includes("expMp4")) ||
    mp4Matches[0] ||
    null;

  const bestImage = ogImage ? await resolveBestImageUrl(ogImage) : null;

  if (!preferredVideo && !bestImage) {
    throw new ApiError("No downloadable video or image found on this Pinterest link.", 400);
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
      label: "Best Quality Video (MP4)",
      mode: "video",
      quality: "best",
      ext: "mp4",
      note: "No watermark",
    });
  }

  if (pin.imageUrl) {
    const ext = inferImageExt(pin.imageUrl);
    formats.push({
      id: "image-original",
      label: pin.videoUrl ? "Cover Image (Original)" : "Original Image (High Resolution)",
      mode: "image",
      quality: "original",
      ext,
      note: "No watermark",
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
): Promise<ResolvedStream> {
  const pin = await parsePin(url);
  const baseName = sanitizeFilename(pin.title, "pinterest_pin");

  if (mode === "video" && pin.videoUrl) {
    return {
      downloadUrl: pin.videoUrl,
      filename: `${baseName}.mp4`,
      contentType: "video/mp4",
    };
  }

  if (pin.imageUrl) {
    const ext = inferImageExt(pin.imageUrl);
    const contentType =
      ext === "png"
        ? "image/png"
        : ext === "webp"
          ? "image/webp"
          : ext === "gif"
            ? "image/gif"
            : "image/jpeg";
    return {
      downloadUrl: pin.imageUrl,
      filename: `${baseName}.${ext}`,
      contentType,
    };
  }

  throw new ApiError("Requested Pinterest media format is unavailable.", 400);
}
