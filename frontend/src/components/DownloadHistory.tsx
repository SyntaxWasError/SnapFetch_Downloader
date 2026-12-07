import { ArrowRight, Clock3, FolderOpen, Trash2 } from "lucide-react";

import { PlatformIcon } from "@/components/PlatformBadges";
import { type DownloadRequest } from "@/lib/downloadHistory";
import { PLATFORMS } from "@/lib/platforms";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

interface DownloadHistoryProps {
  entries: DownloadRequest[];
  compact?: boolean;
  onReuse: (url: string) => void;
  onRemove?: (id: string) => void;
}

export function DownloadHistory({ entries, compact = false, onReuse, onRemove }: DownloadHistoryProps) {
  return (
    <section className="panel history-panel" aria-labelledby="history-title">
      <div className="section-heading">
        <div>
          <h2 id="history-title">{compact ? "Recent activity" : "Download requests"}</h2>
          <p>Saved in this browser.</p>
        </div>
        {compact && <a className="text-button" href="#history">View history <ArrowRight size={16} aria-hidden="true" /></a>}
      </div>
      {entries.length === 0 ? (
        <div className="history-empty">
          <span className="small-tile"><FolderOpen size={21} aria-hidden="true" /></span>
          <div><strong>No download requests yet</strong><p>When you request a download, it will appear here.</p></div>
        </div>
      ) : (
        <ul className="history-list">
          {entries.map((entry) => (
            <li key={entry.id} className="history-row">
              <PlatformIcon platform={entry.platform} />
              <div className="history-item">
                <strong>{entry.title}</strong>
                <p>{PLATFORMS[entry.platform].label} <span aria-hidden="true">·</span> {entry.format}</p>
              </div>
              <div className="history-time">
                <span><Clock3 size={13} aria-hidden="true" /> Requested</span>
                <time dateTime={new Date(entry.requestedAt).toISOString()}>{dateFormatter.format(entry.requestedAt)}</time>
              </div>
              <div className="history-actions">
                <button type="button" className="outline-button" onClick={() => onReuse(entry.url)} aria-label={"Reuse link for " + entry.title}>
                  Reuse link
                </button>
                {onRemove && (
                  <button type="button" className="icon-button remove-button" onClick={() => onRemove(entry.id)} aria-label={"Remove " + entry.title + " from history"}>
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
