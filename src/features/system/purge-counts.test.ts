import { describe, expect, it } from "vitest";

import {
  isEmptyPreview,
  previewLayers,
  type PurgePreview,
  reportLayers,
  unsupportedLayers,
} from "./purge-counts";

const empty: PurgePreview = {
  scratchCount: 0,
  kgCount: 0,
  chatHistoryCount: 0,
  reseedEntries: [],
  warnings: [],
  previewToken: "token",
  previewExpiresAt: "2026-12-08T10:00:00.000Z",
};

describe("previewLayers", () => {
  it("lists only the layers the kernel reported, zero included", () => {
    expect(
      previewLayers({
        ...empty,
        datasetCount: 0,
        workflowPositionCount: 3,
        workflowMessageCount: 2,
      }),
    ).toEqual([
      { layer: "datasets", count: 0 },
      { layer: "workflow_positions", count: 3 },
      { layer: "workflow_messages", count: 2 },
    ]);
  });

  it("shows nothing for an older kernel", () => {
    expect(previewLayers(empty)).toEqual([]);
  });

  it("includes the direct-send log when the kernel reports it", () => {
    expect(previewLayers({ ...empty, directSendCount: 4 })).toEqual([
      { layer: "direct_sends", count: 4 },
    ]);
  });
});

describe("reportLayers", () => {
  it("maps the deleted and cleared counters", () => {
    expect(
      reportLayers({
        scratchDeleted: 0,
        kgDeleted: 0,
        chatHistoryDeleted: 0,
        warnings: [],
        sessionsRevoked: 1,
        workflowPositionsCleared: 5,
        workflowMessagesCleared: 0,
        directSendsDeleted: 2,
      }),
    ).toEqual([
      { layer: "sessions", count: 1 },
      { layer: "workflow_positions", count: 5 },
      { layer: "workflow_messages", count: 0 },
      { layer: "direct_sends", count: 2 },
    ]);
  });
});

describe("isEmptyPreview", () => {
  it("is empty only when every layer is zero", () => {
    expect(isEmptyPreview(empty)).toBe(true);
    expect(isEmptyPreview({ ...empty, workflowPositionCount: 0 })).toBe(true);
  });

  it("is not empty for a person found only in workflow results", () => {
    expect(isEmptyPreview({ ...empty, workflowPositionCount: 1 })).toBe(false);
  });

  it("is not empty for a person found only in the send log", () => {
    expect(isEmptyPreview({ ...empty, directSendCount: 1 })).toBe(false);
  });

  it("is not empty when shared facts only lose the person", () => {
    expect(isEmptyPreview({ ...empty, kgDeownedCount: 2 })).toBe(false);
  });

  it("is not empty when a re-seed is planned", () => {
    expect(isEmptyPreview({ ...empty, reseedEntries: ["_rules"] })).toBe(false);
  });
});

describe("unsupportedLayers", () => {
  it("names known layers and keeps unknown ones as they came", () => {
    expect(unsupportedLayers("processes, direct_sends, future_layer")).toEqual({
      known: ["processes", "direct_sends"],
      unknown: ["future_layer"],
    });
  });

  it("is empty without a parameter", () => {
    expect(unsupportedLayers(undefined)).toEqual({ known: [], unknown: [] });
  });
});

describe("unsupportedLayers, every person layer", () => {
  it("names every layer the UI knows, not only three", () => {
    expect(
      unsupportedLayers("datasets, sessions, workflow_positions").known,
    ).toEqual(["datasets", "sessions", "workflow_positions"]);
  });

  it("does not mistake an object key for a layer", () => {
    expect(unsupportedLayers("constructor").unknown).toEqual(["constructor"]);
  });
});
