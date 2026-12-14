"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import {
  AgentDot,
  Button,
  formatClock,
  Hint,
  InlineNotice,
  Mono,
  Pane,
  ProgressBeam,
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
import { failedSmokeTools, smokeOkSummary } from "./smoke-summary";
import { TestCredentialsModal } from "./test-credentials-modal";
import { ToolCallRow } from "./tool-call-row";
import { parseChoiceInput, type PreviewBuildItem } from "./use-preview-turn";
import { useWorkspace } from "./workspace-context";

function BuildLine({ item }: { item: PreviewBuildItem }) {
  const t = useTranslations("builder");
  const count = (item.errors?.length ?? 0) + (item.codegenIssues?.length ?? 0);
  if (item.phase === "building") {
    return <ProgressBeam label={t("preview.building")} />;
  }
  if (item.phase === "ok") {
    return (
      <Status tone="ok">
        {t("preview.build_ok", { buildN: item.buildN ?? 0 })}
      </Status>
    );
  }
  return (
    <Stack gap={6}>
      <Status tone="down">
        {count > 0
          ? t("preview.build_failed", { count })
          : t("preview.build_failed_plain")}
      </Status>
      {item.reason && <Hint>{item.reason}</Hint>}
      {item.codegenIssues?.map((issue) => (
        <span key={issue.code + issue.detail} className="text-13 text-text">
          <Mono size={12} color="text">
            {issue.code}
          </Mono>{" "}
          {issue.detail}
        </span>
      ))}
      {item.errors?.map((error) => (
        <span
          key={`${error.file}:${error.line}:${error.column}:${error.code}`}
          className="text-13 text-text"
        >
          <Mono size={12} color="text">
            {error.file}:{error.line}:{error.column} {error.code}
          </Mono>{" "}
          {error.message}
        </span>
      ))}
    </Stack>
  );
}

function SmokeNotice() {
  const t = useTranslations("builder");
  const { smoke } = useWorkspace();
  const { fixSmoke } = useShell();
  if (!smoke) return null;
  if (smoke.phase === "running") {
    return <ProgressBeam label={t("smoke.running")} />;
  }
  const results = smoke.results ?? [];
  if (smoke.phase === "ok") {
    const summary = smokeOkSummary(smoke);
    return (
      <Stack gap={4}>
        <Status tone="ok">
          {t(`smoke.${summary.key}`, { count: summary.count })}
        </Status>
        {summary.key === "ok" && summary.skipped > 0 && (
          <Hint>{t("smoke.writes_skipped", { count: summary.skipped })}</Hint>
        )}
        {summary.authRejected > 0 && (
          <Hint>
            {t("smoke.auth_rejected", { count: summary.authRejected })}
          </Hint>
        )}
      </Stack>
    );
  }
  const failed = failedSmokeTools(smoke);
  return (
    <InlineNotice
      tone="down"
      title={
        smoke.reason === "activate_failed"
          ? t("smoke.activate_failed", { detail: smoke.activateError ?? "" })
          : t("smoke.tools_failed", {
              failed: failed.length,
              count: results.length,
            })
      }
      actions={
        <Button size={32} variant="primary" onClick={fixSmoke}>
          {t("button.fix_with_builder")}
        </Button>
      }
    >
      {failed.length > 0 && (
        <Stack gap={4}>
          {failed.slice(0, 5).map((result) => (
            <span key={result.toolId} className="text-13 text-text">
              <Mono size={12} color="text">
                {result.toolId}
              </Mono>{" "}
              {result.status}
              {result.errorMessage
                ? ` · ${result.errorMessage.slice(0, 200)}`
                : ""}
            </span>
          ))}
        </Stack>
      )}
    </InlineNotice>
  );
}

function StuckNotice() {
  const t = useTranslations("builder");
  const { stuck } = useWorkspace();
  const { dismissStuck, openSection } = useShell();
  if (!stuck) return null;
  return (
    <InlineNotice
      tone="warn"
      title={t("stuck.title", {
        slot: stuck.slotKey,
        count: stuck.attempts,
      })}
      onDismiss={dismissStuck}
      dismissLabel={t("button.dismiss")}
      actions={
        <Button size={32} onClick={() => openSection("slots")}>
          {t("stuck.open_slot")}
        </Button>
      }
    >
      {t("stuck.body", { summary: stuck.lastSummary })}
    </InlineNotice>
  );
}

/**
 * The test chat with the generated agent. `compact` is the simple mode: the
 * chat without the extra signals.
 */
