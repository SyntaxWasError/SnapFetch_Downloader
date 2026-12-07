"use client";

import {
  Activity, ArrowDownToLine, ArrowRight, CircleHelp, Clock3, Download,
  Film, Image as ImageIcon, Link2, ListFilter, Moon, ShieldCheck, Sun,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { DownloadHistory } from "@/components/DownloadHistory";
import { DownloaderHelp } from "@/components/DownloaderHelp";
import { MediaPreviewCard } from "@/components/MediaPreviewCard";
import { PlatformBadges } from "@/components/PlatformBadges";
import { StatusBanner } from "@/components/StatusBanner";
import { UrlInputForm } from "@/components/UrlInputForm";
import { fetchHealth, fetchMediaInfo, type FormatOption, type HealthResponse, type MediaInfoResponse } from "@/lib/api";
import { HISTORY_KEY, HISTORY_LIMIT, readHistory, writeHistory, type DownloadRequest } from "@/lib/downloadHistory";
import { detectPlatform, normalizeMediaUrl, type PlatformType } from "@/lib/platforms";

const views = {
  downloader: { label: "Downloader", title: "Media downloader", icon: ArrowDownToLine },
  history: { label: "History", title: "Download history", icon: Clock3 },
  help: { label: "Help", title: "Help center", icon: CircleHelp },
};

const steps = [
  { icon: Link2, title: "Paste a link", detail: "Copy a public link from a supported platform." },
  { icon: ListFilter, title: "Choose a format", detail: "Preview the media and see the available options." },
  { icon: Download, title: "Save your file", detail: "Download the video, audio, or image you need." },
];

type View = keyof typeof views;
type Theme = "light" | "dark";
const THEME_KEY = "snapfetch.theme";

function readView(): View {
  const hash = window.location.hash.slice(1);
  return hash === "help" || hash === "history" ? hash : "downloader";
}

function subscribeToView(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export default function HomePage() {
  const view = useSyncExternalStore(subscribeToView, readView, () => "downloader" as const);
  const [theme, setTheme] = useState<Theme>("light");
  const [url, setUrl] = useState("");
  const [chosenPlatform, setChosenPlatform] = useState<PlatformType | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ media: MediaInfoResponse; url: string } | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(true);
  const [history, setHistory] = useState<DownloadRequest[]>([]);
  const [historySaved, setHistorySaved] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const analysisRequest = useRef<AbortController | null>(null);
  const previousView = useRef(view);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reuseFocus = useRef(false);

  const activePlatform = chosenPlatform ?? detectPlatform(url);
  const healthTone = checkingHealth ? "checking" : health?.status ?? "offline";
  const healthLabel = checkingHealth ? "Checking engine" : health?.status === "ok" ? "Engine ready"
    : health?.status === "degraded" ? "Engine limited" : "Engine offline";

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      // The current theme is still usable with storage disabled.
    }

    setHistory(readHistory() ?? []);
    const updateHistory = (event: StorageEvent) => {
      if (event.key === HISTORY_KEY || event.key === null) {
        const entries = readHistory();
        if (entries) setHistory(entries);
      }
    };
    window.addEventListener("storage", updateHistory);
    return () => window.removeEventListener("storage", updateHistory);
  }, []);

  useEffect(() => {
    void checkHealth();
  }, []);

  useEffect(() => {
    if (previousView.current !== view) {
      previousView.current = view;
      window.scrollTo(0, 0);
      if (!reuseFocus.current) headingRef.current?.focus({ preventScroll: true });
    }
    if (view === "downloader" && reuseFocus.current) {
      reuseFocus.current = false;
      inputRef.current?.focus();
    }
  }, [view]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  async function checkHealth() {
    setCheckingHealth(true);
    try {
      setHealth(await fetchHealth());
    } catch {
      setHealth(null);
    } finally {
      setCheckingHealth(false);
    }
  }

  function toggleTheme() {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    try {
      window.localStorage.setItem(THEME_KEY, nextTheme);
    } catch {
      // The theme still applies until the page is reloaded.
    }
  }

  function changeUrl(value: string) {
    setUrl(value);
    setError(null);
    if (detectPlatform(value)) setChosenPlatform(null);
    if (result && normalizeMediaUrl(value) !== result.url) {
      setResult(null);
      setNotice(null);
    }
  }

  function choosePlatform(platform: PlatformType) {
    setChosenPlatform(platform);
    inputRef.current?.focus();
    inputRef.current?.select();
  }

  async function handleAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    const normalized = normalizeMediaUrl(url);
    if (!normalized || !detectPlatform(normalized)) {
      setError("Enter a valid YouTube, TikTok, Instagram, or Pinterest link.");
      inputRef.current?.focus();
      return;
    }

    const request = new AbortController();
    analysisRequest.current = request;
    setLoading(true);
    setError(null);
    setNotice(null);
    setResult(null);
    setUrl(normalized);
    setChosenPlatform(null);
    try {
      const media = await fetchMediaInfo(normalized, request.signal);
      if (!request.signal.aborted) setResult({ media, url: normalized });
    } catch (error) {
      if (!request.signal.aborted) {
        setError(error instanceof Error ? error.message : "Unable to fetch media details. Try again.");
      }
    } finally {
      if (analysisRequest.current === request) {
        analysisRequest.current = null;
        setLoading(false);
      }
    }
  }

  function updateHistory(update: (entries: DownloadRequest[]) => DownloadRequest[]) {
    const current = historySaved ? readHistory() ?? history : history;
    const next = update(current);
    setHistory(next);
    setHistorySaved(writeHistory(next));
  }

  function handleDownloadStart(format: FormatOption) {
    if (!result) return;
    const record = {
      id: crypto.randomUUID?.() ?? String(Date.now()) + "-" + Math.random().toString(36).slice(2),
      title: result.media.title,
      url: result.url,
      platform: result.media.platform,
      format: format.label.includes(format.ext.toUpperCase()) ? format.label : `${format.label} · ${format.ext.toUpperCase()}`,
      requestedAt: Date.now(),
    };
    updateHistory((entries) => [record, ...entries].slice(0, HISTORY_LIMIT));
    setNotice("Download requested. Check your browser’s downloads to follow its progress.");
  }

  function reuseLink(link: string) {
    analysisRequest.current?.abort();
    analysisRequest.current = null;
    setLoading(false);
    changeUrl(link);
    setResult(null);
    setNotice(null);
    if (view === "downloader") {
      inputRef.current?.focus();
    } else {
      reuseFocus.current = true;
      window.location.hash = "downloader";
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault();
        headingRef.current?.focus();
      }}>Skip to content</a>
      <aside className="sidebar">
        <a className="wordmark" href="#downloader">
          <span className="brand-mark"><ArrowDownToLine size={22} strokeWidth={2.4} aria-hidden="true" /></span>
          <span>SnapFetch</span>
        </a>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {(Object.keys(views) as View[]).map((key) => {
            const { icon: Icon, label } = views[key];
            return (
              <a key={key} href={"#" + key} aria-current={view === key ? "page" : undefined}>
                <Icon size={19} aria-hidden="true" /><span>{label}</span>
              </a>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <ShieldCheck size={18} aria-hidden="true" />
          <p>Download media you own or have permission to save.</p>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{views[view].label}</strong></div>
          <div className="topbar-actions">
            <a className={"engine-pill " + healthTone} href="#help" aria-label={healthLabel + ". View engine status"}>
              <span className="status-dot" aria-hidden="true" /> {healthLabel}
            </a>
            <button
              type="button"
              className="icon-button theme-button"
              onClick={toggleTheme}
              aria-label="Dark mode"
              aria-pressed={theme === "dark"}
            >
              {theme === "light" ? <Moon size={18} aria-hidden="true" /> : <Sun size={19} aria-hidden="true" />}
            </button>
          </div>
        </header>

        <main className="main-content" id="main-content">
          <div className="page-heading">
            <h1 ref={headingRef} tabIndex={-1}>{views[view].title}</h1>
            <p>{view === "downloader" ? "Save videos, audio, and images from your favorite platforms."
              : view === "history" ? "Reopen a link or remove a request from this browser."
                : "Find supported formats and check your connection to the download engine."}</p>
          </div>

          {view === "downloader" && (
            <>
              <div className="dashboard-grid">
                <section className="capture-card" aria-labelledby="capture-title">
                  <div className="capture-art" aria-hidden="true">
                    <span className="art-card art-card-back"><ImageIcon size={29} /></span>
                    <span className="art-card art-card-middle"><Film size={33} /></span>
                    <span className="art-card art-card-front"><ArrowDownToLine size={36} strokeWidth={1.7} /></span>
                  </div>
                  <div className="capture-intro">
                    <span className="capture-icon"><Link2 size={22} aria-hidden="true" /></span>
                    <h2 id="capture-title">Fetch from a link</h2>
                    <p>Paste a public media link to see what you can download.</p>
                  </div>
                  <UrlInputForm inputRef={inputRef} url={url} platform={activePlatform} loading={loading} error={error} onChange={changeUrl} onSubmit={handleAnalyze} />
                  {error && <StatusBanner variant="error" message={error} id="url-error" />}
                </section>

                <section className="panel steps-panel" aria-labelledby="steps-title">
                  <h2 id="steps-title">How it works</h2>
                  <ol>
                    {steps.map(({ icon: Icon, title, detail }) => (
                      <li key={title}>
                        <span className="step-icon"><Icon size={18} aria-hidden="true" /></span>
                        <div><strong>{title}</strong><p>{detail}</p></div>
                      </li>
                    ))}
                  </ol>
                  <a className="text-button" href="#help">Get help <ArrowRight size={16} aria-hidden="true" /></a>
                </section>
              </div>

              <p className="sr-only" role="status">{result ? "Media ready. Choose a download format." : ""}</p>
              {loading && <StatusBanner variant="info" message="Looking up the media and available formats…" />}
              {notice && <StatusBanner variant="info" message={notice} />}
              {result && <MediaPreviewCard key={result.url} media={result.media} sourceUrl={result.url} onDownloadStart={handleDownloadStart} />}

              <section className="platform-section" aria-labelledby="platform-title">
                <div className="section-heading"><h2 id="platform-title">Supported platforms</h2></div>
                <PlatformBadges activePlatform={activePlatform} onChoose={choosePlatform} />
              </section>

              <DownloadHistory entries={history.slice(0, 3)} compact onReuse={reuseLink} />
            </>
          )}
          {view === "history" && (
            <>
              {!historySaved && <StatusBanner variant="info" message="Browser storage is unavailable. History changes apply while this page is open." />}
              <DownloadHistory
                entries={history}
                onReuse={reuseLink}
                onRemove={(id) => updateHistory((entries) => entries.filter((entry) => entry.id !== id))}
              />
            </>
          )}
          {view === "help" && <DownloaderHelp health={health} checking={checkingHealth} onRefresh={checkHealth} />}
          <footer className="workspace-footer">
            <span><Activity size={15} aria-hidden="true" /> SnapFetch</span>
            <p>Respect creator rights and platform terms.</p>
          </footer>
        </main>
      </div>
    </div>
  );
}
