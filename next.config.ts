import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // "Load the demo shop" (src/app/demo-actions.ts, used from these pages) reads the rendered demo
  // pictures from disk, so they must be traced into the server bundle.
  outputFileTracingIncludes: {
    "/": ["./scripts/demo-photos/out/**"],
    "/welcome": ["./scripts/demo-photos/out/**"],
    "/shop": ["./scripts/demo-photos/out/**"],
  },
  // The launch film and its poster are versioned by file name (ring-v1.*), so browsers can keep
  // them for a year: shops download the film once per phone, not once per visit.
  async headers() {
    return [{ source: "/splash/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }];
  },
};

export default nextConfig;
