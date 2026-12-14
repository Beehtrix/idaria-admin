"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ConfirmAction, Hint } from "@/components/ui";

import { McpError } from "./mcp-error";

/**
 * ADR-0208 — `service` makes every caller of the server act under one shared
 * identity, so the kernel wants `confirm: true`. Only this dialog sends it;
 * a refusal stays in the dialog, in the MCP routes' words.
 */
export function ServiceSignInModeConfirm({
  serverName,
  onConfirm,
  trigger,
}: {
  serverName: string;
  /** Resolves once the kernel stored the switch; the dialog then closes. */
  onConfirm: () => Promise<unknown>;
  trigger: (control: { start: () => void; busy: boolean }) => ReactNode;
}) {
  const t = useTranslations("mcp");
  return (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("confirm.service_title", { name: serverName })}
      confirmLabel={t("button.switch_to_service")}
      onConfirm={onConfirm}
      renderError={(error) => <McpError error={error} />}
      trigger={trigger}
    >
      <Hint>{t("confirm.service_text")}</Hint>
    </ConfirmAction>
  );
}
