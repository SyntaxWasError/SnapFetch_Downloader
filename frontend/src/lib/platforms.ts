export type PlatformType = "youtube" | "tiktok" | "instagram" | "pinterest";

export const PLATFORMS = {
  youtube: {
    label: "YouTube",
    tagline: "Videos & MP3 audio",
    placeholder: "youtu.be/…",
  },
  tiktok: {
    label: "TikTok",
    tagline: "Video downloads",
    placeholder: "tiktok.com/@creator/…",
  },
  instagram: {
    label: "Instagram",
    tagline: "Reels & video posts",
    placeholder: "https://www.instagram.com/reel/…",
  },
  pinterest: {
    label: "Pinterest",
    tagline: "Video & image pins",
    placeholder: "https://www.pinterest.com/pin/…",
  },
} satisfies Record<PlatformType, { label: string; tagline: string; placeholder: string }>;

export const PLATFORM_LIST = Object.keys(PLATFORMS) as PlatformType[];

const platformHosts: Record<Exclude<PlatformType, "pinterest">, readonly string[]> = {
  youtube: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"],
  tiktok: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
  instagram: ["instagram.com", "www.instagram.com", "instagr.am", "www.instagr.am"],
};

// Match the API's supported domains, including Pinterest's regional variants.
const pinterestHost = /^(?:[a-z]{2,3}\.)?(?:www\.)?pinterest\.(?:com|co\.uk|ca|de|fr|jp|es|it|com\.au|com\.mx|ph|cl|pt|at|ch|dk|ie|nz|se|kr|id)$/;

export function normalizeMediaUrl(rawUrl: string): string | null {
  const value = rawUrl.trim();
  if (!value || value.length > 2048 || /\s/.test(value)) return null;

  try {
    const normalized = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : "https://" + value;
    if (!/^https?:\/\//i.test(normalized)) return null;
    const url = new URL(normalized);
    if (url.username || url.password || (url.port && !["80", "443"].includes(url.port))) {
      return null;
    }
    const href = url.href;
    return href.length <= 2048 ? href : null;
  } catch {
    return null;
  }
}

export function detectPlatform(rawUrl: string): PlatformType | null {
  const url = normalizeMediaUrl(rawUrl);
  if (!url) return null;

  const host = new URL(url).hostname.replace(/\.$/, "");
  if (platformHosts.youtube.includes(host)) return "youtube";
  if (platformHosts.tiktok.includes(host)) return "tiktok";
  if (platformHosts.instagram.includes(host)) return "instagram";
  if (host === "pin.it" || host === "www.pin.it" || pinterestHost.test(host)) {
    return "pinterest";
  }
  return null;
}

export function formatDuration(seconds: number | null): string | null {
  if (seconds === null || seconds < 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = String(Math.floor(seconds % 60)).padStart(2, "0");
  return hrs > 0 ? [hrs, String(mins).padStart(2, "0"), secs].join(":") : mins + ":" + secs;
}
