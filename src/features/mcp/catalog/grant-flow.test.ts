import { beforeEach, describe, expect, it, vi } from "vitest";

import { listMcpServers } from "@/lib/core/agent-builder";
import {
  getStorePlugin,
  listInstalledSecretKeys,
  patchInstalledSecrets,
} from "@/lib/core/api";

import {
  type CatalogEntry,
  type CatalogServer,
  setMcpServerPluginOnly,
  setPluginMcpTools,
} from "./catalog-api";
import {
  alreadyGranted,
  currentWritingTools,
  doneHintKey,
  grantAction,
  grantPlugin,
  grantSucceeded,
  type GrantWrite,
  onlyReservationFailed,
  reservationState,
  reservedWithoutPlugin,
  toolsWriteFailed,
  writingTools,
} from "./grant-step";
import {
  fillPluginServerSetting,
  planPluginServerSetting,
} from "./plugin-setting";
import { canContinue, type StepGate } from "./wizard-footer";

vi.mock("./catalog-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./catalog-api")>()),
  setMcpServerPluginOnly: vi.fn(),
  setPluginMcpTools: vi.fn(),
}));

vi.mock("@/lib/core/agent-builder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/core/agent-builder")>()),
  listMcpServers: vi.fn(),
}));

vi.mock("@/lib/core/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/core/api")>()),
  getStorePlugin: vi.fn(),
  listInstalledSecretKeys: vi.fn(),
  patchInstalledSecrets: vi.fn(),
}));

const ENTRY = {
  catalogId: "pleo",
  origin: "catalog",
  recommendedAccess: "plugin_only",
  plugin: "@idaria/integration-pleo",
  tools: { read: ["list_people"], write: [] },
  testTools: [],
} as unknown as CatalogEntry;

const SERVER = { id: "srv-1", pluginOnly: false } as CatalogServer;

