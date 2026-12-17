"use client";

import { useTranslations } from "next-intl";
import { memo } from "react";

import type { AnswerVerbosity } from "@/lib/core/agent-identity";
import { parseTurnIncomplete } from "@/lib/core/turn-incomplete";

import { AnswerProse } from "./answer-prose";
import { Attachments } from "./attachments";
import {
  type ChatMessage,
  collectMcpAuth,
  parseMcpAuthRequired,
} from "./chat-model";
import {
  ChoiceCard,
  Consulted,
  FollowUps,
  McpInputCard,
  VerbositySteps,
} from "./interactive-cards";
import { LivenessRow } from "./liveness-row";
import { McpAuthCard } from "./mcp-auth-card";
import { MessageFooter } from "./message-footer";
import { NudgeList } from "./nudge-list";
import { RecalledContext } from "./recalled-context";
import { SpeakerLine } from "./speaker-line";
import { ToolTrace } from "./tool-trace";
import { TurnMeta } from "./turn-meta";
import { FactCheckBlocked, TurnFailed, TurnIncomplete } from "./turn-notices";

type AssistantMessageProps = {
  message: ChatMessage;
  /** A turn runs in this chat, or sessions are still loading. */
  disabled: boolean;
  /** `displayText` is what the transcript keeps instead of `value` (#1953). */
  onChoose: (value: string, displayText?: string) => void;
  /** Only the last regular answer to a typed question can be resized. */
  onResize?: (level: AnswerVerbosity) => void;
  onStop: () => void;
  onDiscardAutoPromoted: (messageId: string) => void;
};

/** The answer without its machine blocks and without the error tail. */
function answerParts(message: ChatMessage) {
  const raw = message.content;
  const tail = message.turnError?.text;
  const answer =
    tail && raw.endsWith(tail)
      ? raw.slice(0, raw.length - tail.length).trimEnd()
      : raw;
  const auth = parseMcpAuthRequired(answer);
  const incomplete = parseTurnIncomplete(auth.cleaned);
  const degraded =
    message.degradedTurn ??
    (incomplete
      ? {
          committedTools: incomplete.committedTools,
          correlationId: incomplete.correlationId,
        }
      : undefined);
  return {
    raw,
    degraded,
    prose: incomplete ? incomplete.cleaned : auth.cleaned,
  };
}

function AssistantMessageRow({
  message,
  disabled,
  onChoose,
  onResize,
  onStop,
  onDiscardAutoPromoted,
}: AssistantMessageProps) {
  const t = useTranslations("workbench");
  const tools = message.tools ?? [];
  const { raw, degraded, prose } = answerParts(message);
  const running =
    message.finishedAt === undefined &&
    (message.streaming === true ||
      tools.some((tool) => tool.output === undefined));
  const hasText = prose.length > 0;
  const failed = message.error === true;
  const answered =
    !message.streaming &&
    !failed &&
    !message.factCheckBlocked &&
    degraded === undefined &&
    !message.stopped &&
    !message.pendingClarifyingQuestion &&
    !message.pendingMcpInput;
  const mcpAuth = collectMcpAuth(tools, raw);
  const consulted = message.agentsConsulted ?? [];
  const hasFiles =
    (message.attachments?.length ?? 0) > 0 ||
    (message.fileAttachments?.length ?? 0) > 0;

  return (
    <div className="flex min-w-0 flex-col gap-18">
      {message.speaker && <SpeakerLine speaker={message.speaker} />}
      <TurnMeta message={message} />
      {message.recalledContext && (
        <RecalledContext recalled={message.recalledContext} />
      )}
      {tools.length > 0 && (
        <ToolTrace
          tools={tools}
          endedAt={
            running ? undefined : (message.finishedAt ?? message.startedAt)
          }
        />
      )}
      {mcpAuth.map((auth) => (
        <McpAuthCard key={auth.serverId} auth={auth} />
      ))}
      {(message.nudges?.length ?? 0) > 0 && (
        <NudgeList nudges={message.nudges ?? []} />
      )}
      {message.steers?.map((steer, index) => (
        <span
          key={`${index}:${steer.slice(0, 24)}`}
          className="text-13 text-meta"
        >
          {t("steer.trace")} {steer}
        </span>
      ))}
      {degraded && (
        <TurnIncomplete
          tools={degraded.committedTools}
          supportId={degraded.correlationId}
          hasAnswerText={hasText}
        />
      )}
      {message.factCheckBlocked && (
        <FactCheckBlocked
          hasAnswerText={hasText}
          cause={message.factCheck?.withheldCause}
          contradictionCount={message.factCheck?.contradictionCount}
        />
      )}
      {hasText && !(failed && !message.turnError) && (
        <AnswerProse source={prose} maskedValues={message.maskedValues} />
      )}
      {(message.maskedValues?.length ?? 0) > 0 && (
        <span className="text-13 leading-[1.45] text-meta">
          {t.rich("prose.masked_legend", {
            mark: (chunks) => (
              <span className="border-b border-dashed border-b-status-warning text-status-warning">
                {chunks}
              </span>
            ),
          })}
        </span>
      )}
      {message.stopped && (
        <span className="text-13 text-meta">
          {t(hasText ? "stopped.note" : "stopped.note_empty")}
        </span>
      )}
      {failed && (
        <TurnFailed error={message.turnError} text={message.content} />
      )}
      {consulted.length > 0 && <Consulted agents={consulted} tools={tools} />}
      {running && <LivenessRow message={message} onStop={onStop} />}
      {message.pendingClarifyingQuestion && (
        <ChoiceCard
          choice={message.pendingClarifyingQuestion}
          disabled={disabled}
          onChoose={onChoose}
        />
      )}
      {message.pendingMcpInput && (
        <McpInputCard
          request={message.pendingMcpInput}
          disabled={disabled}
          onSubmit={onChoose}
        />
      )}
      {hasFiles && (
        <Attachments
          images={message.attachments}
          files={message.fileAttachments}
        />
      )}
      {(message.followUpOptions?.length ?? 0) > 0 && (
        <FollowUps
          options={message.followUpOptions ?? []}
          disabled={disabled}
          onChoose={onChoose}
        />
      )}
      {answered && message.answerVerbosity && onResize && (
        <VerbositySteps
          level={message.answerVerbosity.effective}
          disabled={disabled}
          onResize={onResize}
        />
      )}
      <MessageFooter
        message={message}
        onDiscardAutoPromoted={onDiscardAutoPromoted}
      />
    </div>
  );
}

export const AssistantMessage = memo(AssistantMessageRow);
