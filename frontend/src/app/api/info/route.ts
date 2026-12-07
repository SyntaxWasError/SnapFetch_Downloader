import { NextResponse } from "next/server";

import { extractMediaInfoByPlatform } from "@/lib/server/extractors";
import {
  ApiError,
  checkRateLimit,
  getClientIp,
  validateAndDetectPlatform,
} from "@/lib/server/validators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    checkRateLimit(`info:${getClientIp(request)}`, 30, 60_000);

    let body: { url?: unknown };
    try {
      body = (await request.json()) as { url?: unknown };
    } catch {
      throw new ApiError("Invalid JSON request body.", 400);
    }

    if (typeof body?.url !== "string") {
      throw new ApiError("Missing `url` field.", 400);
    }

    const { url, platform } = validateAndDetectPlatform(body.url);
    const info = await extractMediaInfoByPlatform(url, platform);
    return NextResponse.json(info, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json({ detail: err.message }, { status: err.status });
    }
    console.error("Media inspection failed:", err instanceof Error ? err.name : "unknown error");
    return NextResponse.json({ detail: "The media source could not be reached. Try again." }, { status: 502 });
  }
}