const GRANTS = {
  declared: { mcp_dependencies: [{ catalog_id: "pleo", tools: ["a", "b"] }] },
  granted: { mcp_tools: [] },
  revision: "rev-7",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("grantPlugin", () => {
  it("grants the declared tools first, then reserves the server", async () => {
    const order: string[] = [];
    vi.mocked(setMcpServerPluginOnly).mockImplementation(async () => {
      order.push("plugin_only");
      return { ...SERVER, pluginOnly: true };
    });
    vi.mocked(setPluginMcpTools).mockImplementation(async () => {
      order.push("tools");
      return { state: "active" };
    });
    const reloads = vi.fn(async () => order.push("reload"));
    const writes = await grantPlugin(ENTRY, SERVER, GRANTS, reloads);
    expect(order).toEqual(["tools", "reload", "plugin_only", "reload"]);
    expect(setPluginMcpTools).toHaveBeenCalledWith(
      ENTRY.plugin,
      [{ server_id: "srv-1", tools: ["a", "b"] }],
      "rev-7",
    );
    expect(grantSucceeded(writes)).toBe(true);
  });

  it("never reserves when the tool grant failed", async () => {
    vi.mocked(setPluginMcpTools).mockRejectedValue(new Error("400"));
    const writes = await grantPlugin(ENTRY, SERVER, GRANTS);
    expect(setMcpServerPluginOnly).not.toHaveBeenCalled();
    expect(writes).toEqual([
      { kind: "tools", ok: false, error: expect.any(Error) },
    ]);
    expect(grantSucceeded(writes)).toBe(false);
  });

  it("reports a refused reservation after the tools were granted", async () => {
    vi.mocked(setPluginMcpTools).mockResolvedValue({ state: "active" });
    vi.mocked(setMcpServerPluginOnly).mockRejectedValue(new Error("409"));
    const writes = await grantPlugin(ENTRY, SERVER, GRANTS);
    expect(writes.map((w) => [w.kind, w.ok])).toEqual([
      ["tools", true],
      ["plugin_only", false],
    ]);
    expect(grantSucceeded(writes)).toBe(false);
  });

  it("never reserves a catalog server for an entry without a plugin", async () => {
    const noPlugin = { ...ENTRY, plugin: null } as CatalogEntry;
    const writes = await grantPlugin(noPlugin, SERVER, GRANTS);
    expect(setMcpServerPluginOnly).not.toHaveBeenCalled();
    expect(setPluginMcpTools).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it("writes nothing when there is no tool to grant", async () => {
    await expect(grantPlugin(ENTRY, SERVER, { declared: {} })).rejects.toThrow(
      /no tool to grant/,
    );
    expect(setMcpServerPluginOnly).not.toHaveBeenCalled();
    expect(setPluginMcpTools).not.toHaveBeenCalled();
  });

  it("never reserves a server without a catalog entry", async () => {
    vi.mocked(setPluginMcpTools).mockResolvedValue({ state: "active" });
    const manual = { ...ENTRY, origin: "manual" } as CatalogEntry;
    await grantPlugin(manual, SERVER, GRANTS);
    expect(setMcpServerPluginOnly).not.toHaveBeenCalled();
    expect(setPluginMcpTools).toHaveBeenCalledOnce();
  });

  it("is no success while the plugin did not come back up", async () => {
    vi.mocked(setMcpServerPluginOnly).mockResolvedValue(SERVER);
    vi.mocked(setPluginMcpTools).mockResolvedValue({
      state: "active",
      restart_pending: true,
    });
    const writes = await grantPlugin(ENTRY, SERVER, GRANTS);
    expect(writes.find((w) => w.kind === "tools")).toMatchObject({
      after: "restart_pending",
    });
    expect(grantSucceeded(writes)).toBe(false);
  });
});

describe("entry without a plugin", () => {
  const noPlugin = { ...ENTRY, plugin: null } as CatalogEntry;

  it("counts as granted, so step 3 runs no empty grant", () => {
    expect(alreadyGranted(noPlugin, SERVER, undefined)).toBe(true);
    expect(alreadyGranted(ENTRY, SERVER, GRANTS)).toBe(false);
  });

  it("never claims a plugin-only grant at the end", () => {
    expect(doneHintKey(noPlugin, SERVER, [])).toBe(
      "catalog.done_hint_no_plugin",
    );
    expect(
      doneHintKey(
        { ...noPlugin, origin: "manual" } as CatalogEntry,
        SERVER,
        [],
      ),
    ).toBe("catalog.done_hint_no_plugin");
    expect(reservationState(noPlugin, SERVER, [])).toBe("open");
  });
});

describe("open server without a plugin", () => {
  const noPlugin = {
    ...ENTRY,
    plugin: null,
    tools: { read: ["list_people"], write: ["pay"] },
  } as CatalogEntry;
  const discovered = {
    ...SERVER,
    discoveredTools: [{ name: "list_people" }, { name: "refund" }],
  } as CatalogServer;

  it("asks before step 4 when the catalog wants it reserved", () => {
    expect(grantAction(noPlugin, SERVER)).toBe("confirm_open");
    const open = { ...noPlugin, recommendedAccess: "open" } as CatalogEntry;
    expect(grantAction(open, SERVER)).toBe("finish");
    expect(grantAction(ENTRY, SERVER)).toBe("run");
  });

  it("lists write tools and discovered tools not listed as reading", () => {
    expect(writingTools(noPlugin, discovered)).toEqual(["pay", "refund"]);
    expect(writingTools(noPlugin, SERVER)).toEqual(["pay"]);
  });

  it("asks with the tools discovered since the list was cached", async () => {
    vi.mocked(listMcpServers).mockResolvedValue({
      servers: [discovered],
    } as unknown as Awaited<ReturnType<typeof listMcpServers>>);
    expect(await currentWritingTools(noPlugin, SERVER)).toEqual([
      "pay",
      "refund",
    ]);
    expect(listMcpServers).toHaveBeenCalledOnce();
  });
});

describe("reserved server without a plugin", () => {
  const noPlugin = { ...ENTRY, plugin: null } as CatalogEntry;
  const reserved = { ...SERVER, pluginOnly: true } as CatalogServer;

  it("shows locked, says nobody can use it, and asks nothing", () => {
    expect(reservedWithoutPlugin(noPlugin, reserved)).toBe(true);
    expect(reservationState(noPlugin, reserved, [])).toBe("locked");
    expect(doneHintKey(noPlugin, reserved, [])).toBe(
      "catalog.done_hint_reserved_no_plugin",
    );
    expect(grantAction(noPlugin, reserved)).toBe("finish");
    expect(reservedWithoutPlugin(ENTRY, reserved)).toBe(false);
  });
});

describe("reservation display", () => {
  const refused: GrantWrite[] = [
    { kind: "plugin_only", ok: false, error: new Error("409") },
  ];

  it("shows locked only when the server says so", () => {
    expect(reservationState(ENTRY, { ...SERVER, pluginOnly: true }, [])).toBe(
      "locked",
    );
    expect(reservationState(ENTRY, SERVER, [])).toBe("pending");
  });

  it("shows the server open once the reservation was refused", () => {
    expect(reservationState(ENTRY, SERVER, refused)).toBe("open");
    const open = { ...ENTRY, recommendedAccess: "open" } as CatalogEntry;
    expect(reservationState(open, SERVER, [])).toBe("open");
  });
});

describe("refused reservation after granted tools", () => {
  const tools: GrantWrite = {
    kind: "tools",
    ok: true,
    tools: ["a", "b"],
    after: "running",
    activationError: null,
  };
  const refused: GrantWrite = {
    kind: "plugin_only",
    ok: false,
    error: new Error("409"),
  };
  const setting: GrantWrite = {
    kind: "setting",
    ok: true,
    keys: ["server"],
    kept: [],
  };

  it("still writes the setting: only a failed tool write stops it", () => {
    expect(toolsWriteFailed([tools, refused])).toBe(false);
    expect(
      toolsWriteFailed([{ kind: "tools", ok: false, error: new Error("x") }]),
    ).toBe(true);
  });

  it("lets the administrator go on without the reservation", () => {
    expect(onlyReservationFailed([tools, refused, setting])).toBe(true);
    expect(grantSucceeded([tools, refused, setting])).toBe(false);
    expect(
      onlyReservationFailed([
        tools,
        refused,
        { kind: "setting", ok: false, error: new Error("x") },
      ]),
    ).toBe(false);
    expect(onlyReservationFailed([tools, setting])).toBe(false);
  });

  it("ends by saying the server stays open", () => {
    expect(doneHintKey(ENTRY, SERVER, [tools, refused, setting])).toBe(
      "catalog.done_hint_open",
    );
    expect(doneHintKey(ENTRY, SERVER, [tools, setting])).toBe(
      "catalog.done_hint",
    );
  });
});

describe("plugin setting mcp_server", () => {
  const detail = (
    fields: { key: string; type: string; catalog_id?: string }[],
  ) =>
    ({ plugin: { setup_fields: fields } }) as unknown as Awaited<
      ReturnType<typeof getStorePlugin>
    >;
  const stored = (values: Record<string, string>) =>
    ({ keys: [], config_keys: [], config_values: values }) as Awaited<
      ReturnType<typeof listInstalledSecretKeys>
    >;

  it("fills empty fields of the entry and leaves another server alone", async () => {
    vi.mocked(getStorePlugin).mockResolvedValue(
      detail([
        { key: "server", type: "mcp_server", catalog_id: "pleo" },
        { key: "backup", type: "mcp_server", catalog_id: "pleo" },
        { key: "other", type: "mcp_server", catalog_id: "candis" },
        { key: "name", type: "string" },
      ]),
    );
    vi.mocked(listInstalledSecretKeys).mockResolvedValue(
      stored({ backup: "srv-old" }),
    );
    expect(await fillPluginServerSetting("p", "pleo", "srv-1")).toEqual([
      "server",
    ]);
    expect(patchInstalledSecrets).toHaveBeenCalledWith("p", {
      set: { server: "srv-1" },
    });
    expect(await planPluginServerSetting("p", "pleo", "srv-1")).toEqual({
      fill: ["server"],
      unchanged: [],
      replace: [{ key: "backup", current: "srv-old" }],
    });
  });

  it("sends nothing when the plugin has no such field or it is set", async () => {
    vi.mocked(getStorePlugin).mockResolvedValue(
      detail([{ key: "server", type: "mcp_server", catalog_id: "pleo" }]),
    );
    vi.mocked(listInstalledSecretKeys).mockResolvedValue(
      stored({ server: "srv-1" }),
    );
    expect(await fillPluginServerSetting("p", "pleo", "srv-1")).toEqual([]);
    vi.mocked(getStorePlugin).mockResolvedValue(detail([]));
    expect(await fillPluginServerSetting("p", "pleo", "srv-1")).toEqual([]);
    expect(patchInstalledSecrets).not.toHaveBeenCalled();
  });
});

describe("step unlocking", () => {
  const gate: StepGate = {
    serversLoaded: true,
    hasServer: false,
    verified: true,
    manual: null,
    authReady: false,
    tested: false,
    grantable: false,
  };

  it("connects only once the server list answered", () => {
    expect(canContinue(0, gate)).toBe(true);
    expect(canContinue(0, { ...gate, serversLoaded: false })).toBe(false);
  });

  it("connects a catalog entry only when verified, a manual one when ready", () => {
    expect(canContinue(0, { ...gate, verified: false })).toBe(false);
    expect(canContinue(0, { ...gate, hasServer: true, verified: false })).toBe(
      true,
    );
    expect(
      canContinue(0, { ...gate, verified: false, manual: { ready: false } }),
    ).toBe(false);
    expect(
      canContinue(0, { ...gate, verified: false, manual: { ready: true } }),
    ).toBe(true);
  });

  it("needs sign-in, a passed test and a grantable state in turn", () => {
    expect(canContinue(1, gate)).toBe(false);
    expect(canContinue(1, { ...gate, authReady: true })).toBe(true);
    expect(canContinue(2, gate)).toBe(false);
    expect(canContinue(2, { ...gate, tested: true })).toBe(true);
    expect(canContinue(3, gate)).toBe(false);
    expect(canContinue(3, { ...gate, grantable: true })).toBe(true);
  });
});
