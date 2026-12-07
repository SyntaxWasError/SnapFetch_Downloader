import { Activity, ArrowUpRight, ChevronDown, RefreshCw } from "lucide-react";

import type { HealthResponse } from "@/lib/api";
import { HISTORY_LIMIT } from "@/lib/downloadHistory";

const questions = [
  {
    title: "Which links work?",
    answer: "Use a public link to a YouTube video, TikTok video, Instagram Reel or video post, or Pinterest pin. Private, age-restricted, and login-only links may be unavailable.",
  },
  {
    title: "What can I download?",
    answer: "The format menu shows what each link supports. Video options can include MP4 and WebM at different resolutions. With the FFmpeg engine, audio options can include MP3, M4A, Opus, FLAC, and WAV.",
  },
  {
    title: "Where do downloads go?",
    answer: "Check your browser’s downloads list or download folder. If the server can’t prepare a file, the error opens in a separate tab so you can keep your place in SnapFetch.",
  },
  {
    title: "How does history work?",
    answer: "SnapFetch keeps up to " + HISTORY_LIMIT + " download requests in this browser. You can reuse a link or remove an entry. Check your browser’s downloads list to see whether a file finished saving.",
  },
];

interface DownloaderHelpProps {
  health: HealthResponse | null;
  checking: boolean;
  onRefresh: () => void;
}

export function DownloaderHelp({ health, checking, onRefresh }: DownloaderHelpProps) {
  return (
    <div className="help-grid">
      <section className="panel help-panel" aria-labelledby="faq-title">
        <h2 id="faq-title">Frequently asked questions</h2>
        <div className="faq-list">
          {questions.map(({ title, answer }) => (
            <details key={title}>
              <summary>{title}<ChevronDown size={18} aria-hidden="true" /></summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="panel help-panel engine-panel" aria-labelledby="engine-title">
        <span className="small-tile"><Activity size={21} aria-hidden="true" /></span>
        <h2 id="engine-title">Engine status</h2>
        <p role="status">
          {checking ? "Checking connection…" : health?.status === "ok"
            ? health.engine === "nextjs-serverless"
              ? "The built-in Vercel serverless engine is online and ready."
              : "The API is online and FFmpeg is available."
            : health?.status === "degraded"
              ? "The API is online. FFmpeg features, including audio conversion, may be unavailable."
              : "The API is unreachable. Check that the SnapFetch backend is running."}
        </p>
        {health && (
          <p className="engine-version">
            {health.engine === "nextjs-serverless"
              ? `Engine: ${health.yt_dlp_version}`
              : `yt-dlp ${health.yt_dlp_version}`}
          </p>
        )}
        <button type="button" className="outline-button" onClick={onRefresh} disabled={checking}>
          <RefreshCw size={16} className={checking ? "spinner" : undefined} aria-hidden="true" /> Check again
        </button>
        <a className="text-button" href="#downloader">Back to downloader <ArrowUpRight size={16} aria-hidden="true" /></a>
      </section>
    </div>
  );
}
