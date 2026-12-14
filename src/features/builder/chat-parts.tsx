"use client";

import { useTranslations } from "next-intl";
import { type RefObject, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import {
  AgentDot,
  Button,
  ErrorBlock,
  IconButton,
  InlineNotice,
  TextInput,
  TextLink,
} from "@/components/ui";
import { stripCitationMarkers } from "@/lib/core/citations";
import { isSendKey } from "@/lib/core/composer-keys";

import type { ChatFailure } from "./chat-failure";

export function UserBubble({ text }: { text: string }) {
  return (
    <div className="max-w-[82%] self-end rounded-12 border border-line bg-lit px-14 py-10 text-15 leading-[1.5] whitespace-pre-wrap text-ink">
      {text}
    </div>
  );
}

/** The voice of idaria: light, quieter than the UI. */
export function AgentVoice({ text }: { text: string }) {
  return (
    <div className="flex max-w-[62ch] flex-col gap-10 text-16 leading-[1.6] font-light text-ink">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="m-0">{children}</p>,
          strong: ({ children }) => (
            <strong className="font-medium">{children}</strong>
          ),
          ul: ({ children }) => (
            <ul className="m-0 flex list-disc flex-col gap-4 pl-20">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="m-0 flex list-decimal flex-col gap-4 pl-20">
              {children}
            </ol>
          ),
          h1: ({ children }) => <p className="m-0 font-medium">{children}</p>,
          h2: ({ children }) => <p className="m-0 font-medium">{children}</p>,
          h3: ({ children }) => <p className="m-0 font-medium">{children}</p>,
          a: ({ children, href }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-ink underline"
            >
              {children}
            </a>
          ),
          code: ({ children }) => (
            <code className="bg-transparent font-mono text-13 text-ink">
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="m-0 overflow-x-auto rounded-editor border border-line bg-web-card px-14 py-12 font-mono text-13 leading-[1.55] text-ink">
              {children}
            </pre>
          ),
        }}
      >
        {stripCitationMarkers(text)}
      </ReactMarkdown>
    </div>
  );
}

/** Most characters the server takes as a free-text answer. */
const ANSWER_MAX = 2000;

export function ChoiceCard({
  question,
  rationale,
  options,
  disabled,
  onChoose,
  onAnswer,
  onDismiss,
}: {
  question: string;
  rationale?: string;
  options: readonly { value: string; label: string; description?: string }[];
  disabled: boolean;
  onChoose: (value: string) => void;
  /** Answers in the administrator's own words instead of an option. */
  onAnswer?: (answer: string) => void;
  /** Closes the question without an answer. */
  onDismiss?: () => void;
}) {
  const t = useTranslations("builder");
  const [answer, setAnswer] = useState("");
  const trimmed = answer.trim();
  return (
    <div className="flex flex-col gap-10 rounded-12 border border-line-strong bg-lit px-16 py-14">
      <span className="text-15 text-ink">{question}</span>
      {rationale && (
        <span className="text-13 leading-[1.45] text-meta">{rationale}</span>
      )}
      <div className="flex flex-wrap gap-6">
        {options.map((option) => (
          <Button
            key={option.value}
            size={32}
            disabled={disabled}
            onClick={() => onChoose(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {(onAnswer || onDismiss) && (
        <form
          className="flex flex-wrap items-center gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (trimmed && onAnswer) onAnswer(trimmed);
          }}
        >
          {onAnswer && (
            <>
              <TextInput
                aria-label={t("choice.answer_label")}
                placeholder={t("choice.answer_label")}
                maxLength={ANSWER_MAX}
                value={answer}
                disabled={disabled}
                onChange={(event) => setAnswer(event.target.value)}
                className="min-w-200 flex-1"
              />
              <Button type="submit" disabled={disabled || trimmed.length === 0}>
                {t("choice.send")}
              </Button>
            </>
          )}
          {onDismiss && (
            <Button variant="ghost" disabled={disabled} onClick={onDismiss}>
              {t("choice.dismiss")}
            </Button>
          )}
        </form>
      )}
    </div>
  );
}

/** Where idaria is working on the turn. */
export function WorkingLine({
  text,
  onStop,
  stopping = false,
}: {
  text: string;
  onStop: () => void;
  /** Stop was pressed and the server is ending the turn. */
  stopping?: boolean;
}) {
  const t = useTranslations("builder");
  return (
    <div className="flex items-center gap-10">
      <AgentDot label={text} />
      <span className="text-15 text-ink">{text}</span>
      <span className="flex-1" />
      <Button
        variant="ghost"
        size={32}
        icon="pause"
        disabled={stopping}
        onClick={onStop}
      >
        {stopping ? t("chat.stopping") : t("button.stop")}
      </Button>
    </div>
  );
}

export function Composer({
  value,
  onChange,
  onSend,
  placeholder,
  disabled,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder: string;
  disabled: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useTranslations("builder");
  return (
    <div className="flex items-center gap-8 rounded-12 border border-line-strong bg-lit py-8 pr-8 pl-14 focus-within:border-ink focus-within:ring-focus">
      <textarea
        ref={inputRef}
        aria-label={placeholder}
        rows={1}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (isSendKey(event)) {
            event.preventDefault();
            onSend();
          }
        }}
        className="field-sizing-content max-h-160 min-w-0 flex-1 resize-none border-0 bg-transparent text-15 leading-[1.5] text-ink outline-none placeholder:text-meta"
      />
      <IconButton
        icon="arrow-right"
        label={t("button.send")}
        disabled={disabled || value.trim().length === 0}
        onClick={onSend}
      />
    </div>
  );
}

export function FailureNotice({ failure }: { failure: ChatFailure }) {
  const t = useTranslations("builder");
  switch (failure.kind) {
    case "llm_missing":
      return (
        <InlineNotice
          tone="down"
          title={t("failure.llm_missing")}
          actions={
            <TextLink href="/system/llm" icon="arrow-right">
              {t("failure.llm_missing_action")}
            </TextLink>
          }
        >
          {t("failure.llm_missing_detail")}
        </InlineNotice>
      );
    case "privacy_shield":
      return (
        <InlineNotice tone="down" title={t("failure.privacy_shield")}>
          {t("failure.privacy_shield_detail")}
        </InlineNotice>
      );
    case "provider":
      return (
        <InlineNotice tone="down" title={t("failure.provider")}>
          {failure.message ?? t("failure.provider_detail")}
        </InlineNotice>
      );
    case "not_registered":
      return (
        <InlineNotice tone="warn" title={failure.message}>
          {t("failure.not_registered_hint")}
        </InlineNotice>
      );
    case "resume":
      return (
        <InlineNotice tone="down" title={t("failure.resume")}>
          {failure.message}
        </InlineNotice>
      );
    case "timeout":
      return (
        <InlineNotice tone="down" title={t("failure.timeout")}>
          {t("failure.timeout_detail")}
        </InlineNotice>
      );
    case "busy":
      return (
        <InlineNotice tone="info" title={t("failure.busy")}>
          {t("failure.busy_detail")}
        </InlineNotice>
      );
    case "stop_failed":
      return (
        <ErrorBlock error={failure.error} what={t("failure.stop_failed")} />
      );
    case "connection":
      return (
        <InlineNotice tone="down" title={t("failure.connection")}>
          {failure.message}
        </InlineNotice>
      );
    case "choice":
      return <ErrorBlock error={failure.error} what={t("failure.choice")} />;
    case "api":
      return <ErrorBlock error={failure.error} />;
    default:
      return <InlineNotice tone="down" title={t("failure.unknown")} />;
  }
}
