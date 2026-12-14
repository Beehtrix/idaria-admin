"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { InlineNotice } from "@/components/ui";
import {
  ApiError,
  cancelBuilderClarifyingQuestion,
  getBuilderDraft,
  getPreviewStatus,
  getTemplateSlots,
  listBuilderModels,
  listBuilderTemplates,
  patchBuilderSpec,
  resolveBuilderClarifyingQuestion,
} from "@/lib/core/api";
import type { Draft, JsonPatch, SpecBusEvent } from "@/lib/core/builder-types";
import { composeFixPrompt } from "@/lib/core/compose-fix-prompt";
import { useResource } from "@/lib/use-resource";

import {
  ExtendedWorkspace,
  type Section,
  SECTION_STORAGE_KEY,
  SECTIONS,
} from "./extended-workspace";
import { IssueReportCard, type PendingIssueReport } from "./issue-report-card";
import { PipelineBar } from "./pipeline-bar";
import { PublishModal } from "./publish-modal";
import { SettingsModal } from "./settings-modal";
import {
  type AutoFixState,
  type PendingChoice,
  type ShellApi,
  ShellProvider,
  type ViewMode,
} from "./shell-context";
import { SimpleWorkspace } from "./simple-workspace";
import { useBuilderTurn } from "./use-builder-turn";

type ChoiceSelection = { value: string } | { answer: string };
import { usePreviewSecrets } from "./use-preview-secrets";
import { type PreviewBuildEvent, usePreviewTurn } from "./use-preview-turn";
import { type BusStatus, useSpecEvents } from "./use-spec-events";
import {
  type AgentStuck,
  type BuildState,
  type SmokeState,
  type WorkspaceApi,
  WorkspaceProvider,
} from "./workspace-context";
import { WorkspaceHeader } from "./workspace-header";

const MODE_STORAGE_KEY = "builder-view-mode";

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function isSection(value: string | null): value is Section {
  return (SECTIONS as readonly string[]).includes(value ?? "");
}

function buildFromEvent(
  event: Pick<PreviewBuildEvent, "phase" | "buildN" | "reason" | "errors"> & {
    errorCount?: number;
    codegenIssues?: PreviewBuildEvent["codegenIssues"];
  },
): BuildState {
  if (event.phase === "building") {
    return { phase: "building", buildN: event.buildN };
  }
  if (event.phase === "ok") return { phase: "ok", buildN: event.buildN ?? 0 };
  const errors = event.errors ?? [];
  const codegenIssues = event.codegenIssues ?? [];
  return {
    phase: "failed",
    buildN: event.buildN,
    reason: event.reason,
    errorCount: event.errorCount ?? errors.length + codegenIssues.length,
    errors,
    codegenIssues,
  };
}

