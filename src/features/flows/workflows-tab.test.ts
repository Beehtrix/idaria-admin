import { describe, expect, it } from "vitest";

import { GROUPS_HREF } from "../plugins/access-scope-principals";
import { workflowsTabOf } from "./workflows-tab";

describe("workflowsTabOf", () => {
  it("opens templates and groups from the query, else the workflows", () => {
    expect(workflowsTabOf("templates")).toBe("templates");
    expect(workflowsTabOf("groups")).toBe("groups");
    expect(workflowsTabOf("testbank")).toBe("workflows");
    expect(workflowsTabOf(null)).toBe("workflows");
  });

  it("is where the access section's group link goes", () => {
    const url = new URL(GROUPS_HREF, "http://x");
    expect(url.pathname).toBe("/flows/workflows");
    expect(workflowsTabOf(url.searchParams.get("tab"))).toBe("groups");
  });
});
