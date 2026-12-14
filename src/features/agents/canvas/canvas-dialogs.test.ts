import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";
import type { ChannelsListDto } from "@/lib/core/channels";

import {
  bindingInput,
  chatChoices,
  holdsPlugin,
  linkableAgents,
  OTHER_KEY,
  withPickedChats,
} from "./canvas-dialogs";

const agent = (
  slug: string,
  extra: Partial<AdminAgentDto> = {},
): AdminAgentDto =>
  ({
    id: `id-${slug}`,
    slug,
    name: slug,
    status: "enabled",
    plugins: [],
    bindings: [],
    ...extra,
  }) as unknown as AdminAgentDto;

const channels: ChannelsListDto = {
  channels: [
    {
      channel_type: "teams",
      channel_key: "19:b",
      label: "Vertrieb",
      origin_plugin_id: "teams",
      bound_agent_slug: "sales",
      bound_agent_status: "enabled",
      bound_agent_name: "Sales",
      stale: false,
    },
    {
      channel_type: "teams",
      channel_key: "19:a",
      label: "",
      origin_plugin_id: "teams",
      bound_agent_slug: null,
      bound_agent_status: null,
      bound_agent_name: null,
      stale: false,
    },
    {
      channel_type: "teams",
      channel_key: "19:old",
      label: "Alt",
      origin_plugin_id: "teams",
      bound_agent_slug: null,
      bound_agent_status: null,
      bound_agent_name: null,
      stale: true,
    },
    {
      channel_type: "telegram",
      channel_key: "42",
      label: "Bot",
      origin_plugin_id: "telegram",
      bound_agent_slug: null,
      bound_agent_status: null,
      bound_agent_name: null,
      stale: false,
    },
  ],
  agents: [],
  instance_default_slug: null,
  directory_types: [],
};

describe("chatChoices", () => {
  it("lists the live chats of one type, by label", () => {
    expect(chatChoices(channels, "teams")).toEqual([
      {
        key: "19:a",
        label: "19:a",
        source: "reported",
        boundSlug: null,
        boundName: null,
      },
      {
        key: "19:b",
        label: "Vertrieb",
        source: "reported",
        boundSlug: "sales",
        boundName: "Sales",
      },
    ]);
  });

  it("is empty while the channels are unknown", () => {
    expect(chatChoices(undefined, "teams")).toEqual([]);
  });

  it("offers a chat the running channel has not listed yet", () => {
    const running = { ...channels, directory_types: ["teams"] };
    expect(chatChoices(running, "teams").map((choice) => choice.key)).toEqual([
      "19:a",
      "19:old",
      "19:b",
    ]);
  });
});

describe("withPickedChats", () => {
  const reported = chatChoices(channels, "teams");

  it("appends a found chat the channel has not reported", () => {
    const all = withPickedChats(
      reported,
      [{ key: "19:new@thread.v2", label: "Projekt", source: "found" }],
      channels,
      "teams",
    );
    expect(all.map((choice) => choice.key)).toEqual([
      "19:a",
      "19:b",
      "19:new@thread.v2",
    ]);
    expect(all[2]).toEqual({
      key: "19:new@thread.v2",
      label: "Projekt",
      source: "found",
      boundSlug: null,
      boundName: null,
    });
  });

  it("keeps the channel's own row and lists a picked chat once", () => {
    const all = withPickedChats(
      reported,
      [
        { key: "19:b", label: "Vertrieb (Suche)", source: "found" },
        { key: "19:x", label: "X", source: "known" },
        { key: "19:x", label: "X", source: "found" },
      ],
      channels,
      "teams",
    );
    expect(all.map((choice) => [choice.key, choice.source])).toEqual([
      ["19:a", "reported"],
      ["19:b", "reported"],
      ["19:x", "known"],
    ]);
  });

  it("carries the binding of a chat the channel stopped reporting", () => {
    const stale: ChannelsListDto = {
      ...channels,
      channels: channels.channels.map((channel) =>
        channel.channel_key === "19:old"
          ? {
              ...channel,
              bound_agent_slug: "sales",
              bound_agent_name: "Sales",
            }
          : channel,
      ),
    };
    const [old] = withPickedChats(
      [],
      [{ key: "19:old", label: "Alt", source: "found" }],
      stale,
      "teams",
    );
    expect(old).toMatchObject({ boundSlug: "sales", boundName: "Sales" });
  });
});

describe("linkableAgents", () => {
  it("leaves out the moderator", () => {
    const list = [agent("a"), agent("f", { blueprint: "moderator" })];
    expect(linkableAgents(list).map((entry) => entry.slug)).toEqual(["a"]);
  });
});

describe("holdsPlugin", () => {
  it("counts only a grant that is switched on", () => {
    const holder = agent("a", {
      plugins: [
        { id: "odoo", enabled: true },
        { id: "jira", enabled: false },
      ],
    } as Partial<AdminAgentDto>);
    expect(holdsPlugin(holder, "odoo")).toBe(true);
    expect(holdsPlugin(holder, "jira")).toBe(false);
    expect(holdsPlugin(undefined, "odoo")).toBe(false);
  });
});

describe("bindingInput", () => {
  const base = {
    channelType: "teams",
    chat: "19:a",
    otherKey: "",
    agentSlug: "sales",
  };

  it("takes the chosen chat", () => {
    expect(bindingInput(base)).toEqual({
      channelType: "teams",
      channelKey: "19:a",
      agentSlug: "sales",
    });
  });

  it("takes a typed key for a chat the channel has not reported", () => {
    expect(
      bindingInput({ ...base, chat: OTHER_KEY, otherKey: " 19:new " }),
    ).toMatchObject({ channelKey: "19:new" });
  });

  it("waits until type, key and agent are there", () => {
    expect(bindingInput({ ...base, agentSlug: "" })).toBeNull();
    expect(
      bindingInput({ ...base, chat: OTHER_KEY, otherKey: " " }),
    ).toBeNull();
    expect(bindingInput({ ...base, channelType: " " })).toBeNull();
  });
});