export function WorkspaceShell({ initialDraft }: { initialDraft: Draft }) {
  const t = useTranslations("builder");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const draftId = initialDraft.id;

  const [draft, setDraft] = useState(initialDraft);
  const [specRevision, setSpecRevision] = useState(0);
  const [build, setBuild] = useState<BuildState>({ phase: "idle" });
  const [smoke, setSmoke] = useState<SmokeState | null>(null);
  const [stuck, setStuck] = useState<AgentStuck | null>(null);
  const [autoFix, setAutoFix] = useState<AutoFixState | null>(null);
  const [choice, setChoice] = useState<PendingChoice | null>(null);
  const [choiceBusy, setChoiceBusy] = useState(false);
  const [issue, setIssue] = useState<PendingIssueReport | null>(null);
  const [busStatus, setBusStatus] = useState<BusStatus>("closed");
  const [mode, setMode] = useState<ViewMode>(() =>
    searchParams.has("section") || readStored(MODE_STORAGE_KEY) === "extended"
      ? "extended"
      : "simple",
  );
  const [switching, setSwitching] = useState(false);
  const [simplePane, setSimplePane] = useState<"builder" | "preview">(
    "builder",
  );
  const [publishOpen, setPublishOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const models = useResource(() => listBuilderModels(), []);
  const templates = useResource(() => listBuilderTemplates(), []);
  const template = draft.spec.template;
  const slots = useResource(
    () => getTemplateSlots(draftId),
    [draftId, template],
  );

  const applyDraft = useCallback((next: Draft) => {
    setDraft(next);
    setSpecRevision((revision) => revision + 1);
  }, []);

  const reloadDraft = useCallback(async () => {
    await getBuilderDraft(draftId)
      .then((envelope) => {
        applyDraft(envelope.draft);
        return envelope;
      })
      .catch(() => undefined);
  }, [applyDraft, draftId]);

  const refetchTimer = useRef<number | null>(null);
  const scheduleRefetch = useCallback(() => {
    if (refetchTimer.current !== null) return;
    refetchTimer.current = window.setTimeout(() => {
      refetchTimer.current = null;
      void reloadDraft();
    }, 250);
  }, [reloadDraft]);

  useEffect(
    () => () => {
      if (refetchTimer.current !== null) {
        window.clearTimeout(refetchTimer.current);
      }
    },
    [],
  );

  const turn = useBuilderTurn({
    draftId,
    model: draft.codegenModel,
    transcript: initialDraft.transcript,
    onSettled: scheduleRefetch,
    onMutation: scheduleRefetch,
  });

  const onPreviewBuild = useCallback((event: PreviewBuildEvent) => {
    setBuild(buildFromEvent(event));
    if (event.phase === "building") setSmoke(null);
  }, []);
  const onRebuilt = useCallback(
    (buildN: number) => setBuild({ phase: "ok", buildN }),
    [],
  );
  const preview = usePreviewTurn({
    draftId,
    transcript: initialDraft.previewTranscript,
    onBuild: onPreviewBuild,
    onRebuilt,
  });
  const secrets = usePreviewSecrets(draftId);

  useEffect(() => {
    void getPreviewStatus(draftId)
      .then((status) => {
        if (status.phase === "ok" && status.buildN !== undefined) {
          setBuild({ phase: "ok", buildN: status.buildN });
        }
        if (status.phase === "failed") {
          setBuild({
            phase: "failed",
            buildN: status.buildN,
            errorCount: 0,
            errors: [],
            codegenIssues: [],
          });
        }
        return status;
      })
      .catch(() => undefined);
  }, [draftId]);

  const onBusEvent = useCallback(
    (event: SpecBusEvent) => {
      switch (event.type) {
        case "build_status":
          setBuild(buildFromEvent(event));
          if (event.phase === "building") setSmoke(null);
          setAutoFix((current) =>
            current?.phase === "triggered" ? null : current,
          );
          return;
        case "auto_fix_status":
          setAutoFix({
            phase: event.phase,
            kind: event.kind,
            buildN: event.buildN,
            identicalCount: event.identicalCount,
          });
          if (event.phase === "stopped_loop") scheduleRefetch();
          return;
        case "agent_stuck":
          setStuck({
            slotKey: event.slotKey,
            attempts: event.attempts,
            lastReason: event.lastReason,
            lastSummary: event.lastSummary,
            lastErrorCount: event.lastErrorCount,
          });
          return;
        case "runtime_smoke_status":
          setSmoke({
            phase: event.phase,
            buildN: event.buildN,
            reason: event.reason,
            activateError: event.activateError,
            results: event.results,
          });
          return;
        case "clarifying_question_required":
          setChoice({
            choiceId: event.choiceId,
            question: event.question,
            options: event.options,
          });
          return;
        case "clarifying_question_resolved":
          setChoice((current) =>
            current?.choiceId === event.choiceId ? null : current,
          );
          return;
        case "issue_report_pending":
          setIssue(event);
          return;
        case "slot_patch":
          setStuck((current) =>
            current?.slotKey === event.slotKey ? null : current,
          );
          scheduleRefetch();
          return;
        default:
          scheduleRefetch();
      }
    },
    [scheduleRefetch],
  );
  useSpecEvents(draftId, onBusEvent, setBusStatus);

  const settleChoice = useCallback(
    async (
      selection: ChoiceSelection | null,
      echo: string | null,
    ): Promise<void> => {
      if (!choice) return;
      const { choiceId } = choice;
      setChoiceBusy(true);
      turn.setFailure(null);
      const ids = { draftId, choiceId };
      await (
        selection === null
          ? cancelBuilderClarifyingQuestion(ids)
          : resolveBuilderClarifyingQuestion({ ...ids, ...selection })
      )
        .then((result) => {
          if (echo !== null) turn.addUserLine(echo);
          setChoice((current) =>
            current?.choiceId === choiceId ? null : current,
          );
          return result;
        })
        .catch((error: unknown) => {
          // The question already ended on the server (answered elsewhere or
          // timed out): nothing left to answer.
          if (error instanceof ApiError && error.status === 404) {
            setChoice((current) =>
              current?.choiceId === choiceId ? null : current,
            );
            return;
          }
          turn.setFailure({ kind: "choice", error });
        })
        .finally(() => setChoiceBusy(false));
    },
    [choice, draftId, turn],
  );

  const answerChoice = useCallback(
    (value: string) => {
      const picked = choice?.options.find((option) => option.value === value);
      return settleChoice({ value }, picked?.label ?? value);
    },
    [choice, settleChoice],
  );
  const answerChoiceText = useCallback(
    (answer: string) => settleChoice({ answer }, answer),
    [settleChoice],
  );
  const dismissChoice = useCallback(
    () => settleChoice(null, null),
    [settleChoice],
  );

  const querySection = searchParams.get("section");
  const section: Section = isSection(querySection)
    ? querySection
    : ((): Section => {
        const stored =
          mode === "extended" ? readStored(SECTION_STORAGE_KEY) : null;
        return isSection(stored) ? stored : "overview";
      })();

  const switchMode = useCallback(
    async (next: ViewMode) => {
      if (next === mode || turn.inflight || preview.inflight) return;
      setSwitching(true);
      await getBuilderDraft(draftId)
        .then((envelope) => {
          applyDraft(envelope.draft);
          turn.adoptTranscript(envelope.draft.transcript);
          return envelope;
        })
        .catch(() => undefined)
        .finally(() => setSwitching(false));
      setMode(next);
      try {
        window.localStorage.setItem(MODE_STORAGE_KEY, next);
      } catch {
        // Private mode: the choice simply is not remembered.
      }
    },
    [applyDraft, draftId, mode, preview.inflight, turn],
  );

  const openSection = useCallback(
    (next: string, params?: Record<string, string>) => {
      setMode("extended");
      const query = new URLSearchParams({ section: next, ...params });
      router.replace(`${pathname}?${query.toString()}`, { scroll: false });
    },
    [pathname, router],
  );

  const showChat = useCallback(() => {
    if (mode === "extended") openSection("chat");
    else setSimplePane("builder");
  }, [mode, openSection]);

  const showPreview = useCallback(() => {
    if (mode === "extended") openSection("preview");
    else setSimplePane("preview");
  }, [mode, openSection]);

  const turnRef = useRef(turn);
  useEffect(() => {
    turnRef.current = turn;
  });

  const sendToBuilder = useCallback<WorkspaceApi["sendToBuilder"]>(
    (prompt, how) => {
      const current = turnRef.current;
      if (how === "send" && !current.inflight) void current.send(prompt);
      else current.setInput(prompt);
      showChat();
    },
    [showChat],
  );

  const patchSpec = useCallback(
    async (patches: JsonPatch[]) => {
      const envelope = await patchBuilderSpec(draftId, patches);
      applyDraft(envelope.draft);
    },
    [applyDraft, draftId],
  );

  const fixBuild = () => {
    if (build.phase !== "failed") return;
    sendToBuilder(
      composeFixPrompt({
        kind: "build_failed",
        buildN: build.buildN,
        reason: build.reason,
        errors: build.errors,
      }),
      "send",
    );
  };

  const fixSmoke = () => {
    if (smoke?.phase !== "failed") return;
    sendToBuilder(
      composeFixPrompt({
        kind: "smoke_failed",
        buildN: smoke.buildN,
        smokeResults: smoke.results,
      }),
      "send",
    );
  };

  const toggleAutoFix = () => {
    const next = !(draft.spec.builder_settings?.auto_fix_enabled ?? false);
    void patchSpec([
      {
        op: "add",
        path: "/builder_settings",
        value: { auto_fix_enabled: next },
      },
    ]).catch(() => undefined);
  };

  const readOnly = draft.status === "archived" || draft.deletedAt !== null;
  const templateSlots = useMemo(() => slots.data?.slots ?? [], [slots.data]);
  const missingSlots = templateSlots.filter(
    (slot) => slot.required && !(slot.key in draft.slots),
  ).length;
  const missingCredentials = draft.spec.setup_fields
    .filter((field) => field.required && !secrets.keys.includes(field.key))
    .map((field) => field.label || field.key);

  const workspace = useMemo<WorkspaceApi>(
    () => ({
      draft,
      readOnly,
      templateSlots,
      build,
      smoke,
      stuck,
      specRevision,
      reloadDraft,
      applyDraft,
      patchSpec,
      sendToBuilder,
    }),
    [
      applyDraft,
      build,
      draft,
      patchSpec,
      readOnly,
      reloadDraft,
      sendToBuilder,
      smoke,
      specRevision,
      stuck,
      templateSlots,
    ],
  );

  const shell: ShellApi = {
    turn,
    preview,
    secrets,
    busStatus,
    models: models.data?.models ?? [],
    choice,
    answerChoice,
    answerChoiceText,
    dismissChoice,
    choiceBusy,
    autoFix,
    dismissAutoFix: () => setAutoFix(null),
    dismissStuck: () => setStuck(null),
    missingCredentials,
    missingSlots,
    fixBuild,
    fixSmoke,
    showChat,
    showPreview,
    mode,
    openSection,
    openSettings: () => setSettingsOpen(true),
  };

  return (
    <WorkspaceProvider value={workspace}>
      <ShellProvider value={shell}>
        <div className="flex flex-col gap-24">
          <WorkspaceHeader
            onModeChange={(next) => void switchMode(next)}
            modeLocked={turn.inflight || preview.inflight || switching}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleAutoFix={toggleAutoFix}
          />
          <PipelineBar onPublish={() => setPublishOpen(true)} />
          {draft.deletedAt !== null && (
            <InlineNotice tone="warn" title={t("workspace.deleted")}>
              {t("workspace.deleted_detail")}
            </InlineNotice>
          )}
          {draft.status === "archived" && (
            <InlineNotice tone="info" title={t("workspace.archived")} />
          )}
          {issue && (
            <IssueReportCard
              draftId={draftId}
              report={issue}
              onResolved={() => setIssue(null)}
            />
          )}
          {mode === "simple" ? (
            <SimpleWorkspace pane={simplePane} />
          ) : (
            <ExtendedWorkspace
              section={section}
              onOpenSettings={() => setSettingsOpen(true)}
              onToggleAutoFix={toggleAutoFix}
            />
          )}
        </div>
        <PublishModal
          open={publishOpen}
          onClose={() => setPublishOpen(false)}
        />
        <SettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          models={models.data?.models ?? []}
          templates={templates.data?.templates ?? []}
          onToggleAutoFix={toggleAutoFix}
        />
      </ShellProvider>
    </WorkspaceProvider>
  );
}
