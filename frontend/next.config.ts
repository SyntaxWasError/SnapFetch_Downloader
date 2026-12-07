import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["youtubei.js"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
