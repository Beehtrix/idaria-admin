"use client";

import {
  addEdge,
  type Connection,
  type Edge,
  EdgeChangeset,
  NodeChangeset,
  ReactFlowProvider,
} from "@xyflow/react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  BusyNotice,
  Button,
  Code,
  ErrorBlock,
  Field,
  Hint,
  Icon,
  InlineNotice,
  Pane,
  Row,
  Segmented,
  Select,
  Skeleton,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextInput,
  TextLink,
  Th,
} from "@/components/ui";
import {
  type ConductorPreviewResult,
  getConductorWorkflowGraph,
  listConductorWorkflows,
  previewConductorWorkflow,
  publishConductorWorkflow,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { apiCode, codedErrors, type CodedMessage } from "./api";
import { CanvasRunBar } from "./canvas-run-bar";
import { useCodedText } from "./coded-text";
import {
  initialZone,
  scheduleZoneMap,
  type ScheduleZones,
  zoneFieldValue,
  zoneFromField,
} from "./cron";
import {
  type CanvasNode,
  CanvasViewContext,
  EDGE_DEFAULTS,
  type EdgeData,
  FALLBACK_HANDLE,
  type PhaseNode,
  type StepNode,
  TRIGGER_NODE,
  WorkflowCanvas,
} from "./designer-canvas";
import { DesignerInspector } from "./designer-inspector";
import { handoffStart, isUntouchedTemplateCopy } from "./designer-start";
import {
  EMPTY_TRIGGER,
  emptyStep,
  GraphFieldError,
  gridPosition,
  hydrateGraph,
  serializeGraph,
  slugify,
  slugifyLive,
  type StepDraft,
  type StepKind,
  takeHandoff,
  type TriggerDraft,
  type TriggerKind,
} from "./graph";
import { IncidentNotice } from "./incident-notice";
import { BAND_PREFIX, phaseBandNodes } from "./phase-bands";
import { type LayoutEdge, phaseLayout } from "./phase-layout";
import { type PublishedWorkflow, PublishState } from "./publish-state";
import { readPhases, readStepDisplay } from "./run-model";
import { LiveRun } from "./run-panel";
import { RunTrace } from "./run-trace";
import { ScheduleBuilder } from "./schedule-builder";
import { ScheduleZoneField } from "./schedule-zone-field";
import { useCanvasRun } from "./use-canvas-run";
import { useCatalogs } from "./use-catalogs";
import { useClickGuard } from "./use-click-guard";
import { useRunPoll } from "./use-run-poll";
import { useWorkflowIncident } from "./use-workflow-incident";
import { hasPassProblems, REFUSED_TRIGGER_KINDS } from "./workflow-trigger";
import { WorkflowTriggerFields } from "./workflow-trigger-fields";

const TRIGGER_POSITION = { x: 20, y: 20 };

const triggerNode = (position = TRIGGER_POSITION): CanvasNode => ({
  id: TRIGGER_NODE,
  type: "trigger",
  position,
  data: {},
  deletable: false,
  draggable: false,
  selectable: false,
});

const isStep = (node: CanvasNode): node is StepNode => node.type === "step";

type Hydrated = NonNullable<ReturnType<typeof hydrateGraph>>;

/** True when the saved graph places its steps itself. */
function hasAuthoredPositions(graph: unknown): boolean {
  const steps = (graph as { steps?: unknown } | null)?.steps;
  return (
    Array.isArray(steps) &&
    steps.some(
      (step) =>
        typeof step === "object" &&
        step !== null &&
        typeof (step as { position?: unknown }).position === "object",
    )
  );
}

/** ADR 0417 — one band per phase, the trigger above. */
function arrangeByPhase(
  nodes: readonly CanvasNode[],
  edges: readonly LayoutEdge[],
  extra: unknown,
  locale: string,
) {
  const phases = readPhases(extra, locale);
  const steps = nodes.filter(isStep);
  const layout = phaseLayout(
    steps.map((step) => ({
      id: step.id,
      phase: readStepDisplay(step.data.raw, locale).phase,
    })),
    phases,
    edges,
  );
  return nodes.map((node) =>
    node.id === TRIGGER_NODE
      ? { ...node, position: layout.trigger }
      : { ...node, position: layout.steps.get(node.id) ?? node.position },
  );
}

function toNodes(
  graph: Hydrated,
  authored: boolean,
  locale: string,
): CanvasNode[] {
  const nodes: CanvasNode[] = [
    triggerNode(),
    ...graph.steps.map((step): StepNode => ({
      id: step.id,
      type: "step",
      position: step.position,
      data: step.data,
    })),
  ];
  return !authored && readPhases(graph.extra, locale).length > 0
    ? arrangeByPhase(nodes, graph.edges, graph.extra, locale)
    : nodes;
}

/** `runId` opens that run over the canvas (links between chained runs). */
export function DesignerScreen({ id, runId }: { id: string; runId?: string }) {
  return (
    <ReactFlowProvider>
      <Designer id={id} runId={runId} />
    </ReactFlowProvider>
  );
}

function Designer({ id, runId }: { id: string; runId?: string }) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const router = useRouter();
  const catalogs = useCatalogs();
  const guard = useClickGuard();
  const isNew = id === "new";

  const [nodes, setNodes] = useState<CanvasNode[]>([triggerNode()]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [trigger, setTrigger] = useState<TriggerDraft>(EMPTY_TRIGGER);
  const [extra, setExtra] = useState<Record<string, unknown>>({});
  const [runDetail, setRunDetail] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);
  // Null while the stored zones are unknown: a handoff, or an older kernel.
  const [zones, setZones] = useState<ScheduleZones | null>(isNew ? {} : null);
  const [version, setVersion] = useState<number | null>(null);
  const [selection, setSelection] = useState<{
    node?: string;
    edge?: string;
  }>({});
  const [loadFailure, setLoadFailure] = useState<unknown>(undefined);
  const [loaded, setLoaded] = useState(isNew);
  const [showLoad, setShowLoad] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveFailure, setSaveFailure] = useState<unknown>(undefined);
  const [fieldFailure, setFieldFailure] = useState<string | null>(null);
  const [validation, setValidation] = useState<CodedMessage[]>([]);
  const [warnings, setWarnings] = useState<CodedMessage[]>([]);
  const [published, setPublished] = useState(false);
  const [publishedWorkflow, setPublishedWorkflow] =
    useState<PublishedWorkflow | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<ConductorPreviewResult | null>(null);
  const [previewFailure, setPreviewFailure] = useState<unknown>(undefined);

  const slugEdited = useRef(false);
  // A new workflow stays off until the administrator enables it (PublishState);
  // only a template instantiation may ask to enable it right away.
  const publishEnable = useRef(false);
  const nextId = useRef(0);
  const live = useRunPoll();
  const workflows = useResource(() => listConductorWorkflows(), []);

  const adopt = useCallback(
    (graph: Hydrated, authored: boolean, known: ScheduleZones | null) => {
      setNodes(toNodes(graph, authored, locale));
      setExtra(graph.extra);
      setEdges(
        graph.edges.map((edge) => ({
          ...EDGE_DEFAULTS,
          id: edge.id,
          source: edge.source,
          target: edge.target,
          data: { guard: edge.guard, extra: edge.extra },
        })),
      );
      setTrigger({
        ...graph.trigger,
        timezone: initialZone(
          graph.trigger.timezone,
          graph.trigger.cron,
          known,
        ),
      });
      nextId.current = Math.max(nextId.current, graph.nextId);
      setSelection({});
    },
    [locale],
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (isNew) {
        const handoff = takeHandoff();
        const graph = handoff ? hydrateGraph(handoff.graph) : null;
        if (!handoff || !graph) return;
        const start = await handoffStart(handoff);
        if (cancelled) return;
        publishEnable.current = start.enable;
        setZones(start.zones);
        if (handoff.slug !== undefined) {
          slugEdited.current = true;
          setSlug(handoff.slug);
        }
        if (handoff.name !== undefined) setName(handoff.name);
        adopt(graph, hasAuthoredPositions(handoff.graph), start.zones);
        return;
      }
      await getConductorWorkflowGraph(id)
        .then(({ workflow, graph, schedules }) => {
          if (cancelled) return workflow;
          const known = schedules ? scheduleZoneMap(schedules) : null;
          setZones(known);
          const hydrated = hydrateGraph(graph);
          slugEdited.current = true;
          setSlug(workflow.slug);
          setName(workflow.name);
          setPublishedSlug(workflow.slug);
          if (hydrated) {
            adopt(
              hydrated,
              hasAuthoredPositions(graph) && !isUntouchedTemplateCopy(workflow),
              known,
            );
          }
          setLoaded(true);
          return workflow;
        })
        .catch((error: unknown) => {
          if (!cancelled) setLoadFailure(error);
        });
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [adopt, id, isNew]);

  const stepNodes = useMemo(() => nodes.filter(isStep), [nodes]);
  const phases = useMemo(() => readPhases(extra, locale), [extra, locale]);
  const stepRefs = useMemo(
    () =>
      stepNodes.map((step) => ({
        stepId: step.data.stepId,
        phase: readStepDisplay(step.data.raw, locale).phase,
      })),
    [locale, stepNodes],
  );
  const canvasRun = useCanvasRun(publishedSlug, stepRefs, phases, locale);
  // A link to a run (from its source or follow-up) lays it over the canvas.
  const [linkedRun, setLinkedRun] = useState<string | undefined>(undefined);
  if (runId && runId !== linkedRun) {
    setLinkedRun(runId);
    canvasRun.setChoice(runId);
    setRunDetail(true);
  }
  const serverName = useCallback(
    (serverId: string) => catalogs.serverNames[serverId],
    [catalogs.serverNames],
  );
  const incidentSteps = useMemo(
    () =>
      stepNodes.map((step) => ({
        stepId: step.data.stepId,
        label: readStepDisplay(step.data.raw, locale).label ?? step.data.stepId,
        actionId: step.data.kind === "action" ? step.data.actionId : undefined,
      })),
    [locale, stepNodes],
  );
  const incidentEdges = useMemo(
    () =>
      edges.map((edge) => {
        const source = stepNodes.find((step) => step.id === edge.source);
        const target = stepNodes.find((step) => step.id === edge.target);
        return {
          source: source?.data.stepId ?? edge.source,
          target: target?.data.stepId ?? edge.target,
        };
      }),
    [edges, stepNodes],
  );
  const incident = useWorkflowIncident(
    publishedSlug,
    incidentSteps,
    serverName,
    incidentEdges,
  );
  const graphInfo = useMemo(
    () => ({
      phases,
      steps: stepNodes.map((step) => ({
        stepId: step.data.stepId,
        ...readStepDisplay(step.data.raw, locale),
      })),
    }),
    [locale, phases, stepNodes],
  );

  const bandNodes = useMemo(
    (): PhaseNode[] =>
      phaseBandNodes({
        steps: stepNodes.map((step) => ({
          id: step.id,
          phase: readStepDisplay(step.data.raw, locale).phase,
          position: step.position,
        })),
        trigger:
          nodes.find((node) => node.id === TRIGGER_NODE)?.position ?? null,
        phases,
        labels: {
          trigger: {
            label: t("canvas.band_trigger"),
            description: t("canvas.band_trigger_hint"),
          },
          unphased: t("canvas.band_unphased"),
        },
        phaseStates: canvasRun.overlay ? canvasRun.phaseStates : undefined,
      }),
    [
      canvasRun.overlay,
      canvasRun.phaseStates,
      locale,
      nodes,
      phases,
      stepNodes,
      t,
    ],
  );

  const canvasHeight = useMemo(() => {
    if (bandNodes.length === 0) return undefined;
    const top = Math.min(...bandNodes.map((band) => band.position.y));
    const bottom = Math.max(
      ...bandNodes.map((band) => band.position.y + band.data.height),
    );
    return Math.min(Math.max(bottom - top + 48, 560), 2400);
  }, [bandNodes]);

  const shownNodes = useMemo(
    () => [...bandNodes, ...nodes],
    [bandNodes, nodes],
  );

  const liveStatus = live.result?.run.status;
  const reloadCanvasRun = canvasRun.reload;
  useEffect(() => {
    if (liveStatus && liveStatus !== "running") reloadCanvasRun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveStatus]);

  const edgeDrafts = useMemo(
    () =>
      edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        guard: (edge.data as EdgeData | undefined)?.guard ?? "",
        extra: (edge.data as EdgeData | undefined)?.extra,
      })),
    [edges],
  );

  const shownEdges = useMemo(() => {
    const entry = stepNodes.find((step) => step.data.isEntry) ?? stepNodes[0];
    const withLabels = edges.map((edge) => {
      const source = stepNodes.find((step) => step.id === edge.source);
      const isFallback = source?.data.fallbackTransitionId === edge.id;
      const data = edge.data as EdgeData | undefined;
      return {
        ...edge,
        sourceHandle: isFallback ? FALLBACK_HANDLE : undefined,
        selected: selection.edge === edge.id,
        data: {
          guard: data?.guard ?? "",
          extra: data?.extra,
          fallback: !isFallback
            ? undefined
            : source?.data.human.deadline
              ? t("designer.fallback_deadline")
              : t("designer.fallback_short"),
        },
      };
    });
    if (!entry) return withLabels;
    return [
      {
        ...EDGE_DEFAULTS,
        id: "__entry",
        source: TRIGGER_NODE,
        target: entry.id,
        selectable: false,
        data: { guard: "" },
      },
      ...withLabels,
    ];
  }, [edges, selection.edge, stepNodes, t]);

  const onNodesChange = useCallback((changes: NodeChangeset<CanvasNode>) => {
    const own = new NodeChangeset<CanvasNode>(
      changes
        .toArray()
        .filter(
          (change) =>
            !("id" in change) || !String(change.id).startsWith(BAND_PREFIX),
        ),
    );
    setNodes((current) => own.applyTo(current));
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChangeset) => {
    const kept = new EdgeChangeset(
      changes
        .toArray()
        .filter((change) => change.type === "add" || change.id !== "__entry"),
    );
    setEdges((current) => kept.applyTo(current));
  }, []);

  const onConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target) return;
    nextId.current += 1;
    const edgeId = `t-${nextId.current}`;
    setEdges((current) =>
      addEdge(
        { ...connection, ...EDGE_DEFAULTS, id: edgeId, data: { guard: "" } },
        current,
      ),
    );
  }, []);

  const addStep = (kind: StepKind) => {
    if (!guard()) return;
    nextId.current += 1;
    const n = nextId.current;
    setNodes((current) => {
      const steps = current.filter(isStep);
      const step: StepNode = {
        id: `node-${n}`,
        type: "step",
        position: gridPosition(steps.length),
        data: { ...emptyStep(kind, n), isEntry: steps.length === 0 },
      };
      return [...current, step];
    });
  };

  const patchStep = useCallback((nodeId: string, patch: Partial<StepDraft>) => {
    setNodes((current) =>
      current.map((node) =>
        node.id === nodeId && isStep(node)
          ? { ...node, data: { ...node.data, ...patch } }
          : node,
      ),
    );
  }, []);

  const setEntry = useCallback((nodeId: string) => {
    setNodes((current) =>
      current.map((node) =>
        isStep(node)
          ? { ...node, data: { ...node.data, isEntry: node.id === nodeId } }
          : node,
      ),
    );
  }, []);

  const deleteSelection = () => {
    const { node, edge } = selection;
    if (node) {
      setNodes((current) => current.filter((item) => item.id !== node));
      setEdges((current) =>
        current.filter((item) => item.source !== node && item.target !== node),
      );
    }
    if (edge) {
      setEdges((current) => current.filter((item) => item.id !== edge));
      setNodes((current) =>
        current.map((item) =>
          isStep(item) && item.data.fallbackTransitionId === edge
            ? { ...item, data: { ...item.data, fallbackTransitionId: "" } }
            : item,
        ),
      );
    }
    setSelection({});
  };

  const buildGraph = () =>
    serializeGraph(
      stepNodes.map((step) => ({
        id: step.id,
        position: step.position,
        data: step.data,
      })),
      edgeDrafts,
      trigger,
      extra,
    );

  const save = async () => {
    if (!guard()) return;
    setSaveFailure(undefined);
    setFieldFailure(null);
    setValidation([]);
    setWarnings([]);
    setPublished(false);
    setPublishedWorkflow(null);
    const graph = (() => {
      // serializeGraph signals a broken JSON field by throwing.
      try {
        return buildGraph();
      } catch (error) {
        setFieldFailure(
          error instanceof GraphFieldError ? error.field : String(error),
        );
        return null;
      }
    })();
    if (graph === null) return;
    setSaving(true);
    await publishConductorWorkflow({
      slug,
      name,
      graph,
      enable: publishEnable.current,
    })
      .then((result) => {
        setPublished(true);
        setPublishedSlug(result.workflow.slug);
        setPublishedWorkflow({
          slug: result.workflow.slug,
          status: result.workflow.status,
        });
        setVersion(result.version.version);
        setWarnings(
          (result.warnings ?? []).map(({ code, message }) => ({
            code,
            message,
          })),
        );
        // Keeps warnings on screen; a route change would remount the designer.
        if (isNew) {
          window.history.replaceState(
            null,
            "",
            `/flows/workflows/${result.workflow.slug}`,
          );
        }
        return result;
      })
      .catch((error: unknown) => {
        const list = codedErrors(error);
        if (list.length > 0) setValidation(list);
        else setSaveFailure(error);
      });
    setSaving(false);
  };

  const runPreview = async () => {
    if (!publishedSlug || !guard()) return;
    setPreviewing(true);
    setPreview(null);
    setPreviewFailure(undefined);
    await previewConductorWorkflow(publishedSlug, {})
      .then((result) => {
        setPreview(result);
        return result;
      })
      .catch((error: unknown) => setPreviewFailure(error));
    setPreviewing(false);
  };

  const selectedStep =
    stepNodes.find((step) => step.id === selection.node) ?? null;
  const selectedEdge =
    edgeDrafts.find((edge) => edge.id === selection.edge) ?? null;

  const canvasView = useMemo(
    () => ({
      triggerKind: trigger.foreignKind ?? trigger.kind,
      triggerValue:
        trigger.kind === "event" || trigger.kind === "webhook"
          ? trigger.eventId
          : trigger.kind === "workflow"
            ? trigger.workflow.sources.join(", ")
            : trigger.kind === "cron"
              ? trigger.cron
              : "",
      agentName: (agentSlug: string) =>
        catalogs.agents.find((agent) => agent.slug === agentSlug)?.name,
      groupName: (key: string) =>
        catalogs.groups.find((group) => group.key === key)?.label,
      serverName,
      overlay: canvasRun.overlay,
    }),
    [catalogs.agents, catalogs.groups, canvasRun.overlay, serverName, trigger],
  );

  if (loadFailure !== undefined) {
    return (
      <Stack gap={16}>
        <TextLink href="/flows/workflows">{t("title")}</TextLink>
        <ErrorBlock
          title={t("designer.load_error")}
          error={loadFailure}
          what={
            apiCode(loadFailure) === "conductor.not_found"
              ? t("designer.not_found")
              : undefined
          }
          action={{ label: t("title"), href: "/flows/workflows" }}
        />
      </Stack>
    );
  }

  const slugReserved = slug.startsWith("eph-");
  const busy = saving || live.runningSlug !== null;
  const passBlocked =
    trigger.kind === "workflow" &&
    !trigger.foreignKind &&
    hasPassProblems(trigger.workflow.pass);
  const canPublish =
    slug.length > 0 && name.trim().length > 0 && !slugReserved && !passBlocked;
  const headerMeta = [
    slug,
    version !== null ? t("designer.version", { version }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="-mx-12 -mt-8 -mb-16 flex flex-col gap-24 min-[820px]:-mt-22 min-[820px]:-mr-30 min-[820px]:-mb-54 min-[820px]:-ml-12">
      <header className="flex flex-wrap items-center gap-14">
        <TextLink href="/flows/workflows">
          <span className="inline-flex items-center gap-6 font-normal text-meta">
            <Icon name="chevron-left" size={13} />
            {t("title")}
          </span>
        </TextLink>
        <span className="text-22 font-light text-ink">
          {name || t("designer.new_title")}
        </span>
        {headerMeta && (
          <Code size={12} color="meta">
            {headerMeta}
          </Code>
        )}
        <span className="flex-1" />
        <Button
          icon="play"
          disabled={!publishedSlug || busy}
          onClick={() => {
            if (publishedSlug && guard()) void live.run(publishedSlug);
          }}
        >
          {live.runningSlug ? t("workflow.running") : t("workflow.run")}
        </Button>
        <Button
          icon="play"
          loading={previewing}
          disabled={!publishedSlug || previewing}
          onClick={() => void runPreview()}
        >
          {t("designer.preview")}
        </Button>
        <Button
          variant="primary"
          loading={saving}
          disabled={!canPublish || saving}
          onClick={() => void save()}
        >
          {t("designer.publish")}
        </Button>
      </header>
      {fieldFailure && (
        <ErrorBlock
          what={t("designer.json_field", { field: fieldFailure })}
          todo={t("designer.json_field_todo")}
        />
      )}
      {saveFailure !== undefined && (
        <ErrorBlock
          error={saveFailure}
          what={
            apiCode(saveFailure) === "conductor.slug_exists"
              ? t("designer.slug_exists")
              : undefined
          }
        />
      )}
      {Boolean(incident.error) && !incident.incident && (
        <ErrorBlock
          what={t("incident.load_failed")}
          error={incident.error}
          onRetry={incident.reload}
        />
      )}
      {incident.incident && (
        <IncidentNotice
          key={incident.incident.id}
          incident={incident.incident}
          service={incident.service}
          notRun={incident.notRun}
          onOpenRun={() => {
            if (!incident.incident?.lastRunId) return;
            canvasRun.setChoice(incident.incident.lastRunId);
            setRunDetail(true);
          }}
          onAcknowledged={incident.acknowledged}
        />
      )}
      {previewing && <BusyNotice label={t("designer.preview_running")} />}
      {(live.result || live.error !== undefined || live.runningSlug) && (
        <LiveRun
          title={t("run.last")}
          result={live.result}
          slug={publishedSlug}
          graphInfo={graphInfo}
          running={live.runningSlug !== null}
          error={live.error}
          onChanged={() => void live.refresh()}
          onClose={live.clear}
        />
      )}
      {previewFailure !== undefined && (
        <ErrorBlock
          error={previewFailure}
          what={
            apiCode(previewFailure) === "conductor.not_published"
              ? t("run.error_not_published")
              : undefined
          }
        />
      )}
      {preview && (
        <PreviewResult result={preview} onClose={() => setPreview(null)} />
      )}
      {!loaded ? (
        <Skeleton height={560} />
      ) : (
        <div className="grid items-start gap-16 min-[1100px]:grid-cols-[260px_minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-16">
            <Pane title={t("designer.workflow_title")} pad={16} gap={16}>
              <Stack>
                <Field label={t("designer.name")}>
                  <TextInput
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (!slugEdited.current) {
                        setSlug(slugify(event.target.value));
                      }
                    }}
                  />
                </Field>
                <Field
                  label={t("designer.slug")}
                  hint={t("designer.slug_hint")}
                  error={slugReserved ? t("designer.slug_reserved") : undefined}
                >
                  <TextInput
                    mono
                    value={slug}
                    onChange={(event) => {
                      slugEdited.current = true;
                      setSlug(slugifyLive(event.target.value));
                    }}
                  />
                </Field>
                <TriggerFields
                  trigger={trigger}
                  events={catalogs.events}
                  zones={zones}
                  workflows={workflows.data?.workflows}
                  ownSlug={slug}
                  onChange={setTrigger}
                />
                {showLoad ? (
                  <Field label={t("designer.load_label")}>
                    <Select
                      searchable
                      placeholder={t("designer.load_pick")}
                      onChange={(target: string) => {
                        router.push(`/flows/workflows/${target}`);
                      }}
                      options={(workflows.data?.workflows ?? []).map(
                        (workflow) => ({
                          value: workflow.slug,
                          label: workflow.name,
                        }),
                      )}
                    />
                  </Field>
                ) : (
                  <TextLink onClick={() => setShowLoad(true)}>
                    {t("designer.load")}
                  </TextLink>
                )}
              </Stack>
            </Pane>
            <Pane title={t("designer.validation")} pad={16} gap={10}>
              <Validation
                errors={validation}
                warnings={warnings}
                published={published}
              />
              {publishedWorkflow && (
                <PublishState
                  workflow={publishedWorkflow}
                  onEnabled={() => {
                    setPublishedWorkflow({
                      ...publishedWorkflow,
                      status: "enabled",
                    });
                    void workflows.reload();
                  }}
                />
              )}
            </Pane>
          </div>
          <div className="flex min-w-0 flex-col gap-10">
            <Row gap={6}>
              {(["agent", "action", "human"] as const).map((kind) => (
                <Button
                  key={kind}
                  size={32}
                  variant="ghost"
                  icon="plus"
                  onClick={() => addStep(kind)}
                >
                  {t(`designer.add_${kind}`)}
                </Button>
              ))}
              {phases.length > 0 && (
                <Button
                  size={32}
                  variant="ghost"
                  icon="route"
                  onClick={() =>
                    setNodes((current) =>
                      arrangeByPhase(current, edges, extra, locale),
                    )
                  }
                >
                  {t("canvas.arrange")}
                </Button>
              )}
              <span className="flex-1" />
              <Hint>{t("designer.gaps")}</Hint>
            </Row>
            {publishedSlug && (
              <CanvasRunBar
                canvasRun={canvasRun}
                detailOpen={runDetail}
                onToggleDetail={() => setRunDetail(!runDetail)}
              />
            )}
            <CanvasViewContext.Provider value={canvasView}>
              <WorkflowCanvas
                nodes={shownNodes}
                // ADR 0417 — a phased graph shows whole at full size: the
                // canvas grows with its bands, the page scrolls.
                height={canvasHeight}
                fitView={phases.length > 0}
                fitViewOptions={{ padding: 0.04, maxZoom: 1 }}
                edges={shownEdges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_event, node) => {
                  if (node.type === "step") setSelection({ node: node.id });
                }}
                onEdgeClick={(_event, edge) => {
                  if (edge.id !== "__entry") setSelection({ edge: edge.id });
                }}
                onPaneClick={() => setSelection({})}
              />
            </CanvasViewContext.Provider>
          </div>
          <DesignerInspector
            step={selectedStep}
            edge={selectedEdge}
            edges={edgeDrafts}
            nodes={nodes}
            catalogs={catalogs}
            onPatch={patchStep}
            onRename={(nodeId, stepId) => patchStep(nodeId, { stepId })}
            onEntry={setEntry}
            onGuard={(edgeId, value) =>
              setEdges((current) =>
                current.map((edge) =>
                  edge.id === edgeId
                    ? {
                        ...edge,
                        data: {
                          ...(edge.data as EdgeData | undefined),
                          guard: value,
                        },
                      }
                    : edge,
                ),
              )
            }
            onDelete={deleteSelection}
          />
        </div>
      )}
      {runDetail && canvasRun.result && publishedSlug && (
        <Pane
          title={t("canvas.run_detail_title")}
          pad={16}
          gap={12}
          actions={
            <Button
              size={32}
              variant="ghost"
              onClick={() => setRunDetail(false)}
            >
              {t("button.close")}
            </Button>
          }
        >
          <RunTrace
            result={canvasRun.result}
            slug={publishedSlug}
            graphInfo={graphInfo}
            onChanged={canvasRun.reload}
          />
        </Pane>
      )}
    </div>
  );
}

