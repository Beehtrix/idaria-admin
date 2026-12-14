"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  Field,
  Hint,
  Pane,
  Row,
  Stack,
  Status,
  TextInput,
} from "@/components/ui";
import {
  type AnswerVerbosity,
  answerVerbosityNeighbour,
} from "@/lib/core/agent-identity";
import {
  type AgentConsultation,
  type FollowUpOption,
  type PendingClarifyingQuestion,
  type PendingMcpInput,
  type ToolEvent,
} from "@/lib/core/chat-sessions";

import { formatMcpInputReply, traceIndex } from "./chat-model";
import { Disclosure } from "./disclosure";
import { Payload } from "./payload";

/** Question with two to four options. A click sends a new turn. */
export function ChoiceCard({
  choice,
  disabled,
  onChoose,
}: {
  choice: PendingClarifyingQuestion;
  disabled: boolean;
  onChoose: (value: string) => void;
}) {
  return (
    <Stack gap={10}>
      <p className="m-0 max-w-[64ch] text-16 leading-[1.65] font-light text-ink">
        {choice.question}
      </p>
      {choice.rationale && <Hint>{choice.rationale}</Hint>}
      <Row gap={8}>
        {choice.options.map((option, index) => (
          <Button
            key={`${option.value}-${index}`}
            size={32}
            variant={index === 0 ? "primary" : "secondary"}
            disabled={disabled}
            onClick={() => onChoose(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </Row>
    </Stack>
  );
}

/**
 * A third-party server asks for free text. The name of the asker is a
 * security control: it is always shown, its text is quoted as foreign, and
 * masking does not pretend to protect anything.
 */
export function McpInputCard({
  request,
  disabled,
  onSubmit,
}: {
  request: PendingMcpInput;
  disabled: boolean;
  /**
   * The envelope goes to the server; `displayText` is what the chat shows and
   * stores (#1953): field names only, never the values, which may be secret.
   */
  onSubmit: (message: string, displayText: string) => void;
}) {
  const t = useTranslations("workbench");
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const missing = request.fields.some(
    (field) => field.required && !values[field.name]?.trim(),
  );
  const locked = disabled || submitted;

  const submit = () => {
    if (locked || missing) return;
    const filled = Object.fromEntries(
      request.fields.flatMap((field) => {
        const value = values[field.name];
        return value ? [[field.name, value]] : [];
      }),
    );
    setSubmitted(true);
    const names = Object.keys(filled);
    onSubmit(
      formatMcpInputReply(request.correlationId, filled),
      names.length > 0
        ? t("mcp_input.sent_fields", {
            server: request.serverName,
            fields: names.join(", "),
          })
        : t("mcp_input.sent_empty", { server: request.serverName }),
    );
  };

  return (
    <Pane
      pad={16}
      tone="warn"
      title={t("mcp_input.title", {
        server: request.serverName,
        tool: request.toolName,
      })}
    >
      <form
        className="flex flex-col gap-12"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {request.prompt && (
          <Stack gap={4}>
            <span className="text-12 text-meta">
              {t("mcp_input.untrusted")}
            </span>
            <blockquote className="m-0 border-l border-l-line-strong pl-12 text-13 whitespace-pre-wrap text-text">
              {request.prompt}
            </blockquote>
          </Stack>
        )}
        {request.fields.map((field) => (
          <Field
            key={field.name}
            label={field.label ?? field.name}
            required={field.required}
            hint={field.secret ? t("mcp_input.secret_hint") : field.description}
          >
            <TextInput
              type={field.secret ? "password" : "text"}
              autoComplete="off"
              disabled={locked}
              value={values[field.name] ?? ""}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  [field.name]: event.target.value,
                }))
              }
            />
          </Field>
        ))}
        <Hint>{t("mcp_input.warning", { server: request.serverName })}</Hint>
        <Row>
          <Button
            type="submit"
            size={32}
            variant="primary"
            disabled={locked || missing}
          >
            {t("mcp_input.submit")}
          </Button>
        </Row>
      </form>
    </Pane>
  );
}

export function FollowUps({
  options,
  disabled,
  onChoose,
}: {
  options: readonly FollowUpOption[];
  disabled: boolean;
  onChoose: (prompt: string) => void;
}) {
  const t = useTranslations("workbench");
  return (
    <Stack gap={6}>
      <span className="text-12 text-meta">{t("follow_up.title")}</span>
      <Row gap={8}>
        {options.map((option, index) => (
          <Button
            key={`${option.label}-${index}`}
            size={32}
            disabled={disabled}
            title={option.prompt}
            onClick={() => onChoose(option.prompt)}
          >
            {option.label}
          </Button>
        ))}
      </Row>
    </Stack>
  );
}

/** One step along `tldr < brief < standard < detailed < max`, this turn only. */
export function VerbositySteps({
  level,
  disabled,
  onResize,
}: {
  level: AnswerVerbosity;
  disabled: boolean;
  onResize: (level: AnswerVerbosity) => void;
}) {
  const t = useTranslations("workbench");
  const shorter = answerVerbosityNeighbour(level, "shorter");
  const longer = answerVerbosityNeighbour(level, "longer");
  if (!shorter && !longer) return null;
  return (
    <Row gap={8}>
      <span className="text-12 text-meta">{t("verbosity.title")}</span>
      {shorter && (
        <Button
          size={32}
          variant="ghost"
          disabled={disabled}
          onClick={() => onResize(shorter)}
        >
          {t("verbosity.shorter")}
        </Button>
      )}
      {longer && (
        <Button
          size={32}
          variant="ghost"
          disabled={disabled}
          onClick={() => onResize(longer)}
        >
          {t("verbosity.longer")}
        </Button>
      )}
    </Row>
  );
}

/** Taken from the run trace, never from what the agent claims. */
export function Consulted({
  agents,
  tools,
}: {
  agents: readonly AgentConsultation[];
  tools: readonly ToolEvent[];
}) {
  const t = useTranslations("workbench");
  const traceFor = traceIndex(tools);
  return (
    <Disclosure label={t("consulted.title", { count: agents.length })}>
      <Stack gap={8} className="pl-17">
        {agents.map((agent, index) => {
          const trace = traceFor(agent.agentId ?? agent.label);
          const head = (
            <Row gap={8}>
              <Status
                tone={agent.status === "success" ? "ok" : "down"}
                size={12}
              >
                {agent.label}
              </Status>
              {Boolean(agent.toolCalls) && (
                <span className="text-12 text-meta tabular-nums">
                  {t("consulted.steps", { count: agent.toolCalls ?? 0 })}
                </span>
              )}
              {trace && (
                <Code size={12} color="meta">
                  {trace.name}
                </Code>
              )}
            </Row>
          );
          if (!trace) return <div key={index}>{head}</div>;
          return (
            <Stack key={index} gap={6}>
              {head}
              <Disclosure label={t("consulted.trace")}>
                <Payload label={t("trace.input")} value={trace.input} />
                {trace.output !== undefined && (
                  <Payload label={t("trace.output")} value={trace.output} />
                )}
              </Disclosure>
            </Stack>
          );
        })}
      </Stack>
    </Disclosure>
  );
}
