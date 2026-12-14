"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { Button, InlineNotice } from "@/components/ui";
import { parseAdminAgentErrorCode } from "@/lib/core/agents";
import { parseModeratorRefusal } from "@/lib/core/moderators";

import { useErrorText } from "../shared/use-error-text";
import { blueprintPluginNotRunning } from "./agent-errors";

/** `(error) => sentence` for a moderator refusal, else `null`. */
export function useModeratorRefusalText() {
  const t = useTranslations("agent_detail");
  return useCallback(
    (error: unknown): string | null => {
      const plugin = blueprintPluginNotRunning(error);
      if (plugin) return t("moderator.plugin_not_running", { plugin });
      const refusal = parseModeratorRefusal(error);
      if (!refusal) return null;
      if (refusal.kind === "contract") {
        return t("moderator.contract_rejected", {
          count: refusal.issues.length,
        });
      }
      const reason = t(`moderator.omission.${refusal.omission ?? "unknown"}`);
      return refusal.refusedPlugins.length > 0
        ? t("moderator.omission_with_plugins", {
            reason,
            plugins: refusal.refusedPlugins.join(", "),
          })
        : reason;
    },
    [t],
  );
}

/**
 * Error text for a write on the detail page: a moderator refusal, a
 * revision conflict, a known admin-agents code, then the generic sentence.
 * `ApiError.code` prefers the dotted `code` field, so the plain `error` code
 * is read here through `parseAdminAgentErrorCode`.
 */
export function useAgentErrorText() {
  const t = useTranslations("agent_detail");
  const tAgents = useTranslations("agents");
  const fallback = useErrorText();
  const refusal = useModeratorRefusalText();
  return useCallback(
    (error: unknown): string => {
      const refused = refusal(error);
      if (refused !== null) return refused;
      const code = parseAdminAgentErrorCode(error);
      if (code !== null && t.has(`error.${code}`)) return t(`error.${code}`);
      if (code !== null && tAgents.has(`detail_error.${code}`)) {
        return tAgents(`detail_error.${code}`);
      }
      return fallback(error);
    },
    [t, tAgents, fallback, refusal],
  );
}

/** Someone saved first: say so and offer the stored state. */
export function RevisionConflictNotice({
  onReload,
  busy,
}: {
  onReload: () => void;
  busy?: boolean;
}) {
  const t = useTranslations("agent_detail");
  return (
    <InlineNotice
      tone="warn"
      title={t("conflict.title")}
      actions={
        <Button size={32} loading={busy} onClick={onReload}>
          {t("conflict.reload")}
        </Button>
      }
    >
      {t("conflict.body")}
    </InlineNotice>
  );
}
