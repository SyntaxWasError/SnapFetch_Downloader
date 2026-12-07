import type { PlatformType } from "@/lib/platforms";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

const TIKTOK_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
]);

const INSTAGRAM_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "instagr.am",
  "www.instagr.am",
]);

const PINTEREST_SHORT_HOSTS = new Set(["pin.it", "www.pin.it"]);
const PINTEREST_HOST_RE =
  /^(?:[a-z]{2,3}\.)?(?:www\.)?pinterest\.(?:com|co\.uk|ca|de|fr|jp|es|it|com\.au|com\.mx|ph|cl|pt|at|ch|dk|ie|nz|se|kr|id)$/;

const ALLOWED_MEDIA_CDN_SUFFIXES = [
  "googlevideo.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokv.com",
  "tiktok.com",
  "tikwm.com",
  "musical.ly",
  "byteoversea.com",
  "ibytedtos.com",
  "pinimg.com",
  "cdninstagram.com",
  "fbcdn.net",
  "instagram.com",
];

export function isAllowedPinterestHost(host: string): boolean {
  return PINTEREST_SHORT_HOSTS.has(host) || PINTEREST_HOST_RE.test(host);
}

export function validateAndDetectPlatform(rawUrl: string): {
  url: string;
  platform: PlatformType;
} {
  const url = (rawUrl || "").trim();
  if (url.length < 8 || url.length > 2048) {
    throw new ApiError("Enter a valid media URL.", 400);
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ApiError("Invalid URL format.", 400);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ApiError("URL must start with http:// or https://", 400);
  }

  if (parsed.username || parsed.password) {
    throw new ApiError("URLs with embedded credentials are not allowed.", 400);
  }

  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new ApiError("Non-standard ports are not allowed.", 400);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) {
    throw new ApiError("Invalid URL hostname.", 400);
  }

  if (YOUTUBE_HOSTS.has(host)) return { url, platform: "youtube" };
  if (TIKTOK_HOSTS.has(host)) return { url, platform: "tiktok" };
  if (INSTAGRAM_HOSTS.has(host)) return { url, platform: "instagram" };
  if (isAllowedPinterestHost(host)) return { url, platform: "pinterest" };

  throw new ApiError(
    "Unsupported platform. Only YouTube, TikTok, Instagram, and Pinterest links are supported.",
    400,
  );
}

export function isAllowedMediaCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");

    // Allow configured Cobalt instance host if present
    const cobaltEnv = process.env.COBALT_API_URL;
    if (cobaltEnv) {
      try {
        const cobaltHost = new URL(cobaltEnv).hostname.toLowerCase().replace(/\.$/, "");
        if (host === cobaltHost) return true;
      } catch {
        // Ignore malformed env
      }
    }

    return ALLOWED_MEDIA_CDN_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
  } catch {
    return false;
  }
}

export function sanitizeFilename(name: string, fallback = "media"): string {
  const cleaned = (name || "")
    .replace(/[\\/:*?"<>|\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return cleaned ? cleaned.slice(0, 90) : fallback;
}

// Simple per-instance sliding window rate limiter for basic abuse protection
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs = 60_000): void {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    return;
  }
  if (bucket.count >= maxRequests) {
    throw new ApiError("Too many requests. Please wait a minute and try again.", 429);
  }
  bucket.count += 1;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