function TriggerFields({
  trigger,
  events,
  zones,
  workflows,
  ownSlug,
  onChange,
}: {
  trigger: TriggerDraft;
  events: readonly string[];
  zones: ScheduleZones | null;
  workflows: readonly { slug: string; name: string }[] | undefined;
  ownSlug: string;
  onChange: (trigger: TriggerDraft) => void;
}) {
  const t = useTranslations("workflows");
  const eventList = "designer-event-list";
  // ADR 0435 — `channel` and `agent` never start a run and a new version
  // refuses them; the administrator replaces them here instead of keeping them.
  const refused =
    trigger.foreignKind !== null &&
    REFUSED_TRIGGER_KINDS.includes(trigger.foreignKind);
  if (trigger.foreignKind && !refused) {
    return (
      <Stack gap={8}>
        <span className="text-13 font-medium text-meta">
          {t("designer.trigger_label")}
        </span>
        <Code size={13} color="text">
          {trigger.foreignKind}
        </Code>
        <Hint>{t("designer.trigger_foreign")}</Hint>
      </Stack>
    );
  }
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-meta">
        {t("designer.trigger_label")}
      </span>
      {refused && (
        <InlineNotice tone="warn" title={t("designer.trigger_refused_title")}>
          {t(
            trigger.foreignKind === "channel"
              ? "designer.trigger_refused_channel"
              : "designer.trigger_refused_agent",
          )}
        </InlineNotice>
      )}
      <Segmented<TriggerKind | "">
        aria-label={t("designer.trigger_label")}
        value={refused ? "" : trigger.kind}
        onChange={(kind) => {
          if (!kind) return;
          onChange(
            refused
              ? { ...trigger, kind, foreignKind: null, raw: null }
              : { ...trigger, kind },
          );
        }}
        options={[
          { value: "manual", label: t("trigger.manual_title") },
          { value: "event", label: t("trigger.event_title") },
          { value: "cron", label: t("trigger.cron_title") },
          { value: "webhook", label: t("trigger.webhook_title") },
          { value: "workflow", label: t("trigger.workflow_title") },
        ]}
      />
      {!refused && trigger.kind === "workflow" && (
        <WorkflowTriggerFields
          value={trigger.workflow}
          workflows={workflows}
          ownSlug={ownSlug}
          onChange={(workflow) => onChange({ ...trigger, workflow })}
        />
      )}
      <datalist id={eventList}>
        {events.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>
      {!refused && (trigger.kind === "event" || trigger.kind === "webhook") && (
        <Field
          hint={
            events.length > 0
              ? t("designer.events_declared", { count: events.length })
              : t("designer.events_none")
          }
        >
          <TextInput
            mono
            list={eventList}
            aria-label={t("designer.event_id")}
            placeholder="github.pull_request.merged"
            value={trigger.eventId}
            trailing={
              <Icon name="chevron-down" size={14} className="text-meta" />
            }
            onChange={(event) =>
              onChange({ ...trigger, eventId: event.target.value })
            }
          />
        </Field>
      )}
      {!refused && trigger.kind === "cron" && (
        <Stack gap={8}>
          <ScheduleBuilder
            value={trigger.cron}
            onChange={(cron) => onChange({ ...trigger, cron })}
          />
          <ScheduleZoneField
            value={zoneFieldValue(trigger.timezone, zones, trigger.cron)}
            onChange={(value) =>
              onChange({ ...trigger, timezone: zoneFromField(value) })
            }
          />
          <Hint>{t("designer.schedule_missed")}</Hint>
        </Stack>
      )}
    </Stack>
  );
}