export function PreviewChatPane({ compact }: { compact?: boolean }) {
  const t = useTranslations("builder");
  const { draft, readOnly } = useWorkspace();
  const { preview, secrets, showChat, openSettings } = useShell();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const now = useNow(1000, preview.inflight);
  useStickToBottom(scrollRef, [preview.items, preview.inflight]);

  const declared = draft.spec.setup_fields.length;
  const stored = draft.spec.setup_fields.filter((field) =>
    secrets.keys.includes(field.key),
  ).length;
  const items = compact
    ? preview.items.filter((item) => item.kind !== "build")
    : preview.items;
  const empty = items.length === 0 && !preview.inflight;
  const elapsed =
    preview.startedAt !== null && now !== null
      ? formatClock((now - preview.startedAt) / 1000)
      : "0:00";

  return (
    <ChatSurface label={t("preview.label")} empty={compact && empty}>
      {compact ? (
        <Row gap={8} className="relative">
          <Hint>{t("preview.simple_hint")}</Hint>
          <Spacer />
          <Button variant="ghost" size={32} onClick={showChat}>
            {t("button.back_to_chat")}
          </Button>
        </Row>
      ) : (
        <Stack>
          <Row gap={8}>
            <Mono size={12} color="meta">
              {draft.previewModel}
            </Mono>
            <Spacer />
            {preview.rebuilt !== null && (
              <Status tone="ok">
                {t("preview.rebuilt", { buildN: preview.rebuilt })}
              </Status>
            )}
            <Button
              size={32}
              icon="key"
              onClick={() => setCredentialsOpen(true)}
            >
              {declared > 0
                ? t("button.credentials_count", { stored, declared })
                : t("button.credentials")}
            </Button>
            {declared > 0 && stored === 0 && (
              <Status tone="warn">{t("preview.credentials_missing")}</Status>
            )}
            <Button
              size={32}
              icon="refresh"
              loading={preview.rebuilding}
              onClick={() => void preview.rebuild()}
            >
              {t("button.rebuild")}
            </Button>
          </Row>
          {preview.rebuilding && <ProgressBeam label={t("preview.building")} />}
          <SmokeNotice />
          <StuckNotice />
        </Stack>
      )}
      <div
        ref={scrollRef}
        className="relative flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto"
      >
        {empty ? (
          <div className="flex flex-1 flex-col justify-end gap-8">
            <span className="text-15 text-ink">{t("preview.empty_title")}</span>
            <Hint>{t("preview.empty_text")}</Hint>
          </div>
        ) : (
          items.map((item) => {
            if (item.kind === "message") {
              return item.role === "user" ? (
                <UserBubble key={item.key} text={item.text} />
              ) : (
                <AgentVoice key={item.key} text={item.text} />
              );
            }
            if (item.kind === "build") {
              return <BuildLine key={item.key} item={item} />;
            }
            if (item.kind === "declined") {
              return (
                <InlineNotice
                  key={item.key}
                  tone="warn"
                  title={t("preview.declined")}
                  actions={
                    <Button
                      size={32}
                      disabled={preview.inflight || readOnly}
                      onClick={openSettings}
                    >
                      {t("preview.declined_settings")}
                    </Button>
                  }
                >
                  {t("preview.declined_detail")}
                </InlineNotice>
              );
            }
            if (item.toolId === "ask_user_choice") {
              const parsed = parseChoiceInput(item.input);
              if (parsed) {
                return (
                  <ChoiceCard
                    key={item.key}
                    {...parsed}
                    disabled={preview.inflight}
                    onChoose={(value) => void preview.send(value)}
                  />
                );
              }
            }
            if (compact) return null;
            return (
              <Pane key={item.key} flush>
                <ToolCallRow item={item} />
              </Pane>
            );
          })
        )}
        {preview.inflight && (
          <div className="flex items-center gap-10">
            <AgentDot label={t("preview.answering")} />
            <span className="text-15 text-ink">{t("preview.answering")}</span>
            <span className="text-13 text-meta tabular-nums">{elapsed}</span>
            <span className="flex-1" />
            <Button
              variant="ghost"
              size={32}
              icon="pause"
              onClick={preview.stop}
            >
              {t("button.stop")}
            </Button>
          </div>
        )}
      </div>
      {preview.failure && (
        <div className="relative">
          <FailureNotice failure={preview.failure} />
        </div>
      )}
      <div className="relative">
        <Composer
          value={preview.input}
          onChange={preview.setInput}
          onSend={() => void preview.send(preview.input)}
          placeholder={t("preview.placeholder")}
          disabled={preview.inflight || readOnly}
        />
      </div>
      {!compact && (
        <TestCredentialsModal
          open={credentialsOpen}
          onClose={() => setCredentialsOpen(false)}
        />
      )}
    </ChatSurface>
  );
}
