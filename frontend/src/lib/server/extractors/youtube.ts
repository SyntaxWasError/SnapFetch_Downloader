import { Innertube } from "youtubei.js";

import type { DownloadMode, FormatOption, MediaInfoResponse } from "@/lib/api";
import { resolveWithCobalt, type ResolvedStream } from "./cobalt";
import { ApiError, sanitizeFilename } from "../validators";

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

let cachedClientPromise: Promise<Innertube> | null = null;

function getInnertube(): Promise<Innertube> {
  if (!cachedClientPromise) {
    cachedClientPromise = Innertube.create({
      generate_session_locally: true,
      retrieve_player: true,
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

export async function extractYouTubeInfo(url: string): Promise<MediaInfoResponse> {
  const videoId = extractYouTubeVideoId(url);
  const yt = await getInnertube();

  let info;
  try {
    info = await yt.getBasicInfo(videoId);
  } catch (err) {
    throw new ApiError(
      `Could not load YouTube video details: ${err instanceof Error ? err.message : "unknown error"}`,
      400,
    );
  }

  const basic = info.basic_info;
  const title = basic.title || "YouTube Video";
  const thumbnails = basic.thumbnail || [];
  const thumbnail = thumbnails[thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const uploader = basic.author || basic.channel?.name || null;
  const duration = typeof basic.duration === "number" ? basic.duration : null;

  const streaming = info.streaming_data;
  const combinedFormats = (streaming?.formats || []).filter((f) => f.has_video && f.has_audio);
  const heights = Array.from(
    new Set(
      combinedFormats
        .map((f) => f.height)
        .filter((h): h is number => typeof h === "number" && h > 0),
    ),
  ).sort((a, b) => b - a);

  const formats: FormatOption[] = [
    {
      id: "video-best",
      label: heights[0] ? `Best Video · ${heights[0]}p (MP4)` : "Best Quality Video (MP4)",
      mode: "video",
      quality: "best",
      ext: "mp4",
      note: "Video + Audio",
    },
  ];

  for (const target of [720, 480, 360]) {
    if (heights.includes(target) && target !== heights[0]) {
      formats.push({
        id: `video-${target}`,
        label: `Video ${target}p (MP4)`,
        mode: "video",
        quality: String(target),
        ext: "mp4",
        note: "Video + Audio",
      });
    }
  }

  formats.push({
    id: "audio-m4a",
    label: "Audio Only (M4A)",
    mode: "audio",
    quality: "192kbps",
    ext: "m4a",
    note: "Direct audio stream",
  });

  return {
    title,
    platform: "youtube",
    media_type: "video",
    thumbnail,
    uploader,
    duration,
    webpage_url: `https://www.youtube.com/watch?v=${videoId}`,
    formats,
  };
}

export async function resolveYouTubeDownload(
  url: string,
  mode: DownloadMode,
  quality: string,
): Promise<ResolvedStream> {
  const videoId = extractYouTubeVideoId(url);

  try {
    const yt = await getInnertube();
    const info = await yt.getInfo(videoId);
    const baseName = sanitizeFilename(info.basic_info.title || "", "youtube_media");
    const streaming = info.streaming_data;

    if (!streaming) {
      throw new ApiError("YouTube did not return playable streams for this video.", 400);
    }

    if (mode === "audio") {
      const audioFormats = (streaming.adaptive_formats || [])
        .filter((f) => f.has_audio && !f.has_video)
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      const preferredAudio =
        audioFormats.find((f) => (f.mime_type || "").includes("audio/mp4")) || audioFormats[0];

      if (!preferredAudio) {
        throw new ApiError("No downloadable audio stream was found for this YouTube video.", 400);
      }

      const streamUrl = await preferredAudio.decipher(yt.session.player);
      const isM4a = (preferredAudio.mime_type || "").includes("audio/mp4");
      return {
        downloadUrl: streamUrl,
        filename: `${baseName}.${isM4a ? "m4a" : "webm"}`,
        contentType: isM4a ? "audio/mp4" : "audio/webm",
      };
    }

    const combined = (streaming.formats || [])
      .filter((f) => f.has_video && f.has_audio)
      .sort((a, b) => (b.height || 0) - (a.height || 0));

    if (combined.length === 0) {
      throw new ApiError(
        "No direct combined MP4 stream is available for this YouTube video on serverless mode.",
        400,
      );
    }

    const numericTarget = Number.parseInt(quality, 10);
    const chosen =
      Number.isFinite(numericTarget)
        ? combined.find((f) => (f.height || 0) <= numericTarget) || combined[combined.length - 1]
        : combined[0];

    const streamUrl = await chosen.decipher(yt.session.player);
    return {
      downloadUrl: streamUrl,
      filename: `${baseName}.mp4`,
      contentType: "video/mp4",
    };
  } catch (err) {
    const cobalt = await resolveWithCobalt(url, mode, quality);
    if (cobalt) return cobalt;
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      `YouTube blocked or failed stream extraction on this server IP (${err instanceof Error ? err.message : "blocked"}). Try again or configure COBALT_API_URL in Vercel env vars.`,
      502,
    );
  }
}
