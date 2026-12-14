import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { GLOSSARY_REDIRECTS } from "./glossary-redirects";

const SYSTEM_ROUTES = path.join(process.cwd(), "src/app/(admin)/system");

describe("glossary redirects", () => {
  it("send the old plugin source page to the new one, permanently", () => {
    expect(GLOSSARY_REDIRECTS).toEqual([
      {
        source: "/system/registries",
        destination: "/system/plugin-sources",
        permanent: true,
      },
    ]);
  });

  it("point at a route that exists, and the old route is gone", () => {
    expect(
      existsSync(path.join(SYSTEM_ROUTES, "plugin-sources/page.tsx")),
    ).toBe(true);
    expect(existsSync(path.join(SYSTEM_ROUTES, "registries"))).toBe(false);
  });
});
