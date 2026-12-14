/**
 * #52 — a plan the model is writing is aborted when the administrator cancels the
 * prompt dialog or leaves the canvas, so the kernel stops it (idaria#2486)
 * instead of refusing the next plan with `workforce.plan_running`.
 */
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  useWorkforcePlan,
  type WorkforcePlanState,
} from "./use-workforce-plan";

type Pending = {
  signal: AbortSignal | undefined;
  resolve: (body: unknown) => void;
};

function installKernel(): Pending[] {
  const pending: Pending[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_input: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init?.signal ?? undefined;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
          pending.push({
            signal,
            resolve: (body) =>
              resolve(
                new Response(JSON.stringify(body), {
                  status: 200,
                  headers: { "content-type": "application/json" },
                }),
              ),
          });
        }),
    ),
  );
  return pending;
}

const PLAN = {
  plan: {
    version: 1,
    summary: "s",
    agents: [],
    teams: [],
    consultations: [],
    open_points: [],
  },
  issues: [],
  steps: [],
};

let root: Root;
let container: HTMLElement;
let state: WorkforcePlanState;

function Probe() {
  const plan = useWorkforcePlan({
    guard: (_name, run) => run(false),
    agentName: (slug) => slug,
    errorText: () => "failed",
    declinedText: "declined",
    onApplied: async () => undefined,
  });
  useEffect(() => {
    state = plan;
  });
  return null;
}

beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(createElement(Probe)));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe("useWorkforcePlan generate", () => {
  it("aborts the request on cancel and goes back without an error", async () => {
    const pending = installKernel();
    let planned: Promise<boolean> | undefined;
    await act(async () => {
      planned = state.generate("two agents");
    });
    expect(state.phase).toBe("thinking");
    expect(pending[0]?.signal?.aborted).toBe(false);

    await act(async () => state.cancelGenerate());

    expect(pending[0]?.signal?.aborted).toBe(true);
    await expect(planned).resolves.toBe(false);
    expect(state.phase).toBe("idle");
    expect(state.error).toBeNull();
  });

  it("aborts the request when the canvas unmounts", async () => {
    const pending = installKernel();
    await act(async () => {
      void state.generate("two agents");
    });
    act(() => root.unmount());
    expect(pending[0]?.signal?.aborted).toBe(true);
    root = createRoot(container);
  });

  it("drops an answer that arrives after the cancel", async () => {
    const pending = installKernel();
    let planned: Promise<boolean> | undefined;
    await act(async () => {
      planned = state.generate("two agents");
    });
    await act(async () => {
      // The answer is on its way when the administrator cancels.
      pending[0]?.resolve(PLAN);
      state.cancelGenerate();
      await planned;
    });
    await expect(planned).resolves.toBe(false);
    expect(state.phase).toBe("idle");
    expect(state.result).toBeNull();
  });

  it("keeps the next plan running when the cancelled one settles late", async () => {
    const pending = installKernel();
    let second: Promise<boolean> | undefined;
    await act(async () => {
      void state.generate("first");
    });
    await act(async () => state.cancelGenerate());
    await act(async () => {
      second = state.generate("second");
    });
    expect(pending[0]?.signal?.aborted).toBe(true);
    expect(pending[1]?.signal?.aborted).toBe(false);
    expect(state.phase).toBe("thinking");
    await act(async () => {
      pending[1]?.resolve(PLAN);
      await second;
    });
    expect(state.phase).toBe("preview");
  });

  it("still shows a plan that comes back", async () => {
    const pending = installKernel();
    let planned: Promise<boolean> | undefined;
    await act(async () => {
      planned = state.generate("two agents");
    });
    await act(async () => {
      pending[0]?.resolve(PLAN);
      await planned;
    });
    await expect(planned).resolves.toBe(true);
    expect(state.phase).toBe("preview");
  });
});
