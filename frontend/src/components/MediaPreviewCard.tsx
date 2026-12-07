"use client";

import { Download, Film, Image as ImageIcon, Music } from "lucide-react";
import { useState } from "react";

import { PlatformIcon } from "@/components/PlatformBadges";
import { buildDownloadUrl, type DownloadMode, type FormatOption, type MediaInfoResponse } from "@/lib/api";
import { formatDuration, PLATFORMS } from "@/lib/platforms";

interface MediaPreviewCardProps {
  media: MediaInfoResponse;
  sourceUrl: string;
  onDownloadStart: (format: FormatOption) => void;
}

const formatTypes = {
  video: { label: "Video", icon: Film },
  audio: { label: "Audio", icon: Music },
  image: { label: "Image", icon: ImageIcon },
};

export function MediaPreviewCard({ media, sourceUrl, onDownloadStart }: MediaPreviewCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [activeFilter, setActiveFilter] = useState<DownloadMode | "all">("all");
  const duration = formatDuration(media.duration);
  const modes = (Object.keys(formatTypes) as DownloadMode[]).filter((mode) =>
    media.formats.some((format) => format.mode === mode),
  );
  const formats = activeFilter === "all"
    ? media.formats
    : media.formats.filter((format) => format.mode === activeFilter);
  const PreviewIcon = formatTypes[media.media_type].icon;

  return (
    <section className="panel preview-panel" aria-labelledby="preview-title">
      <div className="preview-header">
        <div className="preview-image">
          {media.thumbnail && !imageFailed ? (
            // The API supplies public thumbnails from multiple external hosts.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media.thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
          ) : (
            <PreviewIcon size={32} aria-hidden="true" />
          )}
          {duration && <span>{duration}</span>}
        </div>
        <div className="preview-meta">
          <span className="preview-platform">
            <PlatformIcon platform={media.platform} />
            {PLATFORMS[media.platform].label}
          </span>
          <h2 id="preview-title">{media.title}</h2>
          {media.uploader && <p>{media.uploader}</p>}
        </div>
      </div>
      <div className="preview-formats">
        <div className="section-heading">
          <h3>Available formats <span className="format-count">{formats.length}</span></h3>
          {modes.length > 1 && (
            <div className="format-filters" role="group" aria-label="Filter download formats">
              {(["all", ...modes] as const).map((mode) => (
                <button key={mode} type="button" aria-pressed={activeFilter === mode} onClick={() => setActiveFilter(mode)}>
                  {mode === "all" ? "All" : formatTypes[mode].label}
                </button>
              ))}
            </div>
          )}
        </div>
        {formats.length === 0 ? <p className="muted">No downloadable formats were returned for this link.</p> : (
          <ul className="format-grid">
            {formats.map((format) => {
              const Icon = formatTypes[format.mode].icon;
              return (
                <li key={format.id} className="format-row">
                  <span className="small-tile"><Icon size={19} aria-hidden="true" /></span>
                  <div className="format-details">
                    <strong>{format.label}</strong>
                    <p>{format.ext.toUpperCase()}{format.note && " · " + format.note}</p>
                  </div>
                  <a
                    className="outline-button format-action"
                    href={buildDownloadUrl(sourceUrl, format)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={"Download " + format.label}
                    onClick={() => onDownloadStart(format)}
                  >
                    <Download size={16} aria-hidden="true" /> Download
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
