import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      ffmpeg_available: false,
      engine: "nextjs-serverless",
      yt_dlp_version: "Serverless Node.js",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
