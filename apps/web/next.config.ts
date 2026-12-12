import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // The authenticated `(app)` shell intentionally renders a session-check
    // status instead of `{children}` on the first client render, so the
    // instant-navigation validator has no rendered segment to inspect and
    // reports "segment dropped from rendering". Instant navigation is not a
    // goal for this internal tool yet; opt out app-wide and re-enable per
    // route with `export const instant` when performance work starts.
    instantInsights: {
      validationLevel: "manual-warning",
    },
  },
};

export default nextConfig;
