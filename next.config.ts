import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { AGENT_LIST_REDIRECTS } from "./src/lib/agent-list-redirects";
import {
  PAIRING_DISCOVERY_HANDLER_PATH,
  PAIRING_DISCOVERY_WELL_KNOWN_PATH,
} from "./src/lib/core/pairing-discovery-paths";
import { PROXY_MAX_BODY_BYTES } from "./src/lib/core/proxy-body-limit";
import { GLOSSARY_REDIRECTS } from "./src/lib/glossary-redirects";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** Extra dev-server origins (a dev tunnel, a LAN address), comma-separated. */
const extraDevOrigins = (process.env["ADMIN_DEV_ORIGINS"] ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

/**
 * `*.dev.tsx` route files (the design-preview and design-kit pages) exist only
 * outside production. `next build` leaves the extension out, so those routes
 * and everything only they import (the boards with their sample data) never
 * reach `.next`; `next dev` keeps them.
 */
const IS_PRODUCTION = process.env["NODE_ENV"] === "production";
const PAGE_EXTENSIONS = IS_PRODUCTION
  ? ["tsx", "ts"]
  : ["tsx", "ts", "dev.tsx", "dev.ts"];

const config: NextConfig = {
  pageExtensions: PAGE_EXTENSIONS,
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  // The dev server only serves its scripts to these hosts besides localhost.
  allowedDevOrigins: ["127.0.0.1", ...extraDevOrigins],
  // The indicator would sit on top of the chat bubble.
  devIndicators: false,
  // Messages are read from disk per request, so tracing cannot see them.
  outputFileTracingIncludes: { "/**": ["./messages/**/*"] },
  experimental: {
    // `proxy.ts` (the login gate) buffers request bodies up to this size and
    // truncates the rest; the 10 MB default broke dataset uploads between 10
    // and 25 MB with a bare 500 (#1846). See `proxy-body-limit.ts`.
    proxyClientMaxBodySize: PROXY_MAX_BODY_BYTES,
  },
  async redirects() {
    return [...AGENT_LIST_REDIRECTS, ...GLOSSARY_REDIRECTS];
  },
  // /bot-api/* and /p/* are route handlers, not rewrites: rewrites are frozen
  // at build time, MIDDLEWARE_URL must stay a runtime setting (ADR-0161).
  async rewrites() {
    return [
      // Pairing discovery (#293). The App Router ignores `.well-known`
      // segments, so the public path reaches `/pairing-discovery` through
      // this static rewrite. `src/proxy.ts` exempts both paths from the login
      // gate, from the same constants.
      {
        source: PAIRING_DISCOVERY_WELL_KNOWN_PATH,
        destination: PAIRING_DISCOVERY_HANDLER_PATH,
      },
    ];
  },
};

export default withNextIntl(config);
