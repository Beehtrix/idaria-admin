"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useRef } from "react";

import { Cone, Icon } from "@/components/ui";
import { useStickToBottom } from "@/lib/core/use-stick-to-bottom";

import {
  AgentVoice,
  ChoiceCard,
  Composer,
  FailureNotice,
  UserBubble,
  WorkingLine,
} from "./chat-parts";
import { useShell } from "./shell-context";
import type { BuilderChatItem } from "./use-builder-turn";
import { useWorkspace } from "./workspace-context";

const EXAMPLES = ["example_one", "example_two", "example_three"] as const;

type Line =
  | { kind: "message"; item: Extract<BuilderChatItem, { kind: "message" }> }
  | { kind: "change"; key: string; count: number };

/** Plain chat: the agent's changes shrink to one line per run. */
function toLines(items: readonly BuilderChatItem[]): Line[] {
  const lines: Line[] = [];
  let pending = 0;
  let pendingKey = "";
  const flush = () => {
    if (pending > 0) {
      lines.push({ kind: "change", key: pendingKey, count: pending });
    }
    pending = 0;
  };
  for (const item of items) {
    if (item.kind === "message") {
      flush();
      lines.push({ kind: "message", item });
    } else if (item.kind === "spec_patch" && item.cause === "agent") {
      pending += item.patches.length;
      pendingKey = item.key;
    } else if (item.kind === "slot_patch" && item.cause === "agent") {
      pending += 1;
      pendingKey = item.key;
    }
  }
  flush();
  return lines;
}

export function ChatSurface({
  label,
  empty,
  children,
}: {
  label: string;
  empty?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="glass relative flex h-[calc(100vh-240px)] min-h-640 flex-col gap-16 overflow-hidden rounded-panel border border-line px-24 py-22"
    >
      {empty && <Cone variant="panel" />}
      {children}
    </section>
  );
}

export function SimpleChat() {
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
  const lines = toLines(turn.items);
  useStickToBottom(scrollRef, [lines.length, turn.inflight, choice]);
  const empty = lines.length === 0 && !turn.inflight;

  return (
    <ChatSurface label={t("chat.label")} empty={empty}>
      <div
        ref={scrollRef}
        className="relative flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto"
      >
        {empty ? (
          <div className="flex flex-1 flex-col justify-end gap-14">
            <h2 className="m-0 text-24 font-light tracking-[-0.4px] text-ink">
              {t("chat.empty_title")}
            </h2>
            <p className="m-0 max-w-[62ch] text-15 leading-[1.5] text-text">
              {t("chat.empty_text")}
            </p>
            <div className="flex flex-col items-start gap-8">
              {EXAMPLES.map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={readOnly}
                  onClick={() => void turn.send(t(`chat.${key}`))}
                  className="max-w-[82%] cursor-pointer rounded-12 border border-line bg-lit px-14 py-10 text-left text-15 leading-[1.5] text-ink"
                >
                  {t(`chat.${key}`)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          lines.map((line) =>
            line.kind === "message" ? (
              line.item.role === "user" ? (
                <UserBubble key={line.item.key} text={line.item.text} />
              ) : (
                <AgentVoice key={line.item.key} text={line.item.text} />
              )
            ) : (
              <div
                key={line.key}
                className="flex items-center gap-8 text-13 text-meta"
              >
                <Icon name="check" size={13} className="text-meta" />
                {t("chat.blueprint_changed", { count: line.count })}
              </div>
            ),
          )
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
        {turn.inflight && (
          <WorkingLine
            text={t(`turn_status.${turn.status}`)}
            onStop={() => void turn.stop()}
            stopping={turn.stopping}
          />
        )}
      </div>
      {turn.failure && (
        <div className="relative">
          <FailureNotice failure={turn.failure} />
        </div>
      )}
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
