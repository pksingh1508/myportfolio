import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      new URL("https://ik.imagekit.io/eucareerserwis/*/Portfolio/**"),
    ],
    // Screenshots change by file name, so keep optimized copies for 30 days.
    minimumCacheTTL: 2592000,
  },
};

export default nextConfig;
