"use client";

import { Download, Film, Image as ImageIcon, Music } from "lucide-react";
import { useState } from "react";

import { PlatformIcon } from "@/components/PlatformBadges";
import { buildDownloadUrl, type FormatOption, type MediaInfoResponse } from "@/lib/api";
import { formatDuration, PLATFORMS } from "@/lib/platforms";

interface MediaPreviewCardProps {
  media: MediaInfoResponse;
  sourceUrl: string;
  onDownloadStart: (format: FormatOption) => void;
}

const formatIcons = { video: Film, audio: Music, image: ImageIcon };

function formatGroup(format: FormatOption) {
  if (format.mode === "video") return format.ext.toUpperCase() + " video";
  return format.mode === "audio" ? "Audio" : "Images";
}

export function MediaPreviewCard({ media, sourceUrl, onDownloadStart }: MediaPreviewCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [formatId, setFormatId] = useState("");
  const duration = formatDuration(media.duration);
  const selected = media.formats.find((format) => format.id === formatId) ?? media.formats[0];
  const PreviewIcon = formatIcons[media.media_type];
  const groups = new Map<string, FormatOption[]>();
  for (const format of media.formats) {
    const group = formatGroup(format);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)?.push(format);
  }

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
        {selected ? (
          <>
            <label className="format-label" htmlFor="download-format">Download format</label>
            <div className="format-picker">
              <select
                id="download-format"
                value={selected.id}
                aria-describedby={selected.note ? "format-note" : undefined}
                onChange={(event) => setFormatId(event.target.value)}
              >
                {Array.from(groups, ([group, formats]) => (
                  <optgroup key={group} label={group}>
                    {formats.map((format) => (
                      <option key={format.id} value={format.id}>
                        {format.mode !== "audio" && !format.label.includes(format.ext.toUpperCase())
                          ? format.label + " · " + format.ext.toUpperCase()
                          : format.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <a
                className="outline-button format-action"
                href={buildDownloadUrl(sourceUrl, selected)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onDownloadStart(selected)}
              >
                <Download size={17} aria-hidden="true" /> Download {selected.ext.toUpperCase()}
              </a>
            </div>
            {selected.note && <p className="muted format-note" id="format-note">{selected.note}</p>}
          </>
        ) : (
          <p className="muted">No downloadable formats were found for this link.</p>
        )}
      </div>
    </section>
  );
}
