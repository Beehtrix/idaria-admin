"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useRef } from "react";

import {
  AgentDot,
  Button,
  formatClock,
  Hint,
  Mono,
  Pane,
  Row,
  Spacer,
  Stack,
  Status,
  useNow,
} from "@/components/ui";
import { useStickToBottom } from "@/lib/core/use-stick-to-bottom";

import {
  AgentVoice,
  ChoiceCard,
  Composer,
  FailureNotice,
  UserBubble,
} from "./chat-parts";
import { useShell } from "./shell-context";
import { ChatSurface } from "./simple-chat";
import { ToolCallRow } from "./tool-call-row";
import type { BuilderChatItem, ToolItem } from "./use-builder-turn";
import { useWorkspace } from "./workspace-context";

const STUCK_AFTER_MS = 30_000;

type Group =
  | { kind: "tools"; key: string; tools: ToolItem[] }
  | { kind: "item"; item: Exclude<BuilderChatItem, ToolItem> };

function group(items: readonly BuilderChatItem[]): Group[] {
  const groups: Group[] = [];
  for (const item of items) {
    if (item.kind === "tool") {
      if (item.toolId === "ask_user_choice") continue;
      const last = groups.at(-1);
      if (last?.kind === "tools") last.tools.push(item);
      else groups.push({ kind: "tools", key: item.key, tools: [item] });
    } else {
      groups.push({ kind: "item", item });
    }
  }
  return groups;
}

function Telemetry() {
  const t = useTranslations("builder");
  const format = useFormatter();
  const { draft } = useWorkspace();
  const { turn, choice } = useShell();
  const now = useNow(1000, turn.inflight);
  if (!turn.inflight) return null;
  const { liveness, usage } = turn;
  const elapsed =
    turn.startedAt !== null && now !== null
      ? formatClock((now - turn.startedAt) / 1000)
      : "0:00";
  // A turn that waits for the administrator's choice is quiet on purpose.
  const awaitingChoice = choice !== null;
  const stuck =
    !awaitingChoice && (liveness?.sinceLastActivityMs ?? 0) >= STUCK_AFTER_MS;
  return (
    <div className="relative flex flex-col gap-4">
      <div className="flex items-center gap-10">
        <AgentDot label={t(`turn_status.${turn.status}`)} />
        <span className="text-15 text-ink">
          {t(`turn_status.${turn.status}`)}
        </span>
        <span className="text-13 text-meta tabular-nums">{elapsed}</span>
        <Mono size={12} color="meta">
          {draft.codegenModel}
        </Mono>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size={32}
          icon="pause"
          disabled={turn.stopping}
          onClick={() => void turn.stop()}
        >
          {turn.stopping ? t("chat.stopping") : t("button.stop")}
        </Button>
      </div>
      {liveness && (
        <Row gap={14} className="tabular-nums">
          <Hint>{t(`telemetry.phase_${liveness.phase ?? "idle"}`)}</Hint>
          {liveness.tokensThisIter !== undefined && (
            <Hint>
              {t("telemetry.tokens", {
                count: liveness.tokensThisIter,
                rate: format.number(turn.tokensPerSec, {
                  maximumFractionDigits: 1,
                }),
              })}
            </Hint>
          )}
          {usage && usage.cacheReadInputTokens > 0 && (
            <Hint>
              {t("telemetry.cache", { count: usage.cacheReadInputTokens })}
            </Hint>
          )}
          <Hint>
            {t("telemetry.iteration", {
              iteration: liveness.iteration,
              seconds: format.number(liveness.sinceLastActivityMs / 1000, {
                maximumFractionDigits: 1,
              }),
            })}
          </Hint>
          <Hint>
            {t("telemetry.tool_calls", { count: liveness.toolCallsThisIter })}
          </Hint>
          {awaitingChoice && <Hint>{t("telemetry.awaiting_choice")}</Hint>}
          {stuck && <Status tone="warn">{t("telemetry.stuck")}</Status>}
        </Row>
      )}
    </div>
  );
}

