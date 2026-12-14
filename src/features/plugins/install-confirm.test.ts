import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/core/api";

import de from "../../../messages/de/plugins.json";
import en from "../../../messages/en/plugins.json";
import {
  installRefusal,
  UPDATE_REASONS,
  updateRefusalExtras,
  updateRefusalKernelCapabilities,
  updateRefusalReasons,
} from "./install-confirm";

function refusal(status: number, body: unknown): ApiError {
  return new ApiError(status, "refused", JSON.stringify(body));
}

describe("installRefusal", () => {
  it("reads the blueprint descriptor out of the refusal", () => {
    const result = installRefusal(
      refusal(409, {
        code: "install.blueprint_confirmation_required",
        details: {
          blueprint: { id: "moderator", omits: ["memory"], adds: [] },
        },
      }),
    );
    expect(result).toEqual({
      kind: "blueprint",
      blueprint: {
        id: "moderator",
        omits: ["memory"],
        adds: [],
        requires: [],
      },
    });
  });

  it("knows the system-function refusal", () => {
    expect(
      installRefusal(
        refusal(409, { code: "install.system_function_confirmation_required" }),
      ),
    ).toEqual({ kind: "system_function" });
  });

  it("does not offer a confirmation it cannot describe", () => {
    expect(
      installRefusal(
        refusal(409, { code: "install.blueprint_confirmation_required" }),
      ),
    ).toBeNull();
  });

  it("ignores other errors and other statuses", () => {
    expect(
      installRefusal(refusal(409, { code: "install.missing_capability" })),
    ).toBeNull();
    expect(
      installRefusal(
        refusal(500, { code: "install.system_function_confirmation_required" }),
      ),
    ).toBeNull();
    expect(installRefusal(new Error("x"))).toBeNull();
  });
});

describe("updateRefusalReasons", () => {
  it("keeps the known reasons and drops unknown ones", () => {
    expect(
      updateRefusalReasons(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: { reasons: ["moves_database", "something_new"] },
        }),
      ),
    ).toEqual(["moves_database"]);
  });

  it("still asks without reasons", () => {
    expect(
      updateRefusalReasons(
        refusal(409, { code: "package.blueprint_confirmation_required" }),
      ),
    ).toEqual([]);
  });

  it("is null for other refusals", () => {
    expect(
      updateRefusalReasons(refusal(409, { code: "package.downgrade_blocked" })),
    ).toBeNull();
  });

  it("knows the kernel-capability reason (ADR-0407)", () => {
    expect(
      updateRefusalReasons(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: { reasons: ["adds_kernel_capabilities"] },
        }),
      ),
    ).toEqual(["adds_kernel_capabilities"]);
  });

  it("knows the system-function reason (#50)", () => {
    expect(
      updateRefusalReasons(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: { reasons: ["becomes_system_function"] },
        }),
      ),
    ).toEqual(["becomes_system_function"]);
  });
});

describe("UPDATE_REASONS", () => {
  it("has a text for every reason in both languages", () => {
    for (const catalog of [de, en]) {
      const texts = catalog.update_confirm as Record<string, string>;
      for (const reason of UPDATE_REASONS) {
        expect(texts[`reason_${reason}`]).toBeTruthy();
      }
    }
  });
});

describe("updateRefusalKernelCapabilities", () => {
  it("lists the newly requested capabilities", () => {
    expect(
      updateRefusalKernelCapabilities(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: {
            reasons: ["adds_kernel_capabilities"],
            kernel_capabilities: ["kernel:sandbox", 7, ""],
          },
        }),
      ),
    ).toEqual(["kernel:sandbox"]);
  });

  it("is empty without the list or for other errors", () => {
    expect(
      updateRefusalKernelCapabilities(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: null,
        }),
      ),
    ).toEqual([]);
    expect(
      updateRefusalKernelCapabilities(
        refusal(409, {
          code: "package.downgrade_blocked",
          details: { kernel_capabilities: ["kernel:sandbox"] },
        }),
      ),
    ).toEqual([]);
  });
});

describe("updateRefusalExtras", () => {
  it("reads what ADR-0416 and ADR-0420 add to the refusal", () => {
    expect(
      updateRefusalExtras(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: {
            reasons: ["adds_directory", "adds_direct_messages"],
            directory_resolve: ["email"],
            direct_message_channels: ["teams", 7],
          },
        }),
      ),
    ).toEqual({
      kernelCapabilities: [],
      directoryResolve: ["email"],
      directMessageChannels: ["teams"],
      turnUploads: null,
      conductorOnlyRemoved: [],
      agentsGainingTools: null,
    });
  });

  it("reads what ADR-0415/0433 and ADR-0423 add to the refusal", () => {
    const error = refusal(409, {
      code: "package.blueprint_confirmation_required",
      details: {
        reasons: ["adds_turn_uploads", "removes_conductor_only"],
        turn_uploads: {
          media_types: ["application/pdf"],
          max_bytes: 1048576,
        },
        conductor_only_removed: ["pleo.submit"],
        agents_gaining_tools: ["finance", 3],
      },
    });
    expect(updateRefusalReasons(error)).toEqual([
      "adds_turn_uploads",
      "removes_conductor_only",
    ]);
    expect(updateRefusalExtras(error)).toMatchObject({
      turnUploads: {
        mediaTypes: ["application/pdf"],
        maxBytes: 1048576,
        requiresIngestOff: false,
      },
      conductorOnlyRemoved: ["pleo.submit"],
      agentsGainingTools: ["finance"],
    });
  });

  it("keeps agents unnamed when the kernel names none", () => {
    expect(
      updateRefusalExtras(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: {
            reasons: ["removes_conductor_only"],
            conductor_only_removed: ["a"],
          },
        }),
      ).agentsGainingTools,
    ).toBeNull();
  });

  it("knows both new reasons", () => {
    expect(
      updateRefusalReasons(
        refusal(409, {
          code: "package.blueprint_confirmation_required",
          details: { reasons: ["adds_directory", "adds_direct_messages"] },
        }),
      ),
    ).toEqual(["adds_directory", "adds_direct_messages"]);
  });

  it("is empty for another error", () => {
    expect(updateRefusalExtras(new Error("x"))).toEqual({
      kernelCapabilities: [],
      directoryResolve: [],
      directMessageChannels: [],
      turnUploads: null,
      conductorOnlyRemoved: [],
      agentsGainingTools: null,
    });
  });
});
