import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import { resolveWithCobalt, type ResolvedStream } from "./cobalt";
import { ApiError, BROWSER_UA, sanitizeFilename } from "../validators";

const SHORTCODE_RE = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i;

function extractShortcode(url: string): string {
  const match = new URL(url).pathname.match(SHORTCODE_RE);
  if (!match?.[1]) {
    throw new ApiError(
      "Unsupported Instagram link. Use a public post or Reel link (/p/... or /reel/...).",
      400,
    );
  }
  return match[1];
}

function unescapeJsonUrl(raw: string): string {
  return raw
    .replace(/\\u0026/g, "&")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&");
}

interface ParsedInstagram {
  title: string;
  uploader: string | null;
  thumbnail: string | null;
  videoUrl: string | null;
  imageUrl: string | null;
}

async function parseInstagramEmbed(url: string): Promise<ParsedInstagram> {
  const shortcode = extractShortcode(url);
  const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;

  const res = await fetch(embedUrl, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new ApiError(
      "Instagram rejected the request. Make sure the post/Reel is public.",
      400,
    );
  }

  const html = await res.text();

  const videoMatch = html.match(/"video_url":"(https:[^"]+)"/);
  const displayMatch = html.match(/"display_url":"(https:[^"]+)"/);
  const imgTagMatch = html.match(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/i);
  const userMatch = html.match(/"username":"([^"]+)"/) || html.match(/class="UsernameText">([^<]+)</);
  const captionMatch = html.match(/class="Caption"[^>]*>([\s\S]*?)<\/div>/i);

  const videoUrl = videoMatch?.[1] ? unescapeJsonUrl(videoMatch[1]) : null;
  const imageUrl = displayMatch?.[1]
    ? unescapeJsonUrl(displayMatch[1])
    : imgTagMatch?.[1]
      ? unescapeJsonUrl(imgTagMatch[1])
      : null;

  if (!videoUrl && !imageUrl) {
    throw new ApiError(
      "Instagram requires login or blocked extraction for this post. Public Reels work best; for full coverage, set COBALT_API_URL in Vercel env vars.",
      400,
    );
  }

  const cleanCaption = captionMatch?.[1]
    ? captionMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 100)
    : "";

  const uploader = userMatch?.[1] ? `@${userMatch[1].replace(/^@/, "")}` : null;
  return {
    title: cleanCaption || (uploader ? `Instagram by ${uploader}` : "Instagram Media"),
    uploader,
    thumbnail: imageUrl,
    videoUrl,
    imageUrl,
  };
}

export async function extractInstagramInfo(url: string): Promise<MediaInfoResponse> {
  const ig = await parseInstagramEmbed(url);
  const formats: FormatOption[] = [];

  if (ig.videoUrl) {
    formats.push({
      id: "video-best",
      label: "Best Quality Video (MP4)",
      mode: "video",
      quality: "best",
      ext: "mp4",
      note: "No watermark",
    });
  }

  if (ig.imageUrl) {
    formats.push({
      id: "image-original",
      label: ig.videoUrl ? "Cover Image (JPG)" : "Original Image (JPG)",
      mode: "image",
      quality: "original",
      ext: "jpg",
      note: "High resolution",
    });
  }

  return {
    title: ig.title,
    platform: "instagram",
    media_type: ig.videoUrl ? "video" : "image",
    thumbnail: ig.thumbnail,
    uploader: ig.uploader,
    duration: null,
    webpage_url: url,
    formats,
  };
}

export async function resolveInstagramDownload(
  url: string,
  mode: DownloadMode,
  quality: string,
): Promise<ResolvedStream> {
  try {
    const ig = await parseInstagramEmbed(url);
    const baseName = sanitizeFilename(ig.title, "instagram_media");

    if (mode !== "image" && ig.videoUrl) {
      return {
        downloadUrl: ig.videoUrl,
        filename: `${baseName}.mp4`,
        contentType: "video/mp4",
      };
    }

    if (ig.imageUrl) {
      return {
        downloadUrl: ig.imageUrl,
        filename: `${baseName}.jpg`,
        contentType: "image/jpeg",
      };
    }

    throw new ApiError("No downloadable media found for this Instagram link.", 400);
  } catch (err) {
    const cobalt = await resolveWithCobalt(url, mode, quality);
    if (cobalt) return cobalt;
    throw err;
  }
}