function TurnStatsLine() {
  const t = useTranslations("builder");
  const format = useFormatter();
  const { turn } = useShell();
  const { stats } = turn;
  if (!stats) return null;
  const other = stats.toolCount - stats.patchSpecCount - stats.fillSlotCount;
  return (
    <Row gap={14} className="relative tabular-nums">
      <Hint>{stats.isLive ? t("turn_stats.live") : t("turn_stats.last")}</Hint>
      <Hint>
        <Mono size={12} color="meta">
          patch_spec
        </Mono>{" "}
        {stats.patchSpecCount}
      </Hint>
      <Hint>
        <Mono size={12} color="meta">
          fill_slot
        </Mono>{" "}
        {stats.fillSlotCount}
      </Hint>
      <Hint>{t("turn_stats.other", { count: other })}</Hint>
      <Spacer />
      <Hint>
        {t("turn_stats.tool_time", {
          seconds: format.number(stats.totalLatencyMs / 1000, {
            maximumFractionDigits: 1,
          }),
        })}
      </Hint>
    </Row>
  );
}

function EventLine({
  name,
  detail,
  cause,
}: {
  name: string;
  detail: string;
  cause: "agent" | "user";
}) {
  const t = useTranslations("builder");
  return (
    <Hint>
      <Mono size={12} color="meta">
        {name}
      </Mono>{" "}
      {detail} · {t(`chat.cause_${cause}`)}
    </Hint>
  );
}

/** The full turn history of the extended mode. */
export function BuilderChatPane() {
  const t = useTranslations("builder");
  const { readOnly } = useWorkspace();
  const {
    turn,
    choice,
    answerChoice,
    answerChoiceText,
    dismissChoice,
    choiceBusy,
  } = useShell();
  const scrollRef = useRef<HTMLDivElement>(null);
  useStickToBottom(scrollRef, [turn.items, turn.inflight, choice]);
  const groups = group(turn.items);

  return (
    <ChatSurface label={t("chat.label")}>
      <div
        ref={scrollRef}
        className="relative flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto"
      >
        {groups.length === 0 && !turn.inflight ? (
          <Stack gap={8} className="flex-1 justify-end">
            <span className="text-15 text-ink">{t("chat.empty_title")}</span>
            <Hint>{t("chat.empty_text")}</Hint>
          </Stack>
        ) : (
          groups.map((entry) => {
            if (entry.kind === "tools") {
              return (
                <Pane key={entry.key} flush>
                  {entry.tools.map((tool) => (
                    <ToolCallRow key={tool.key} item={tool} />
                  ))}
                </Pane>
              );
            }
            const { item } = entry;
            switch (item.kind) {
              case "message":
                return item.role === "user" ? (
                  <UserBubble key={item.key} text={item.text} />
                ) : (
                  <AgentVoice key={item.key} text={item.text} />
                );
              case "spec_patch":
                return (
                  <EventLine
                    key={item.key}
                    name="spec_patch"
                    detail={t("chat.operations", {
                      count: item.patches.length,
                    })}
                    cause={item.cause}
                  />
                );
              case "slot_patch":
                return (
                  <EventLine
                    key={item.key}
                    name="slot_patch"
                    detail={item.slotKey}
                    cause={item.cause}
                  />
                );
              default:
                return (
                  <EventLine
                    key={item.key}
                    name="lint_result"
                    detail={t("chat.issues", { count: item.issueCount })}
                    cause={item.cause}
                  />
                );
            }
          })
        )}
        {choice && (
          <ChoiceCard
            question={choice.question}
            options={choice.options}
            disabled={choiceBusy}
            onChoose={(value) => void answerChoice(value)}
            onAnswer={(answer) => void answerChoiceText(answer)}
            onDismiss={() => void dismissChoice()}
          />
        )}
      </div>
      <Telemetry />
      {turn.failure && (
        <div className="relative">
          <FailureNotice failure={turn.failure} />
        </div>
      )}
      <TurnStatsLine />
      <div className="relative">
        <Composer
          value={turn.input}
          onChange={turn.setInput}
          onSend={() => void turn.send(turn.input)}
          placeholder={t("chat.placeholder")}
          disabled={turn.inflight || readOnly}
        />
      </div>
    </ChatSurface>
  );
}
