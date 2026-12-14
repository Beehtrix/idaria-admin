"use client";

import {
  type Connection,
  type EdgeChangeset,
  type NodeChangeset,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  useReactFlowStoreApi,
} from "@xyflow/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  Button,
  EmptyState,
  ErrorBlock,
  InlineNotice,
  Page,
  PageHeader,
  Segmented,
  Skeleton,
  TextLink,
} from "@/components/ui";
import { useChatActivation } from "@/features/workbench/chat-runtime";
import {
  listAdminAgents,
  listAgentPluginCatalog,
  toggleAgentPlugin,
} from "@/lib/core/agents";
import { listRoutines } from "@/lib/core/api";
import { serverErrorMessage } from "@/lib/core/api-error-message";
import { clearChannelBinding, listAdminChannels } from "@/lib/core/channels";
import {
  type ConsultationGrantDto,
  type ConsultationGrantInput,
  deleteConsultationGrant,
  parseConsultationErrorCode,
  putConsultationGrant,
} from "@/lib/core/consultation";
import { runtimeUnavailableCause } from "@/lib/core/runtime-readiness";
import { getTriggerOverview } from "@/lib/core/triggers";
import { useResource } from "@/lib/use-resource";

import { ConsultationGrantForm } from "../detail/consultation-grant-form";
import { grantTargets } from "../detail/consultation-logic";
import { useBroadReachConfirm } from "../shared/broad-reach";
import { bindChat } from "../shared/room-access";
import {
  type RoomAccessFeedback,
  roomAccessFeedback,
  shortChatId,
} from "../shared/room-access-lines";
import { RoomAccessFeedbackNotice } from "../shared/room-access-section";
import { useErrorText } from "../shared/use-error-text";
import { useWorkforcePlan } from "../workforce-prompt/use-workforce-plan";
import {
  overlayAgents,
  overlayConsultations,
  overlayIdentities,
} from "../workforce-prompt/workforce-plan-overlay";
import { WorkforcePlanPanel } from "../workforce-prompt/workforce-plan-panel";
import { WorkforcePromptModal } from "../workforce-prompt/workforce-prompt-modal";
import {
  activeEdgeIds,
  busyAgentsOf,
  revealedEdgeIds,
} from "./canvas-activity";
import {
  type CanvasIdentity,
  listCanvasMcpServers,
  loadCanvasConsultations,
  loadCanvasIdentities,
} from "./canvas-api";
import { roomLabelsOfGraph } from "./canvas-availability";
import { chatActivities, type RunningChat } from "./canvas-chat-activity";
import { CanvasChatDock, DOCK_GAP, DOCK_HEIGHT } from "./canvas-chat-dock";
import { flowNodes } from "./canvas-columns-flow";
import {
  type CanvasCreated,
  type CanvasDialog,
  CanvasDialogHost,
} from "./canvas-dialog-host";
import { readableViewport } from "./canvas-fit";
import {
  allFolds,
  type CanvasFolds,
  countExternals,
  countInternalSystems,
  NO_FOLDS_OPEN,
  withoutInternalSystems,
} from "./canvas-fold";
import { CanvasInspector, type CanvasSelection } from "./canvas-inspector";
import {
  agentNodeId,
  buildCanvasGraph,
  classifyConnection,
  type ConnectionRefusal,
  peerEnds,
  type Point,
} from "./canvas-model";
import { channelTypeLabel } from "./canvas-nodes";
import {
  type CanvasLayout,
  type CanvasNode,
  type CanvasView,
  CanvasViewContext,
} from "./canvas-nodes";
import { type Drawing, drawingOf, layoutOf, nodesOf } from "./canvas-org-flow";
import { readStoredPositions, writeStoredPositions } from "./canvas-positions";
import {
  getAgentTeam,
  removeTeamMember,
  supportsTeams,
  teamsOfAgents,
} from "./canvas-team-api";
import {
  ActiveEdgesContext,
  AgentCanvas,
  type CanvasEdge,
  FIT_VIEW_PADDING,
  toFlowEdge,
} from "./canvas-view";
import { useCanvasActivity } from "./use-canvas-activity";

const AGENT_ID_PREFIX = agentNodeId("");
const NO_IDENTITIES: ReadonlyMap<string, CanvasIdentity> = new Map();

type ConsultationForm =
  | { kind: "new"; from: string; to: string }
  | { kind: "edit"; grant: ConsultationGrantDto }
  | null;

