import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import messages from "../../../messages/de/system_purge.json";
import { LayerFacts } from "./memory-purge-section";
import {
  type LayerCount,
  previewLayers,
  type PurgePreview,
} from "./purge-counts";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** The provider with its children optional, for `createElement`. */
const Provider = NextIntlClientProvider as unknown as (props: {
  locale: string;
  messages: Record<string, unknown>;
  children?: ReactNode;
}) => ReactNode;

let container: HTMLDivElement | null = null;

function render(layers: LayerCount[]): HTMLDivElement {
  container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        Provider,
        { locale: "de", messages: { system_purge: messages } },
        createElement(LayerFacts, { layers }),
      ),
    );
  });
  return container;
}

afterEach(() => {
  container?.remove();
  container = null;
});

const olderKernel: PurgePreview = {
  scratchCount: 1,
  kgCount: 0,
  chatHistoryCount: 0,
  reseedEntries: [],
  warnings: [],
  previewToken: "t",
  previewExpiresAt: "2026-12-08T10:00:00.000Z",
};

describe("LayerFacts", () => {
  it("renders nothing for a preview without person layers", () => {
    expect(render(previewLayers(olderKernel)).innerHTML).toBe("");
  });

  it("names each reported layer in German", () => {
    const html = render(
      previewLayers({ ...olderKernel, workflowPositionCount: 2 }),
    ).textContent;
    expect(html).toContain("Positionen in Workflow-Läufen");
    expect(html).toContain("2");
  });
});
