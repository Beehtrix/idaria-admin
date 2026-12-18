"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import {
  Button,
  Code,
  Divider,
  Fact,
  FactGrid,
  Hint,
  Modal,
  Pane,
  Stack,
  Switch,
  TraceRow,
} from "@/components/ui";
import type { CaptureDisclosure, ChatSession } from "@/lib/core/chat-sessions";

import {
  type AgentUsage,
  aggregateAgents,
  collectCalls,
  latestMessageWith,
  previewInput,
} from "./chat-model";
import { Disclosure } from "./disclosure";
import { KgWalkView } from "./kg-walk-view";
import { Payload } from "./payload";
import { planCounts, PlanSteps } from "./plan-steps";

const PREF_EVENT = "idaria:viz-pref";

function subscribePref(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(PREF_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(PREF_EVENT, listener);
  };
}

/** A switch remembered in this browser, in the slots of the former chat. */
function useStoredSwitch(key: string, initial: boolean) {
  const value = useSyncExternalStore(
    subscribePref,
    () => {
      try {
        const stored = window.localStorage.getItem(key);
        return stored === null ? initial : stored === "1";
      } catch {
        return initial;
      }
    },
    () => initial,
  );
  const set = useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* no storage: applies to this render only */
      }
      window.dispatchEvent(new Event(PREF_EVENT));
    },
    [key],
  );
  return [value, set] as const;
}

function AgentCalls({
  usage,
  session,
  onClose,
}: {
  usage: AgentUsage;
  session: ChatSession;
  onClose: () => void;
}) {
  const t = useTranslations("workbench");
  const format = useFormatter();
  const calls = useMemo(
    () => collectCalls(session, usage.toolNames),
    [session, usage.toolNames],
  );
  return (
    <Modal
      open
      width={640}
      onClose={onClose}
      title={usage.agent.label}
      description={t("usage.calls", { count: calls.length })}
      footer={
        <Button variant="ghost" onClick={onClose}>
          {t("button.close")}
        </Button>
      }
    >
      <Pane flush>
        {calls.map(({ tool, messageStartedAt }, index) => {
          const offset =
            tool.startedAt !== undefined
              ? (tool.startedAt - messageStartedAt) / 1000
              : undefined;
          const inner = (tool.subEvents ?? []).filter(
            (event) => event.kind === "iteration",
          ).length;
          return (
            <TraceRow
              key={tool.id}
              name={`${index + 1} ${tool.name}`}
              summary={[
                offset !== undefined
                  ? t("usage.offset", {
                      seconds: format.number(offset, {
                        maximumFractionDigits: 1,
                      }),
                    })
                  : null,
                previewInput(tool.input),
              ]
                .filter(Boolean)
                .join(" · ")}
              status={
                tool.isError
                  ? { tone: "down", label: t("trace.failed") }
                  : { tone: "ok" }
              }
              durationMs={tool.durationMs ?? 0}
            >
              <div className="flex flex-col gap-10 border-b border-b-line bg-surface px-12 py-10">
                <Payload label={t("trace.input")} value={tool.input} />
                {tool.output !== undefined && (
                  <Payload label={t("trace.output")} value={tool.output} />
                )}
                {inner > 0 && (
                  <Hint>{t("usage.iterations", { count: inner })}</Hint>
                )}
              </div>
            </TraceRow>
          );
        })}
      </Pane>
      <Hint>{t("usage.note")}</Hint>
    </Modal>
  );
}

