import { ArrowUpRight } from "lucide-react";

import { PLATFORMS, PLATFORM_LIST, type PlatformType } from "@/lib/platforms";

const brandPaths: Record<PlatformType, string> = {
  youtube: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.016 3.016 0 0 0 .501 6.186C0 8.07 0 12 0 12s0 3.93.501 5.814a3.016 3.016 0 0 0 2.122 2.136c1.872.505 9.377.505 9.377.505s7.505 0 9.377-.505a3.016 3.016 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12z",
  tiktok: "M19.589 6.686a4.793 4.793 0 0 1-3.77-4.245V2h-3.448v13.672a2.896 2.896 0 1 1-2-2.756V9.402a6.329 6.329 0 1 0 5.448 6.27V8.741a8.19 8.19 0 0 0 4.771 1.524V6.834a4.82 4.82 0 0 1-1.001-.148z",
  instagram: "M12 2.16c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.259-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919C8.417 2.172 8.796 2.16 12 2.16zM12 0C8.741 0 8.332.014 7.052.072 2.695.272.273 2.69.073 7.051.014 8.332 0 8.741 0 12s.014 3.669.072 4.949c.2 4.358 2.618 6.78 6.979 6.98 1.281.057 1.69.071 4.949.071s3.669-.014 4.949-.072c4.354-.2 6.782-2.618 6.979-6.979.058-1.28.072-1.69.072-4.949s-.014-3.668-.072-4.948c-.196-4.354-2.617-6.78-6.978-6.979C15.669.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.88 1.44 1.44 0 0 0 0-2.88z",
  pinterest: "M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.407.042-3.444.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.781c0-1.669.967-2.914 2.171-2.914 1.024 0 1.518.769 1.518 1.69 0 1.03-.656 2.57-.995 3.998-.283 1.196.6 2.171 1.779 2.171 2.135 0 3.776-2.252 3.776-5.503 0-2.877-2.067-4.889-5.019-4.889-3.419 0-5.425 2.565-5.425 5.216 0 1.034.398 2.143.895 2.747a.36.36 0 0 1 .083.345l-.334 1.361c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.888-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.399 2.966 7.399 6.93 0 4.137-2.608 7.466-6.227 7.466-1.215 0-2.357-.631-2.748-1.377l-.747 2.848c-.271 1.041-1.002 2.347-1.492 3.143A12 12 0 1 0 12 0z",
};

export function PlatformIcon({ platform }: { platform: PlatformType }) {
  return (
    <span className={"platform-icon " + platform}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={brandPaths[platform]} />
      </svg>
    </span>
  );
}

interface PlatformBadgesProps {
  activePlatform: PlatformType | null;
  onChoose: (platform: PlatformType) => void;
}

export function PlatformBadges({ activePlatform, onChoose }: PlatformBadgesProps) {
  return (
    <div className="platform-grid">
      {PLATFORM_LIST.map((platform) => (
        <button
          key={platform}
          type="button"
          className={"platform-tile " + platform}
          aria-pressed={platform === activePlatform}
          onClick={() => onChoose(platform)}
        >
          <span className="platform-tile-top">
            <PlatformIcon platform={platform} />
            <ArrowUpRight size={17} className="platform-arrow" aria-hidden="true" />
          </span>
          <strong>{PLATFORMS[platform].label}</strong>
          <span className="platform-tagline">{PLATFORMS[platform].tagline}</span>
        </button>
      ))}
    </div>
  );
}
