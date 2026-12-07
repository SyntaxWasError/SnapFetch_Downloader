import { detectPlatform, type PlatformType } from "./platforms";

export interface DownloadRequest {
  id: string;
  title: string;
  url: string;
  platform: PlatformType;
  format: string;
  requestedAt: number;
}

export const HISTORY_KEY = "snapfetch.download-requests";
export const HISTORY_LIMIT = 30;

function isDownloadRequest(value: unknown): value is DownloadRequest {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<DownloadRequest>;
  return (
    typeof entry.id === "string" &&
    typeof entry.title === "string" &&
    typeof entry.format === "string" &&
    typeof entry.url === "string" &&
    !!entry.platform &&
    detectPlatform(entry.url) === entry.platform &&
    typeof entry.requestedAt === "number" &&
    Number.isFinite(entry.requestedAt) &&
    Math.abs(entry.requestedAt) <= 8.64e15
  );
}

export function readHistory(): DownloadRequest[] | null {
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? "[]");
    return Array.isArray(data) ? data.filter(isDownloadRequest).slice(0, HISTORY_LIMIT) : [];
  } catch {
    return null;
  }
}

export function writeHistory(entries: DownloadRequest[]) {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}