function AgentUsageList({ session }: { session: ChatSession }) {
  const t = useTranslations("workbench");
  const rows = useMemo(() => aggregateAgents(session), [session]);
  const [selected, setSelected] = useState<string | null>(null);
  const usage = rows.find((row) => row.agent.id === selected);
  if (rows.length === 0) {
    return <Hint>{t("usage.empty")}</Hint>;
  }
  return (
    <div className="flex flex-col gap-14">
      {rows.map((row) => (
        <button
          key={row.agent.id}
          type="button"
          onClick={() => setSelected(row.agent.id)}
          className="cursor-pointer border-0 bg-transparent p-0 text-left"
        >
          <Fact label={row.agent.label}>
            {t("usage.calls", { count: row.count })}
          </Fact>
        </button>
      ))}
      {usage && (
        <AgentCalls
          usage={usage}
          session={session}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function CaptureSummary({ capture }: { capture: CaptureDisclosure }) {
  const t = useTranslations("workbench");
  const format = useFormatter();
  const score =
    capture.significance === null
      ? null
      : t("memory_effect.score", {
          score: format.number(capture.significance, {
            maximumFractionDigits: 2,
          }),
        });
  const parts = [
    t(capture.persisted ? "memory_effect.stored" : "memory_effect.dropped"),
    capture.entryType,
    score,
    capture.reasons[0],
  ].filter(Boolean);
  const entities = capture.graphRefs?.entityNodeIds ?? [];
  return (
    <>
      <span className="text-13 leading-[1.45] text-meta">
        {parts.join(" · ")}
      </span>
      <Disclosure label={t("memory_effect.details")}>
        <Stack gap={10}>
          <FactGrid>
            <Fact label={t("memory_effect.visibility")}>
              {capture.visibility ?? t("receipt.none")}
            </Fact>
            <Fact label={t("memory_effect.embedding")}>
              {t(capture.embedded ? "receipt.yes" : "receipt.no")}
            </Fact>
            <Fact label={t("memory_effect.private_blocks")}>
              {capture.privacyBlocksStripped}
            </Fact>
            <Fact label={t("memory_effect.hint_tags")}>
              {capture.hintTagsProcessed}
            </Fact>
          </FactGrid>
          {capture.reasons.slice(1).map((reason) => (
            <Hint key={reason}>{reason}</Hint>
          ))}
          {entities.length > 0 && (
            <Stack gap={4}>
              <span className="text-12 text-meta">
                {t("memory_effect.entities", { count: entities.length })}
              </span>
              {entities.map((id) => (
                <Code key={id} size={11} color="meta">
                  {id}
                </Code>
              ))}
            </Stack>
          )}
        </Stack>
      </Disclosure>
    </>
  );
}

/** Session-wide views on the right. The view of the latest turn wins. */
export function InsightPanel({
  session,
  running,
}: {
  session: ChatSession;
  running: boolean;
}) {
  const t = useTranslations("workbench");
  const [walkOn, setWalkOn] = useStoredSwitch("idaria.kgWalkEnabled", true);
  const [planOn, setPlanOn] = useStoredSwitch("idaria.planDagEnabled", true);
  const walk = latestMessageWith(session.messages, (message) => message.kgWalk);
  const plan = latestMessageWith(session.messages, (message) =>
    message.plan?.steps.length ? message.plan : undefined,
  );
  const capture = latestMessageWith(
    session.messages,
    (message) => message.captureDisclosure,
  );
  const inserted = walk?.nodes.filter((node) => node.inserted).length ?? 0;
  const walkKey = walk ? walk.nodes.map((node) => node.id).join("|") : "";

  return (
    <aside className="flex flex-[0_0_260px] flex-col gap-14 overflow-y-auto border-l border-l-line p-16 max-xl:flex-[1_1_100%] max-xl:border-t max-xl:border-l-0 max-xl:border-t-line">
      <span className="text-13 font-medium text-meta">{t("usage.title")}</span>
      <AgentUsageList session={session} />
      <Divider />
      <Switch
        checked={walkOn}
        onChange={setWalkOn}
        label={t("walk.title")}
        description={
          walk
            ? t("walk.counts", {
                roots: walk.rootIds.length,
                nodes: walk.nodes.length,
                inserted,
              })
            : t("walk.empty")
        }
      />
      {walkOn && walk && <KgWalkView key={walkKey} walk={walk} />}
      <Switch
        checked={planOn}
        onChange={setPlanOn}
        label={t("plan.title")}
        description={
          plan ? t("plan.counts", planCounts(plan)) : t("plan.empty")
        }
      />
      {planOn && plan && (
        <PlanSteps key={plan.planExternalId} plan={plan} running={running} />
      )}
      <Divider />
      <span className="text-13 font-medium text-meta">
        {t("memory_effect.title")}
      </span>
      {capture ? (
        <CaptureSummary capture={capture} />
      ) : (
        <span className="text-13 leading-[1.45] text-meta">
          {t("memory_effect.empty")}
        </span>
      )}
    </aside>
  );
}
