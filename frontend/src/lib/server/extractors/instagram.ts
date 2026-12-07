import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import type { ResolvedStream } from "./cobalt";
import { extractMeta, imageContentType, inferImageExt } from "./mediaHtml";
import { ApiError, BROWSER_UA, isAllowedMediaCdnUrl, sanitizeFilename } from "../validators";

const POST_PATH = /^\/(?!share\/)(?:[^/]+\/)?(p|reels?|tv)\/([A-Za-z0-9_-]+)(?:\/|$)/i;
const SHARE_PATH = /^\/share\/(?:(?:reels?|p)\/)?[A-Za-z0-9_-]+\/?$/i;
const HEADERS = { "User-Agent": BROWSER_UA, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" };
const INSTAGRAM_HOSTS = new Set(["www.instagram.com", "instagram.com", "www.instagr.am", "instagr.am"]);

async function canonicalPost(rawUrl: string) {
  let url = new URL(rawUrl);
  if (SHARE_PATH.test(url.pathname)) {
    const signal = AbortSignal.timeout(6500);
    for (let hop = 0; hop < 3 && !POST_PATH.test(url.pathname); hop += 1) {
      if (!INSTAGRAM_HOSTS.has(url.hostname) || url.username || url.password || url.port || url.protocol !== "https:") {
        throw new ApiError("Invalid Instagram share link.", 400);
      }
      const response = await fetch(url, { redirect: "manual", headers: HEADERS, signal });
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || response.status < 300 || response.status >= 400) break;
      url = new URL(location, url);
    }
    if (!INSTAGRAM_HOSTS.has(url.hostname) || !POST_PATH.test(url.pathname)) {
      throw new ApiError("Instagram did not resolve the share link. Open it in Instagram and copy the post or Reel link.", 422);
    }
  }

  const match = url.pathname.match(POST_PATH);
  if (!match || SHARE_PATH.test(url.pathname)) {
    throw new ApiError("Use a public Instagram post or Reel link.", 400);
  }
  const kind = match[1].toLowerCase() === "reels" ? "reel" : match[1].toLowerCase();
  return { url: "https://www.instagram.com/" + kind + "/" + match[2] + "/", kind, shortcode: match[2] };
}

function extractMediaUrl(...sources: (string | null | undefined)[]): string | null {
  for (const source of sources) {
    const url = source?.replace(/\\u0026/gi, "&").replace(/\\\//g, "/").replace(/&amp;/g, "&");
    if (url && isAllowedMediaCdnUrl(url)) {
      const host = new URL(url).hostname;
      if (host.endsWith(".cdninstagram.com") || host.endsWith(".fbcdn.net")) return url;
    }
  }
  return null;
}

function readPost(html: string) {
  const ogVideo = extractMeta(html, "og:video:url") || extractMeta(html, "og:video");
  const videoUrl = extractMediaUrl(
    extractMeta(html, "og:video:secure_url"),
    ogVideo,
    html.match(/"video_url"\s*:\s*"(https:[^"]+)"/i)?.[1],
    html.match(/"video_versions"\s*:\s*\[\s*\{[^{}]*?"url"\s*:\s*"(https:[^"]+)"/i)?.[1],
  );
  const imageUrl = extractMediaUrl(
    html.match(/"display_url"\s*:\s*"(https:[^"]+)"/i)?.[1],
    html.match(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/i)?.[1],
    extractMeta(html, "og:image"),
  );
  const genericTitle = /^instagram(?:\s*[-–:|]\s*.*)?$/i;
  const title = extractMeta(html, "og:title");
  return {
    videoUrl,
    imageUrl,
    videoPost: !!ogVideo || /"is_video"\s*:\s*true/.test(html),
    title: title && !genericTitle.test(title) ? title.slice(0, 100) : null,
  };
}

async function readInstagram(url: string) {
  const post = await canonicalPost(url);
  const signal = AbortSignal.timeout(9000);
  const embed = "https://www.instagram.com/p/" + post.shortcode + "/embed/";
  const responses = await Promise.all(
    [post.url, embed, embed + "captioned/"].map(async (address) => {
      try {
        const response = await fetch(address, { headers: HEADERS, redirect: "manual", signal });
        if (response.ok) return readPost(await response.text());
        await response.body?.cancel();
      } catch {
        // Another public page may still expose the post.
      }
      return null;
    }),
  );
  const media = responses.find((item) => item?.videoUrl)
    || responses.find((item) => item?.imageUrl && (item.title || post.kind !== "p"));
  const videoPost = post.kind !== "p" || responses.some((item) => item?.videoPost);
  if (!media || (videoPost && !media.videoUrl)) {
    throw new ApiError("Instagram did not provide media to this server. Check that the post or Reel is public.", 422);
  }
  return {
    ...media,
    title: media.title || responses.find((item) => item?.title)?.title || (media.videoUrl ? "Instagram video" : "Instagram image"),
    url: post.url,
  };
}

export async function extractInstagramInfo(url: string): Promise<MediaInfoResponse> {
  const post = await readInstagram(url);
  const formats: FormatOption[] = [];
  if (post.videoUrl) {
    formats.push({ id: "video-mp4-best", label: "Best available", mode: "video", quality: "best", ext: "mp4" });
  }
  if (post.imageUrl) {
    formats.push({
      id: "image-original",
      label: post.videoUrl ? "Cover image" : "Original image",
      mode: "image",
      quality: "original",
      ext: inferImageExt(post.imageUrl),
    });
  }
  return {
    title: post.title,
    platform: "instagram",
    media_type: post.videoUrl ? "video" : "image",
    thumbnail: post.imageUrl,
    uploader: null,
    duration: null,
    webpage_url: post.url,
    formats,
  };
}

export async function resolveInstagramDownload(url: string, mode: DownloadMode, quality: string, format: string | null): Promise<ResolvedStream> {
  const post = await readInstagram(url);
  const stem = sanitizeFilename(post.title, "instagram_media");
  if (mode === "video" && quality === "best" && (!format || format === "mp4") && post.videoUrl) {
    return { downloadUrl: post.videoUrl, contentType: "video/mp4", filename: stem + ".mp4" };
  }
  if (mode === "image" && ["best", "original"].includes(quality) && post.imageUrl) {
    const ext = inferImageExt(post.imageUrl);
    if (!format || format === ext) {
      return { downloadUrl: post.imageUrl, contentType: imageContentType(ext), filename: stem + "." + ext };
    }
  }
  throw new ApiError("The requested Instagram format is unavailable. Check the link again.", 422);
}