function Validation({
  errors,
  warnings,
  published,
}: {
  errors: readonly CodedMessage[];
  warnings: readonly CodedMessage[];
  published: boolean;
}) {
  const t = useTranslations("workflows");
  const codedText = useCodedText();
  return (
    <Stack>
      <Row gap={12}>
        {errors.length > 0 ? (
          <Status tone="down">{t("designer.invalid")}</Status>
        ) : warnings.length > 0 ? (
          <Status tone="warn">{t("designer.valid_warnings")}</Status>
        ) : published ? (
          <Status tone="ok">{t("designer.valid")}</Status>
        ) : (
          <Status tone="rest">{t("designer.unchecked")}</Status>
        )}
        <Hint>{t("designer.server_checks")}</Hint>
      </Row>
      {[...errors, ...warnings].map((item) => (
        <Row key={`${item.code}-${item.message}`} gap={10}>
          <Status tone={errors.includes(item) ? "down" : "warn"}>
            {t(errors.includes(item) ? "designer.error" : "designer.warning")}
          </Status>
          <Code size={13} color="text">
            {item.code}
          </Code>
          <Hint>{codedText(item)}</Hint>
        </Row>
      ))}
    </Stack>
  );
}

function PreviewResult({
  result,
  onClose,
}: {
  result: ConductorPreviewResult;
  onClose: () => void;
}) {
  const t = useTranslations("workflows");
  return (
    <Pane
      title={t("designer.preview_title")}
      description={t("designer.preview_hint")}
      actions={
        <Button size={32} variant="ghost" onClick={onClose}>
          {t("button.close")}
        </Button>
      }
    >
      <Stack>
        <Row gap={12}>
          <Status tone={result.status === "completed" ? "ok" : "neutral"}>
            {result.status}
          </Status>
        </Row>
        <TableScroll>
          <Table rowHeight={44}>
            <thead>
              <tr>
                <Th>{t("run.col_step")}</Th>
                <Th>{t("run.col_actor")}</Th>
                <Th>{t("run.col_postcondition")}</Th>
                <Th>{t("run.col_transition")}</Th>
              </tr>
            </thead>
            <tbody>
              {result.steps.map((step, index) => (
                <tr key={`${step.stepId}-${index}`}>
                  <Td strong>
                    <code className="font-mono text-13 text-ink">
                      {step.stepId}
                    </code>
                  </Td>
                  <Td>{step.actor}</Td>
                  <Td>{step.postcondition}</Td>
                  <Td>
                    <code className="font-mono text-13 text-text">
                      {step.transition ?? "–"}
                    </code>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Stack>
    </Pane>
  );
}