function CanvasBoard() {
  const t = useTranslations("agent_canvas");
  const to = useTranslations("agent_org");
  const tw = useTranslations("agent_workforce");
  const [workforcePrompt, setWorkforcePrompt] = useState(false);
  const td = useTranslations("agent_detail");
  const router = useRouter();
  const pathname = usePathname();
  const layout = layoutOf(useSearchParams().get("view"));
  const errorText = useErrorText("error", "agent_canvas");
  const flow = useReactFlow<CanvasNode, CanvasEdge>();
  const flowStore = useReactFlowStoreApi<CanvasNode, CanvasEdge>();
  // The whole org chart is fitted at reading size; see `fitAll`.
  const readableFit = useRef(false);
  const polled = useCanvasActivity();
  const { activate: startChat } = useChatActivation();
  // Test chats docked under the canvas, by agent, in opening order.
  const [docked, setDocked] = useState<readonly string[]>([]);
  const [dockFolded, setDockFolded] = useState(false);
  const [chatting, setChatting] = useState<readonly RunningChat[]>([]);
  const broadReach = useBroadReachConfirm();

  const agents = useResource(() => listAdminAgents());
  const channels = useResource(() => listAdminChannels());
  const catalog = useResource(() => listAgentPluginCatalog());
  const servers = useResource(() => listCanvasMcpServers());
  // Only the org chart draws what starts an agent besides a person.
  const triggers = useResource(() => getTriggerOverview());
  const routines = useResource(() => listRoutines());
  const agentList = agents.data?.agents;
  const consultations = useResource(
    () => loadCanvasConsultations(agentList ?? []),
    [agentList],
  );

  // Picture and role of each agent: what makes a card a colleague's card.
  const identities = useResource(
    () => loadCanvasIdentities(agentList ?? []),
    [agentList],
  );
  const identityMap = identities.data?.bySlug;

  const [moved, setMoved] = useState<ReadonlyMap<string, Point>>(() =>
    readStoredPositions(),
  );
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ConnectionRefusal | null>(null);
  const [form, setForm] = useState<ConsultationForm>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<CanvasDialog>(null);
  const [created, setCreated] = useState<CanvasCreated | null>(null);
  // ADR 0389: what the last line to a chat gave its people.
  const [roomNotice, setRoomNotice] = useState<{
    feedback: RoomAccessFeedback;
    agentName: string;
    room: string;
  } | null>(null);
  const [folds, setFolds] = useState<CanvasFolds>(NO_FOLDS_OPEN);
  // Org chart: the agent whose channels, entries and systems are drawn.
  // None = only the agents and the lines between them.
  const [focused, setFocused] = useState<string | null>(null);
  const focus = layout === "org" ? focused : null;
  useEffect(() => {
    readableFit.current = layout === "org" && focus === null;
  }, [layout, focus]);
  // The first fit, once the cards are measured. Only the first: cards that
  // appear later must not move a view the administrator has scrolled or zoomed.
  const measured = useNodesInitialized();
  const firstFit = useRef(false);
  useEffect(() => {
    if (!measured || firstFit.current) return;
    firstFit.current = true;
    fitAll();
    // fitAll only reads the flow instance and a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measured]);

  // A workforce plan in preview: its agents and relations are drawn in the
  // same org chart, as drafts, before anything is written.
  const workforceErrorText = useErrorText("error", "agent_workforce");
  const workforce = useWorkforcePlan({
    guard: broadReach.guard,
    agentName: (slug) => planAgentName(slug),
    errorText: workforceErrorText,
    declinedText: tw("step.declined"),
    onApplied: () => reloadAll(),
  });
  const plan = workforce.drafts ? (workforce.result?.plan ?? null) : null;
  const planAgentName = (slug: string): string =>
    workforce.result?.plan.agents.find((agent) => agent.slug === slug)?.name ??
    agentList?.find((agent) => agent.slug === slug)?.name ??
    slug;
  const shownAgents = useMemo(
    () =>
      plan && workforce.drafts
        ? overlayAgents(agentList ?? [], plan, workforce.drafts)
        : (agentList ?? []),
    [agentList, plan, workforce.drafts],
  );
  const grantList = consultations.data?.grants;
  const shownConsultations = useMemo(
    () =>
      plan ? overlayConsultations(grantList ?? [], plan) : (grantList ?? []),
    [grantList, plan],
  );
  const shownIdentities = useMemo(
    () =>
      plan
        ? (overlayIdentities(identityMap ?? NO_IDENTITIES, plan) as ReadonlyMap<
            string,
            CanvasIdentity
          >)
        : (identityMap ?? NO_IDENTITIES),
    [identityMap, plan],
  );

  const graph = useMemo(
    () =>
      buildCanvasGraph({
        agents: shownAgents,
        defaultAgentId: agents.data?.default_agent_id ?? null,
        channels: channels.data,
        catalog: catalog.data?.items,
        mcpServers: servers.data,
        consultations: shownConsultations,
      }),
    [
      agents.data,
      shownAgents,
      shownConsultations,
      channels.data,
      catalog.data,
      servers.data,
    ],
  );

  // Systems that reach no third-party system are built-in tools: left out
  // of the picture until somebody asks for all of them.
  const [allSystems, setAllSystems] = useState(false);
  // An agent in focus shows everything it reaches, built-in tools included.
  const pictured = useMemo(
    () =>
      allSystems || focus !== null ? graph : withoutInternalSystems(graph),
    [graph, allSystems, focus],
  );
  const internalSystems = useMemo(() => countInternalSystems(graph), [graph]);

  // What the instance reports, and the test chats of this page: their
  // stream is known here before any poll could tell.
  const activity = useMemo(
    () => ({
      ...polled,
      activities: [
        ...polled.activities,
        ...chatActivities(chatting, polled.activities),
      ],
    }),
    [polled, chatting],
  );
  // A system whose tool is being called comes out of its folded stack and
  // goes back in when the turn is over. Keyed by content: a poll that
  // reports the same lines must not redraw the canvas.
  const revealKey = useMemo(
    () =>
      [...revealedEdgeIds(pictured.edges, activity.activities)]
        .sort()
        .join("\n"),
    [pictured, activity.activities],
  );
  const revealed = useMemo(
    () => new Set(revealKey === "" ? [] : revealKey.split("\n")),
    [revealKey],
  );

  // Derived from the graph during render: an effect would paint the old nodes once.
  const [nodes, setNodes] = useState<CanvasNode[]>([]);
  const triggerList = triggers.data?.triggers;
  const routineList = routines.data?.routines;
  const teamList = useMemo(() => teamsOfAgents(shownAgents), [shownAgents]);
  const drawing = useMemo(
    () =>
      drawingOf(
        layout,
        pictured,
        folds,
        revealed,
        { triggers: triggerList, routines: routineList, teams: teamList },
        focus,
      ),
    [
      layout,
      pictured,
      folds,
      revealed,
      triggerList,
      routineList,
      teamList,
      focus,
    ],
  );
  const drawn = drawing.graph;
  const [shown, setShown] = useState<{
    drawing: Drawing;
    expanded: ReadonlySet<string>;
  } | null>(null);
  if (shown?.drawing !== drawing || shown.expanded !== expanded) {
    setShown({ drawing, expanded });
    setNodes((current) => nodesOf(drawing, current, moved, expanded));
  }

  function switchLayout(next: CanvasLayout) {
    const params = new URLSearchParams(window.location.search);
    if (next === "org") params.delete("view");
    else params.set("view", "connections");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
    fitSoon();
  }

  const edges = useMemo(() => {
    const muted = drawing.layout === "org" ? drawing.graph.muted : undefined;
    return drawing.graph.edges.map((spec) =>
      toFlowEdge(spec, selectedEdge, muted?.has(spec.id)),
    );
  }, [drawing, selectedEdge]);
  const activeEdges = useMemo(
    () => activeEdgeIds(drawn.edges, activity.activities),
    [drawn, activity.activities],
  );
  const busyAgents = useMemo(
    () => busyAgentsOf(activity.activities),
    [activity.activities],
  );

  const onNodesChange = useCallback((changes: NodeChangeset<CanvasNode>) => {
    setNodes((current) => changes.applyTo(current));
    // Selecting an agent puts it in focus; selecting one of its channels
    // or systems afterwards keeps it there.
    for (const change of changes.toArray()) {
      if (change.type !== "select" || !change.selected) continue;
      if (!change.id.startsWith(AGENT_ID_PREFIX)) continue;
      setFocused(change.id.slice(AGENT_ID_PREFIX.length));
    }
  }, []);

  // A new focus moves the view: onto the agent, what stands beside it and
  // its team; without one, back onto the whole workforce.
  const focusKey = focus ?? "";
  const treeKey = teamList
    .map((team) => `${team.lead}>${team.member}`)
    .join("\n");
  useEffect(() => {
    const focusId = agentNodeId(focusKey);
    // Its lead and its members stay in view; colleagues it only asks may
    // stand anywhere in the chart and would shrink the picture.
    const team = new Set(
      drawing.graph.edges.flatMap((edge) =>
        edge.data.kind === "team" &&
        (edge.source === focusId || edge.target === focusId)
          ? [edge.source, edge.target]
          : [],
      ),
    );
    const inView =
      focusKey === ""
        ? undefined
        : drawing.graph.nodes
            .filter(
              (node) =>
                node.type !== "agent" ||
                node.id === focusId ||
                team.has(node.id),
            )
            .map((node) => ({ id: node.id }));
    // Two frames: the cards that just appeared are measured after the first.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() =>
        inView
          ? void flow.fitView({
              padding: FIT_VIEW_PADDING,
              maxZoom: 1,
              duration: 300,
              nodes: inView,
            })
          : fitAll(300),
      );
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
    // Only a change of focus or of the tree moves the view, not every redraw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, treeKey]);

  /** Back to the agents and the lines between them. */
  function clearFocus() {
    if (focused === null) return;
    setFocused(null);
    setNodes((current) =>
      current.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
    );
  }

  const onEdgesChange = useCallback((changes: EdgeChangeset<CanvasEdge>) => {
    for (const change of changes.toArray()) {
      if (change.type !== "select") continue;
      setSelectedEdge((current) =>
        change.selected ? change.id : current === change.id ? null : current,
      );
    }
  }, []);

  const onNodeDragStop = useCallback(
    (_event: unknown, node: CanvasNode, dragged: CanvasNode[]) => {
      if (drawing.layout === "org") {
        // A card dropped on another asks to join its team. Nothing is
        // written here: the dialog says what that means and asks first.
        const target = flow
          .getIntersectingNodes(node)
          .flatMap((other) =>
            other.type === "agent" && other.id !== node.id ? [other] : [],
          )[0];
        setNodes((current) => nodesOf(drawing, current, moved, expanded));
        if (target && node.type === "agent" && supportsTeams(agentList ?? [])) {
          openDialog({
            kind: "team",
            lead: target.data.slug,
            member: node.data.slug,
          });
        }
        return;
      }
      setMoved((current) => {
        const next = new Map(current);
        for (const node of dragged) next.set(node.id, node.position);
        writeStoredPositions(next);
        return next;
      });
    },
    // openDialog only sets state; the flow instance is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawing, moved, expanded, agentList],
  );

  function resetLayout() {
    const none = new Map<string, Point>();
    writeStoredPositions(none);
    setMoved(none);
    if (drawing.layout === "columns") {
      const graph = drawing.graph;
      setNodes((current) => flowNodes(graph, current, none, expanded));
    }
    // After the nodes moved: fit what is there now.
    requestAnimationFrame(() => fitAll());
  }

  async function reloadAll() {
    await Promise.all([
      agents.reload(),
      channels.reload(),
      catalog.reload(),
      servers.reload(),
    ]);
  }

  /** One write at a time; everything is re-read after it. */
  async function run(op: () => Promise<unknown>) {
    setBusy(true);
    setWriteError(null);
    setRefusal(null);
    await op().catch((cause: unknown) => setWriteError(errorText(cause)));
    await reloadAll();
    setBusy(false);
  }

  /** A confirmed write: its failure goes back to the confirmation. */
  async function runConfirmed(op: () => Promise<unknown>) {
    setBusy(true);
    setWriteError(null);
    setRefusal(null);
    const failure = await op()
      .then(() => null)
      .catch((cause: unknown) => ({ cause }));
    await reloadAll();
    setBusy(false);
    if (failure) throw failure.cause;
  }

  /** A dialog's write: its failure stays in the dialog, success closes it. */
  async function runDialog(op: () => Promise<unknown>) {
    setBusy(true);
    setWriteError(null);
    setRefusal(null);
    const failure = await op()
      .then(() => null)
      .catch((cause: unknown) => ({ cause }));
    if (!failure) setDialog(null);
    await reloadAll();
    setBusy(false);
    if (failure) throw failure.cause;
  }

  function openDialog(next: CanvasDialog) {
    setCreated(null);
    setRoomNotice(null);
    setRefusal(null);
    setDialog(next);
  }

  /** Takes a member out of a team; the caller has asked first. */
  async function removeFromTeam(lead: string, member: string) {
    // ADR 0277: the write carries the revision the team is read at now.
    const { revision } = await getAgentTeam(lead);
    await removeTeamMember(lead, member, revision).finally(reloadAll);
    setSelectedEdge(null);
  }

  function openConsultation(from: string) {
    setRefusal(null);
    setFormError(null);
    setForm({ kind: "new", from, to: "" });
  }

  /**
   * Shows everything. The org chart without a focus never shrinks past
   * reading size: it is then shown from its top and scrolled.
   */
  function fitAll(duration?: number) {
    const { width, height } = flowStore.viewportStore.getState();
    const all = flow.getNodes();
    if (!readableFit.current || all.length === 0 || width === 0) {
      void flow.fitView({ padding: FIT_VIEW_PADDING, maxZoom: 1, duration });
      return;
    }
    void flow.setViewport(
      readableViewport(flow.getNodesBounds(all), { width, height }),
      { duration },
    );
  }

  /** After something new appeared: show all of it. */
  function fitSoon() {
    requestAnimationFrame(() => fitAll(300));
  }

  /** Docks a test chat under the canvas; the drawing makes room for it. */
  function testChat(slug: string) {
    // Opening a test chat is what starts the chat (sessions, deliveries).
    startChat();
    setDocked((current) =>
      current.includes(slug) ? current : [...current, slug],
    );
    setDockFolded(false);
    fitSoon();
  }

  const closeChat = useCallback((slug: string) => {
    setDocked((current) => current.filter((entry) => entry !== slug));
    fitSoon();
    // fitSoon only reads the flow instance, which is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function foldAll(open: boolean) {
    setFolds(open ? allFolds(pictured) : NO_FOLDS_OPEN);
    fitSoon();
  }

  const agentName = (slug: string) =>
    agentList?.find((agent) => agent.slug === slug)?.name ?? slug;

  /** Binds a chat and says what the line gave its people. */
  async function bindRoom(
    channelType: string,
    channelKey: string,
    agentSlug: string,
  ): Promise<void> {
    setRoomNotice(null);
    const result = await bindChat(channelType, channelKey, agentSlug);
    const feedback = roomAccessFeedback(result);
    if (!feedback) return;
    const label =
      roomLabelsOfGraph(graph)(channelType, channelKey) ??
      shortChatId(channelKey);
    setRoomNotice({
      feedback,
      agentName: agentName(agentSlug),
      room: `${channelTypeLabel(channelType)} · ${label}`,
    });
  }

  function setGrant(agentSlug: string, pluginId: string, enabled: boolean) {
    void run(() =>
      broadReach.guard(agentName(agentSlug), (confirm) =>
        toggleAgentPlugin(agentSlug, pluginId, enabled, {
          confirmBroadReach: confirm,
        }),
      ),
    );
  }

  function onConnect(connection: Connection) {
    const verdict = classifyConnection(graph, connection);
    // In the org chart a line between two agents can also mean a team: the
    // dialog asks which, and says why one of the two is not possible.
    const peer = layout === "org" ? peerEnds(graph, connection) : null;
    if (peer) {
      openDialog({
        kind: "peer",
        ...peer,
        askRefusal: verdict.ok ? null : verdict.reason,
      });
      return;
    }
    if (!verdict.ok) {
      setRefusal(verdict.reason);
      return;
    }
    const { intent } = verdict;
    if (intent.kind === "channel") {
      openDialog({
        kind: "channel",
        channelType: intent.channelType,
        agentSlug: intent.agentSlug,
      });
    } else if (intent.kind === "bind") {
      void run(() =>
        bindRoom(intent.channelType, intent.channelKey, intent.agentSlug),
      );
    } else if (intent.kind === "grant") {
      setGrant(intent.agentSlug, intent.pluginId, true);
    } else {
      setRefusal(null);
      setFormError(null);
      setForm({ kind: "new", from: intent.from, to: intent.to });
    }
  }

  function consultationErrorText(cause: unknown): string {
    const code = parseConsultationErrorCode(cause);
    if (code !== null) return td(`consultation.error.${code}`);
    return td("consultation.error.unknown", {
      detail:
        serverErrorMessage(cause) ??
        (cause instanceof Error ? cause.message : String(cause)),
    });
  }

  async function saveConsultation(
    from: string,
    to: string,
    input: ConsultationGrantInput,
  ) {
    setFormError(null);
    await putConsultationGrant(from, to, input)
      .then(async () => {
        setForm(null);
        await consultations.reload();
      })
      .catch((cause: unknown) => setFormError(consultationErrorText(cause)));
  }

  const selectedNode = nodes.find((node) => node.selected);
  const selection: CanvasSelection = useMemo(() => {
    // A team's line exists only in the org chart's drawing.
    const edge =
      graph.edges.find((spec) => spec.id === selectedEdge) ??
      drawing.graph.edges.find(
        (spec) => spec.id === selectedEdge && spec.data.kind === "team",
      );
    if (edge) return { kind: "edge", edge };
    // With nothing else selected the inspector stays with the agent in focus.
    const nodeId =
      selectedNode?.id ?? (focus === null ? undefined : agentNodeId(focus));
    const node = graph.nodes.find((spec) => spec.id === nodeId);
    return node ? { kind: "node", node } : null;
  }, [graph, drawing, selectedEdge, selectedNode?.id, focus]);

  const view: CanvasView = useMemo(
    () => ({
      layout,
      expanded,
      locked: busy,
      toggleExpanded: (nodeId) =>
        setExpanded((current) => {
          const next = new Set(current);
          if (!next.delete(nodeId)) next.add(nodeId);
          return next;
        }),
      add: (column) => {
        setCreated(null);
        setRefusal(null);
        setDialog(
          column === "agents"
            ? { kind: "agent" }
            : column === "channels"
              ? { kind: "bind", prefill: {} }
              : { kind: "system", prefill: {} },
        );
      },
      toggleFold: (side, key) => {
        setFolds((current) => {
          const next = new Set(current[side]);
          if (!next.delete(key)) next.add(key);
          return { ...current, [side]: next };
        });
        fitSoon();
      },
      openSettings: (nodeId) => {
        setRefusal(null);
        setDialog({ kind: "settings", nodeId });
      },
      openPermissions: (slug) => {
        setRefusal(null);
        setDialog({ kind: "permissions", slug });
      },
      testChat,
      busyAgents,
      focus,
      identities: shownIdentities,
      ...(workforce.drafts ? { drafts: workforce.drafts } : {}),
    }),
    // fitSoon only reads the flow instance, and starting the chat is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      layout,
      expanded,
      busy,
      busyAgents,
      focus,
      shownIdentities,
      workforce.drafts,
    ],
  );

  const anyFoldOpen = folds.systems.size > 0 || folds.channels.size > 0;
  const dockReserve =
    docked.length === 0
      ? 0
      : DOCK_GAP + (dockFolded ? DOCK_HEIGHT.folded : DOCK_HEIGHT.open);

  const formFrom = form
    ? form.kind === "new"
      ? form.from
      : form.grant.from
    : null;
  const formSelf = agentList?.find((agent) => agent.slug === formFrom);

  // Drawn once every source has answered or failed: cards do not jump in.
  const settled = [channels, catalog, servers].every(
    (source) => source.data !== undefined || source.error !== undefined,
  );
  const awaitingRuntime =
    agents.error !== undefined &&
    runtimeUnavailableCause(agents.error) !== null;
  const degraded = [
    channels.error !== undefined ? t("source.channels") : null,
    catalog.error !== undefined ? t("source.plugins") : null,
    servers.error !== undefined ? t("source.mcp") : null,
    layout === "org" && triggers.error !== undefined
      ? to("source.triggers")
      : null,
    layout === "org" && routines.error !== undefined
      ? to("source.routines")
      : null,
    layout === "org" &&
    ((identities.data?.failed.length ?? 0) > 0 ||
      identities.error !== undefined)
      ? to("source.identities")
      : null,
    (consultations.data?.failed.length ?? 0) > 0 ||
    consultations.error !== undefined
      ? t("source.consultations")
      : null,
  ].filter((entry): entry is string => entry !== null);

  const count = (type: CanvasNode["type"]) =>
    graph.nodes.filter((node) => node.type === type).length;
  const situation =
    agentList && agents.error === undefined
      ? {
          context: t("situation.count", {
            agents: count("agent"),
            channels: count("channel"),
            systems: count("system"),
            externals: countExternals(graph),
          }),
        }
      : undefined;

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.agents") },
          { label: t("page.title"), href: "/agents/canvas" },
        ]}
        situation={situation}
        description={
          layout === "org" ? to("page.description") : t("page.description")
        }
        actions={
          <>
            <Segmented<CanvasLayout>
              aria-label={to("view.label")}
              value={layout}
              onChange={switchLayout}
              options={[
                { value: "org", label: to("view.org") },
                { value: "columns", label: to("view.connections") },
              ]}
            />
            <Button icon="plus" onClick={() => setWorkforcePrompt(true)}>
              {tw("open.button")}
            </Button>
            {focus !== null && (
              <Button variant="ghost" icon="undo" onClick={clearFocus}>
                {to("button.clear_focus")}
              </Button>
            )}
            {/* The org chart folds nothing: an agent in focus shows all of it. */}
            {layout === "columns" && (
              <Button
                variant="ghost"
                icon={anyFoldOpen ? "chevron-right" : "chevron-down"}
                onClick={() => foldAll(!anyFoldOpen)}
              >
                {t(anyFoldOpen ? "button.collapse_all" : "button.expand_all")}
              </Button>
            )}
            {internalSystems > 0 && layout === "columns" && (
              <Button
                variant="ghost"
                icon={allSystems ? "chevron-right" : "chevron-down"}
                aria-pressed={allSystems}
                onClick={() => {
                  setAllSystems((current) => !current);
                  fitSoon();
                }}
              >
                {t(
                  allSystems
                    ? "button.hide_internal_systems"
                    : "button.show_all_systems",
                  { count: internalSystems },
                )}
              </Button>
            )}
            {layout === "columns" && (
              <Button variant="ghost" icon="undo" onClick={resetLayout}>
                {t("button.reset_layout")}
              </Button>
            )}
            <Button
              variant="ghost"
              icon="refresh"
              disabled={busy}
              onClick={() => void reloadAll()}
            >
              {t("button.reload")}
            </Button>
          </>
        }
      />
      {writeError && <ErrorBlock what={writeError} />}
      {refusal && (
        <InlineNotice
          tone="info"
          title={t(`refusal.${refusal}`)}
          onDismiss={() => setRefusal(null)}
        />
      )}
      {roomNotice && (
        <RoomAccessFeedbackNotice
          {...roomNotice}
          context="line"
          onDismiss={() => setRoomNotice(null)}
        />
      )}
      {created && (
        <InlineNotice
          tone="info"
          title={t(`created.${created.kind}_title`, { name: created.name })}
          onDismiss={() => setCreated(null)}
          actions={
            <TextLink href={created.href} icon="arrow-right">
              {t(`created.${created.kind}_open`)}
            </TextLink>
          }
        >
          {t(`created.${created.kind}_body`)}
        </InlineNotice>
      )}
      {degraded.length > 0 && (
        <InlineNotice tone="warn" title={t("source.degraded_title")}>
          {t("source.degraded_body", { sources: degraded.join(", ") })}
        </InlineNotice>
      )}
      {awaitingRuntime ? (
        <InlineNotice tone="info" title={t("page.awaiting_runtime")} />
      ) : agents.error !== undefined && !agentList ? (
        <ErrorBlock
          title={t("page.load_error")}
          error={agents.error}
          onRetry={() => void reloadAll()}
        />
      ) : !agentList || !settled ? (
        <Skeleton height={520} />
      ) : graph.nodes.length === 0 ? (
        <EmptyState
          message={t("page.empty_heading")}
          hint={t("page.empty_hint")}
          action={
            <Button
              variant="primary"
              icon="plus"
              onClick={() => openDialog({ kind: "agent" })}
            >
              {t("add.agent_button")}
            </Button>
          }
        />
      ) : (
        <div className="grid items-start gap-16 min-[1100px]:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col" style={{ gap: DOCK_GAP }}>
            <CanvasViewContext.Provider value={view}>
              <ActiveEdgesContext.Provider value={activeEdges}>
                <AgentCanvas
                  reserve={dockReserve}
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeDragStop={onNodeDragStop}
                  // Selecting on drag would put the dragged agent in focus
                  // and move the chart under the pointer.
                  selectNodesOnDrag={layout === "columns"}
                  onConnect={onConnect}
                  onPaneClick={clearFocus}
                  onNodeDoubleClick={(_event, node) => {
                    if (
                      node.type === "agent" ||
                      node.type === "channel" ||
                      node.type === "system"
                    ) {
                      view.openSettings(node.id);
                    }
                  }}
                  nodesConnectable={!busy}
                  aria-label={t("page.canvas_label")}
                />
              </ActiveEdgesContext.Provider>
            </CanvasViewContext.Provider>
            <CanvasChatDock
              slugs={docked}
              folded={dockFolded}
              agentName={agentName}
              onFold={() => {
                setDockFolded((value) => !value);
                fitSoon();
              }}
              onClose={closeChat}
              onRunning={setChatting}
            />
          </div>
          {workforce.result ? (
            <WorkforcePlanPanel
              state={workforce}
              names={{
                agent: planAgentName,
                capability: (id) =>
                  catalog.data?.items.find((entry) => entry.id === id)?.name ??
                  id,
                teams: teamsOfAgents(agentList ?? []),
                availability: (slug) => {
                  const agent = agentList?.find((entry) => entry.slug === slug);
                  return agent ? (agent.availability ?? null) : undefined;
                },
              }}
              selected={
                selection?.kind === "node" && selection.node.type === "agent"
                  ? selection.node.data.slug
                  : null
              }
              onConnect={(pluginId, agents) =>
                openDialog({ kind: "connect", pluginId, agents })
              }
            />
          ) : (
            <CanvasInspector
              layout={layout}
              selection={selection}
              activity={{
                count: activity.activities.length,
                available: activity.available,
                turns: activity.turnsAvailable,
              }}
              lookup={{
                graph,
                agents: agentList,
                consultations: consultations.data?.grants ?? [],
                teams: teamList,
                identities: identityMap ?? NO_IDENTITIES,
                catalog: catalog.data?.items ?? [],
              }}
              actions={{
                busy,
                unbind: (channelType, channelKey) =>
                  runConfirmed(() =>
                    clearChannelBinding(channelType, channelKey),
                  ),
                setGrant,
                grantOff: (agentSlug, pluginId) =>
                  runConfirmed(() =>
                    broadReach.guard(agentName(agentSlug), (confirm) =>
                      toggleAgentPlugin(agentSlug, pluginId, false, {
                        confirmBroadReach: confirm,
                      }),
                    ),
                  ),
                editConsultation: (grant) => {
                  setFormError(null);
                  setForm({ kind: "edit", grant });
                },
                revokeConsultation: (from, to) =>
                  deleteConsultationGrant(from, to).then(() =>
                    consultations.reload(),
                  ),
                bind: (prefill) => openDialog({ kind: "bind", prefill }),
                grant: (prefill) => openDialog({ kind: "system", prefill }),
                consult: openConsultation,
                team: (ends) => openDialog({ kind: "team", ...ends }),
                removeFromTeam,
                connect: (pluginId) =>
                  openDialog({ kind: "connect", pluginId }),
              }}
            />
          )}
        </div>
      )}
      {form && formSelf && agentList && (
        <ConsultationGrantForm
          self={formSelf}
          key={form.kind === "edit" ? form.grant.to : form.to}
          targets={
            form.kind === "edit"
              ? agentList.filter((agent) => agent.slug === form.grant.to)
              : grantTargets(agentList, formSelf.slug, [])
          }
          editing={form.kind === "edit" ? form.grant : null}
          initialTo={form.kind === "new" ? form.to : undefined}
          error={formError}
          onSubmit={(to, input) => saveConsultation(formSelf.slug, to, input)}
          onClose={() => setForm(null)}
        />
      )}
      <CanvasDialogHost
        dialog={dialog}
        graph={graph}
        agents={agentList}
        channels={channels.data}
        busy={busy}
        errorText={errorText}
        actions={{
          close: () => setDialog(null),
          open: openDialog,
          reloadAll,
          run,
          runDialog,
          bindRoom,
          setGrant,
          grantPlugin: (agentSlug, pluginId) =>
            broadReach.guard(agentName(agentSlug), (confirm) =>
              toggleAgentPlugin(agentSlug, pluginId, true, {
                confirmBroadReach: confirm,
              }),
            ),
          created: (next) => {
            setCreated(next);
            fitSoon();
          },
          testChat,
          reloadConsultations: () => void consultations.reload(),
          consult: (from, to) => {
            setRefusal(null);
            setFormError(null);
            setForm({ kind: "new", from, to });
          },
          systemChanged: () => {
            void reloadAll();
            // A plan on the canvas reads the instance again: the system's
            // state changed, and a grant that waited may run now.
            const planned = workforce.result?.plan;
            if (planned && workforce.phase !== "applying") {
              void workforce.edit(planned);
            }
          },
        }}
      />
      {workforcePrompt && (
        <WorkforcePromptModal
          thinking={workforce.phase === "thinking"}
          error={
            workforce.error === null
              ? null
              : {
                  what: workforceErrorText(workforce.error),
                  cause: workforce.error,
                }
          }
          onGenerate={(prompt) =>
            void workforce.generate(prompt).then((planned) => {
              if (!planned) return;
              setWorkforcePrompt(false);
              if (layout !== "org") switchLayout("org");
              fitSoon();
            })
          }
          onClose={() => {
            workforce.cancelGenerate();
            setWorkforcePrompt(false);
          }}
        />
      )}
      {broadReach.dialog}
    </Page>
  );
}

/** Agents, the channels that reach them and the systems they reach, as one drawing. */
export function CanvasScreen() {
  return (
    <ReactFlowProvider>
      <CanvasBoard />
    </ReactFlowProvider>
  );
}
