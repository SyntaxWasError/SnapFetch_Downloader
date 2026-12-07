import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: "SnapFetch — Media Downloader",
  description: "Save videos, MP3 audio and image pins from YouTube, TikTok, Instagram and Pinterest.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
