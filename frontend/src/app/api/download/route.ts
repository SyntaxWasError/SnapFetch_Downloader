import { NextResponse } from "next/server";

import type { DownloadMode } from "@/lib/api";
import { resolveDownloadByPlatform } from "@/lib/server/extractors";
import type { ResolvedStream } from "@/lib/server/extractors/cobalt";
import {
  ApiError,
  BROWSER_UA,
  checkRateLimit,
  getClientIp,
  isAllowedMediaCdnUrl,
  validateAndDetectPlatform,
} from "@/lib/server/validators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VALID_MODES = new Set<DownloadMode>(["video", "audio", "image"]);

async function fetchMedia(resolved: ResolvedStream): Promise<Response> {
  let url = resolved.downloadUrl;
  const signal = AbortSignal.timeout(50_000);
  for (let hop = 0; hop < 5; hop += 1) {
    if (!isAllowedMediaCdnUrl(url)) {
      throw new ApiError("The download source is unavailable.", 502);
    }
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": BROWSER_UA, ...resolved.headers },
      signal,
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) break;
    url = new URL(location, url).href;
  }
  throw new ApiError("The download source returned an invalid redirect.", 502);
}

export async function GET(request: Request) {
  try {
    checkRateLimit(`download:${getClientIp(request)}`, 15, 60_000);

    const { searchParams } = new URL(request.url);
    const rawUrl = searchParams.get("url") || "";
    const rawMode = (searchParams.get("mode") || "video") as DownloadMode;
    const quality = searchParams.get("quality") || "best";
    const format = searchParams.get("format");

    if (!VALID_MODES.has(rawMode) || !/^(?:best|original|standard|[1-9][0-9]{0,3}(?:kbps)?)$/.test(quality)) {
      throw new ApiError("Invalid download mode or quality.", 400);
    }

    const { url, platform } = validateAndDetectPlatform(rawUrl);
    const resolved = await resolveDownloadByPlatform(url, platform, rawMode, quality, format);
    const upstream = await fetchMedia(resolved);

    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      throw new ApiError(`Upstream media host returned HTTP ${upstream.status}.`, 502);
    }

    const upstreamType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const expectedType = resolved.contentType;
    const compatibleType = (expectedType === "audio/mp4" && upstreamType === "video/mp4")
      || (expectedType === "audio/ogg" && upstreamType === "application/ogg")
      || (expectedType === "audio/wav" && upstreamType === "audio/x-wav");
    if (upstreamType && upstreamType !== "application/octet-stream" && upstreamType !== expectedType && !compatibleType) {
      await upstream.body.cancel();
      throw new ApiError("The media host returned a different file type. Check the link again.", 502);
    }
    const headers = new Headers({
      "Content-Type": expectedType,
      "Content-Disposition": `attachment; filename="${resolved.filename}"`,
      "Cache-Control": "no-store",
    });

    return new Response(upstream.body, {
      status: 200,
      headers,
    });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json({ detail: err.message }, { status: err.status });
    }
    console.error("Media download failed:", err instanceof Error ? err.name : "unknown error");
    return NextResponse.json({ detail: "The download source could not be reached. Try again." }, { status: 502 });
  }
}
