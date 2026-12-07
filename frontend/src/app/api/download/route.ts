import { NextResponse } from "next/server";

import type { DownloadMode } from "@/lib/api";
import { resolveDownloadByPlatform } from "@/lib/server/extractors";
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

export async function GET(request: Request) {
  try {
    checkRateLimit(`download:${getClientIp(request)}`, 15, 60_000);

    const { searchParams } = new URL(request.url);
    const rawUrl = searchParams.get("url") || "";
    const rawMode = (searchParams.get("mode") || "video") as DownloadMode;
    const quality = searchParams.get("quality") || "best";

    if (!VALID_MODES.has(rawMode)) {
      throw new ApiError("Invalid download mode.", 400);
    }

    const { url, platform } = validateAndDetectPlatform(rawUrl);
    const resolved = await resolveDownloadByPlatform(url, platform, rawMode, quality);

    if (!isAllowedMediaCdnUrl(resolved.downloadUrl)) {
      throw new ApiError("Blocked download from untrusted media host.", 400);
    }

    const upstream = await fetch(resolved.downloadUrl, {
      method: "GET",
      headers: {
        "User-Agent": BROWSER_UA,
        ...(resolved.headers || {}),
      },
      signal: AbortSignal.timeout(50_000),
    });

    if (!upstream.ok || !upstream.body) {
      throw new ApiError(`Upstream media host returned HTTP ${upstream.status}.`, 502);
    }

    const headers = new Headers({
      "Content-Type": upstream.headers.get("content-type") || resolved.contentType,
      "Content-Disposition": `attachment; filename="${resolved.filename}"`,
      "Cache-Control": "no-store",
    });

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) {
      headers.set("Content-Length", contentLength);
    }

    return new Response(upstream.body, {
      status: 200,
      headers,
    });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json({ detail: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : "Download failed.";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}
