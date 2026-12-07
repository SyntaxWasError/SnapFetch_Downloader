import { Innertube } from "youtubei.js";

import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import type { ResolvedStream } from "./cobalt";
import { ApiError, sanitizeFilename } from "../validators";

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

let cachedClientPromise: Promise<Innertube> | null = null;

function getInnertube(): Promise<Innertube> {
  if (!cachedClientPromise) {
    cachedClientPromise = Innertube.create({
      generate_session_locally: true,
      retrieve_player: true,
      fetch: (input, init) => {
        const timeout = AbortSignal.timeout(7000);
        const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
        return fetch(input, { ...init, signal });
      },
    }).catch((err) => {
      cachedClientPromise = null;
      throw err;
    });
  }
  return cachedClientPromise;
}

export function extractYouTubeVideoId(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");

  let id = "";
  if (host === "youtu.be") {
    id = parsed.pathname.split("/").filter(Boolean)[0] || "";
  } else {
    const vParam = parsed.searchParams.get("v");
    if (vParam) {
      id = vParam;
    } else {
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") {
        id = parts[1] || "";
      }
    }
  }

  if (!VIDEO_ID_RE.test(id)) {
    throw new ApiError("Could not find a valid YouTube video ID in this URL.", 400);
  }
  return id;
}

async function loadYouTube(url: string) {
  const videoId = extractYouTubeVideoId(url);
  try {
    const yt = await getInnertube();
    return { yt, videoId, info: await yt.getBasicInfo(videoId) };
  } catch {
    throw new ApiError("YouTube could not provide streams to this download server.", 503);
  }
}

type YouTubeResult = Awaited<ReturnType<typeof loadYouTube>>;

function shortEdge({ height, width }: { height?: number; width?: number }) {
  return height && width ? Math.min(height, width) : height || width || 0;
}

function directStreams(info: YouTubeResult["info"]) {
  const streaming = info.streaming_data;
  const video = (streaming?.formats || [])
    .filter((f) => f.has_video && f.has_audio && /^video\/mp4\b/.test(f.mime_type))
    .sort((a, b) => shortEdge(b) - shortEdge(a) || (b.bitrate || 0) - (a.bitrate || 0));
  const audio = (streaming?.adaptive_formats || [])
    .filter((f) => f.has_audio && !f.has_video && /^audio\/mp4\b/.test(f.mime_type))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  return { video, audio };
}

export async function extractYouTubeInfo(url: string): Promise<MediaInfoResponse> {
  const { info, videoId } = await loadYouTube(url);
  const { video, audio } = directStreams(info);
  const formats: FormatOption[] = [];
  if (video.length) {
    formats.push({ id: "video-mp4-best", label: "Best available", mode: "video", quality: "best", ext: "mp4" });
    const heights = new Set(video.map(shortEdge).filter(Boolean));
    for (const height of heights) {
      formats.push({ id: "video-mp4-" + height, label: height + "p", mode: "video", quality: String(height), ext: "mp4" });
    }
  }
  if (audio.length) formats.push({ id: "audio-m4a-best", label: "M4A · AAC", mode: "audio", quality: "best", ext: "m4a" });
  if (!formats.length) {
    throw new ApiError("YouTube did not provide a downloadable stream to this server. Check that the video is public and try again.", 422);
  }

  const basic = info.basic_info;
  return {
    title: basic.title || "YouTube Video",
    platform: "youtube",
    media_type: video.length ? "video" : "audio",
    thumbnail: basic.thumbnail?.at(-1)?.url || "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
    uploader: basic.author || basic.channel?.name || null,
    duration: typeof basic.duration === "number" ? basic.duration : null,
    webpage_url: "https://www.youtube.com/watch?v=" + videoId,
    formats,
  };
}

export async function resolveYouTubeDownload(
  url: string,
  mode: DownloadMode,
  quality: string,
  format: string | null,
): Promise<ResolvedStream> {
  const { yt, info } = await loadYouTube(url);
  const { video, audio } = directStreams(info);
  let selected;
  if (mode === "video" && (!format || format === "mp4")) {
    selected = quality === "best" ? video[0] : video.find((stream) => String(shortEdge(stream)) === quality);
  } else if (mode === "audio" && (!format || format === "m4a") && (quality === "best" || (!format && quality === "192kbps"))) {
    selected = audio[0];
  }
  if (!selected) {
    throw new ApiError("The requested YouTube format is unavailable. Check the link again.", 422);
  }
  try {
    const downloadUrl = await selected.decipher(yt.session.player);
    const stem = sanitizeFilename(info.basic_info.title || "", "youtube_media");
    return {
      downloadUrl,
      filename: stem + (mode === "video" ? ".mp4" : ".m4a"),
      contentType: mode === "video" ? "video/mp4" : "audio/mp4",
    };
  } catch {
    throw new ApiError("YouTube could not provide a playable stream to this download server.", 503);
  }
}
