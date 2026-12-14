"use client";

import { AddServerModal } from "@/features/mcp/add-server-modal";
import type { AdminAgentDto } from "@/lib/core/agents";
import { type ChannelsListDto, clearChannelBinding } from "@/lib/core/channels";

import { ConnectSystemModal } from "../connect-system/connect-system-modal";
import { CreateAgentModal } from "../list/create-agent-modal";
import { knownAreas } from "./canvas-api";
import { type BindPrefill, CanvasBindModal } from "./canvas-bind-modal";
import { CanvasChannelModal } from "./canvas-channel-modal";
import {
  channelTypesOf,
  grantablePlugins,
  linkableAgents,
} from "./canvas-dialogs";
import {
  type CanvasGraph,
  type ConnectionRefusal,
  defaultAgentSlug,
} from "./canvas-model";
import { CanvasPeerModal } from "./canvas-peer-modal";
import { CanvasPermissionsModal } from "./canvas-permissions-modal";
import {
  AgentSettingsModal,
  ChannelSettingsModal,
  SystemSettingsModal,
} from "./canvas-settings";
import { CanvasSystemModal, type SystemPrefill } from "./canvas-system-modal";
import { supportsManyLeads, teamsOfAgents } from "./canvas-team-api";
import { CanvasTeamModal } from "./canvas-team-modal";

/** What the administrator adds or links through a dialog instead of a line. */
export type CanvasDialog =
  | { kind: "agent" }
  | { kind: "bind"; prefill: BindPrefill }
  | { kind: "system"; prefill: SystemPrefill }
  | { kind: "server" }
  | { kind: "settings"; nodeId: string }
  /** A line from a channel itself: what does it mean? */
  | { kind: "channel"; channelType: string; agentSlug: string }
  | { kind: "permissions"; slug: string }
  /** Puts an agent into a team; the end that is not given is picked there. */
  | {
      kind: "team";
      lead?: string;
      member?: string;
      /** Take the member out of a lead it has, instead of adding one. */
      move?: boolean;
    }
  /** A line from agent to agent: a team or „may ask“? */
  | {
      kind: "peer";
      from: string;
      to: string;
      askRefusal: ConnectionRefusal | null;
    }
  /** Install, set up or review a system; `agents` names who gets it in a plan. */
  | { kind: "connect"; pluginId: string; agents?: string[] }
  | null;

/** What a dialog just created, with the way to it. */
export type CanvasCreated = {
  kind: "agent" | "server";
  name: string;
  href: string;
};

export type CanvasDialogActions = {
  close: () => void;
  open: (next: CanvasDialog) => void;
  reloadAll: () => Promise<void>;
  /** One write at a time; its failure shows on the page. */
  run: (op: () => Promise<unknown>) => Promise<void>;
  /** A dialog's write: its failure stays in the dialog. */
  runDialog: (op: () => Promise<unknown>) => Promise<void>;
  /** Binds a chat; the canvas says what the line gave its people. */
  bindRoom: (
    channelType: string,
    channelKey: string,
    agentSlug: string,
  ) => Promise<void>;
  setGrant: (agentSlug: string, pluginId: string, enabled: boolean) => void;
  /** Grants a plugin, asking first when that makes the reach broad. */
  grantPlugin: (agentSlug: string, pluginId: string) => Promise<unknown>;
  created: (created: CanvasCreated) => void;
  testChat: (slug: string) => void;
  reloadConsultations: () => void;
  /** Opens the form of a new consultation grant between two agents. */
  consult: (from: string, to: string) => void;
  /** A system was installed or its setup saved. */
  systemChanged: () => void;
};

