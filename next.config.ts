import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      { source: "/workout/session/:id", destination: "/tracking?day=:id", permanent: false },
      ...["dashboard", "plan", "progress", "settings", "body", "records", "exercises/:path*", "workout/today", "onboarding"].map((path) => ({
        source: `/${path}`, destination: path === "body" ? "/tracking#weight" : "/tracking", permanent: false,
      })),
    ];
  },
};

export default nextConfig;
