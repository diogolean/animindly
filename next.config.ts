import type { NextConfig } from "next";

const CHARGE_FRONT_FALLBACK = ["./private/characters/einstein-charge/views/front.png"];

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/packs/charge-approved/[file]": CHARGE_FRONT_FALLBACK,
    "/api/library": CHARGE_FRONT_FALLBACK,
    "/api/library/[id]": CHARGE_FRONT_FALLBACK,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "cache-control", value: "no-cache" }] }];
  },
};

export default nextConfig;