/** Every dialog the canvas opens, one at a time. */
export function CanvasDialogHost({
  dialog,
  graph,
  agents,
  channels,
  busy,
  errorText,
  actions,
}: {
  dialog: CanvasDialog;
  graph: CanvasGraph;
  agents: readonly AdminAgentDto[] | undefined;
  channels: ChannelsListDto | undefined;
  busy: boolean;
  errorText: (cause: unknown) => string;
  actions: CanvasDialogActions;
}) {
  const settingsNode =
    dialog?.kind === "settings"
      ? graph.nodes.find((node) => node.id === dialog.nodeId)
      : undefined;
  const dialogAgent =
    dialog?.kind === "channel" || dialog?.kind === "permissions"
      ? agents?.find(
          (agent) =>
            agent.slug ===
            (dialog.kind === "channel" ? dialog.agentSlug : dialog.slug),
        )
      : undefined;
  const peerFrom =
    dialog?.kind === "peer"
      ? agents?.find((agent) => agent.slug === dialog.from)
      : undefined;
  const peerTo =
    dialog?.kind === "peer"
      ? agents?.find((agent) => agent.slug === dialog.to)
      : undefined;
  return (
    <>
      {dialog?.kind === "agent" && (
        <CreateAgentModal
          onClose={() => actions.close()}
          onCreated={(slug) => {
            actions.close();
            void actions.reloadAll().then(() =>
              actions.created({
                kind: "agent",
                name: slug,
                href: `/agents/all/${encodeURIComponent(slug)}`,
              }),
            );
          }}
        />
      )}
      {dialog?.kind === "bind" && (
        <CanvasBindModal
          channels={channels}
          channelTypes={channelTypesOf(graph)}
          agents={linkableAgents(agents ?? [])}
          prefill={dialog.prefill}
          errorText={errorText}
          onSubmit={(channelType, channelKey, agentSlug) =>
            actions.runDialog(() =>
              actions.bindRoom(channelType, channelKey, agentSlug),
            )
          }
          onClose={() => actions.close()}
        />
      )}
      {dialog?.kind === "system" && (
        <CanvasSystemModal
          agents={linkableAgents(agents ?? [])}
          plugins={grantablePlugins(graph)}
          prefill={dialog.prefill}
          errorText={errorText}
          onSubmit={(agentSlug, pluginId) =>
            actions.runDialog(() => actions.grantPlugin(agentSlug, pluginId))
          }
          onAddServer={() => actions.open({ kind: "server" })}
          onClose={() => actions.close()}
        />
      )}
      {dialog?.kind === "server" && (
        <AddServerModal
          onClose={() => actions.close()}
          onCreated={async (server) => {
            actions.close();
            await actions.reloadAll();
            actions.created({
              kind: "server",
              name: server.name,
              href: `/capabilities/mcp?server=${encodeURIComponent(server.id)}`,
            });
          }}
        />
      )}
      {settingsNode?.type === "agent" && (
        <AgentSettingsModal
          data={settingsNode.data}
          areas={knownAreas(agents ?? [])}
          agent={agents?.find((agent) => agent.slug === settingsNode.data.slug)}
          errorText={errorText}
          onSaved={actions.reloadAll}
          onTestChat={() => {
            actions.close();
            actions.testChat(settingsNode.data.slug);
          }}
          onClose={() => actions.close()}
        />
      )}
      {settingsNode?.type === "system" && (
        <SystemSettingsModal
          data={settingsNode.data}
          agents={linkableAgents(agents ?? [])}
          busy={busy}
          onGrant={actions.setGrant}
          onClose={() => actions.close()}
        />
      )}
      {settingsNode?.type === "channel" && (
        <ChannelSettingsModal
          data={settingsNode.data}
          agents={linkableAgents(agents ?? [])}
          busy={busy}
          onBind={(channelKey, agentSlug) =>
            void actions.run(() =>
              agentSlug === null
                ? clearChannelBinding(settingsNode.data.channelType, channelKey)
                : actions.bindRoom(
                    settingsNode.data.channelType,
                    channelKey,
                    agentSlug,
                  ),
            )
          }
          onAdd={() =>
            actions.open({
              kind: "bind",
              prefill: { channelType: settingsNode.data.channelType },
            })
          }
          onClose={() => actions.close()}
        />
      )}
      {dialogAgent && dialog?.kind === "channel" && (
        <CanvasChannelModal
          channelType={dialog.channelType}
          agent={dialogAgent}
          errorText={errorText}
          onSaved={actions.reloadAll}
          onChat={() =>
            actions.open({
              kind: "bind",
              prefill: {
                channelType: dialog.channelType,
                agentSlug: dialog.agentSlug,
              },
            })
          }
          onClose={() => actions.close()}
        />
      )}
      {peerFrom && peerTo && agents && dialog?.kind === "peer" && (
        <CanvasPeerModal
          from={peerFrom}
          to={peerTo}
          teams={teamsOfAgents(agents)}
          askRefusal={dialog.askRefusal}
          onTeam={() =>
            actions.open({ kind: "team", lead: dialog.from, member: dialog.to })
          }
          onAsk={() => {
            actions.close();
            actions.consult(dialog.from, dialog.to);
          }}
          onClose={() => actions.close()}
        />
      )}
      {agents && dialog?.kind === "team" && (
        <CanvasTeamModal
          // A dialog opened from another one starts with its own ends.
          key={`${dialog.lead ?? ""}\n${dialog.member ?? ""}\n${dialog.move ?? false}`}
          lead={dialog.lead}
          member={dialog.member}
          move={dialog.move}
          manyLeads={supportsManyLeads(agents)}
          agents={agents}
          teams={teamsOfAgents(agents)}
          defaultSlug={defaultAgentSlug(graph)}
          errorText={errorText}
          onSaved={actions.reloadAll}
          onClose={() => actions.close()}
        />
      )}
      {dialog?.kind === "connect" && (
        <ConnectSystemModal
          key={dialog.pluginId}
          pluginId={dialog.pluginId}
          agents={dialog.agents}
          onChanged={actions.systemChanged}
          onClose={() => actions.close()}
        />
      )}
      {dialogAgent && dialog?.kind === "permissions" && (
        <CanvasPermissionsModal
          agent={dialogAgent}
          errorText={errorText}
          onSaved={actions.reloadAll}
          onClose={() => {
            actions.close();
            // Consultation grants changed there are read per agent.
            actions.reloadConsultations();
          }}
        />
      )}
    </>
  );
}
