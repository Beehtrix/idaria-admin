"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ErrorBlock,
  InlineNotice,
  Stack,
  Status,
} from "@/components/ui";
import { ApiError } from "@/lib/core/api";

import {
  acknowledgeIncident,
  type IncidentCategory,
  type WorkflowIncident,
} from "./incidents";
import { useWhen } from "./when";

/** The short cause, for the list's status cell and the notice title. */
export function useIncidentTitle(): (
  incident: WorkflowIncident,
  service?: string,
) => string {
  const t = useTranslations("workflows");
  return (incident, service) => {
    const own = incidentCodeKey(incident);
    if (own) return t(`incident.code.${own}.title`);
    return incident.error.category === "auth" && service
      ? t("incident.title_auth_service", { service })
      : t(`incident.category.${incident.error.category}`);
  };
}

/**
 * ADR 0435 — a follow-up a `workflow` trigger's bound held back. No run
 * exists, so these incidents get their own words instead of the category's.
 */
const OWN_CODES: ReadonlySet<string> = new Set([
  "trigger_cycle",
  "trigger_chain_too_deep",
  "trigger_rate_limited",
]);

export function incidentCodeKey(incident: WorkflowIncident): string | null {
  const { code } = incident.error;
  return code && OWN_CODES.has(code) ? code : null;
}

export function IncidentStatus({ incident }: { incident: WorkflowIncident }) {
  const t = useTranslations("workflows");
  const when = useWhen();
  const title = useIncidentTitle();
  return (
    <span className="flex flex-col gap-2">
      <Status tone="down">{title(incident)}</Status>
      <span className="text-12 text-meta">
        {t("incident.since", { when: when(incident.openedAt) })}
      </span>
    </span>
  );
}

const RECONNECT: ReadonlySet<IncidentCategory> = new Set(["auth"]);

/**
 * Where „neu verbinden“ leads: the MCP server when the incident names one,
 * the plugin of a plugin action, otherwise nowhere (no guessing).
 */
export function reconnectHref(incident: WorkflowIncident): string | null {
  if (incident.mcpServerId) {
    // A catalog server opens the wizard at „Anmelden“ (ADR 0418), any other
    // server its own page; `/capabilities/mcp` decides which.
    return `/capabilities/mcp?server=${encodeURIComponent(incident.mcpServerId)}&step=auth`;
  }
  const action = incident.actionId ?? "";
  const dot = action.indexOf(".");
  if (!action.startsWith("mcp:") && dot > 0) {
    return `/capabilities/plugins/${encodeURIComponent(action.slice(0, dot))}`;
  }
  return null;
}

export type IncidentNoticeProps = {
  incident: WorkflowIncident;
  /** The service of the failed step, when its action names one. */
  service?: string;
  /** Labels of the steps that did not run because of the failure. */
  notRun?: readonly string[];
  /** Opens the failed run. */
  onOpenRun?: () => void;
  onAcknowledged: (incident: WorkflowIncident | null) => void;
};

/**
 * What happened, what it means and what to do. The incident stays until a
 * clean run closes it; acknowledging only says the administrator has seen it.
 */
export function IncidentNotice({
  incident,
  service,
  notRun = [],
  onOpenRun,
  onAcknowledged,
}: IncidentNoticeProps) {
  const t = useTranslations("workflows");
  const when = useWhen();
  const title = useIncidentTitle();
  const ackFailure = (error: unknown): string | undefined =>
    error instanceof ApiError && (error.status === 404 || error.status === 409)
      ? t(`incident.acknowledge_failed_${error.status}`)
      : undefined;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(undefined);

  const acknowledge = async () => {
    setBusy(true);
    setFailure(undefined);
    await acknowledgeIncident(incident.workflowSlug)
      .then(onAcknowledged)
      .catch((error: unknown) => setFailure(error));
    setBusy(false);
  };

  const acknowledged = incident.acknowledgedAt !== null;
  const ownCode = incidentCodeKey(incident);
  const reconnect = reconnectHref(incident);

  return (
    <Stack gap={8}>
      <InlineNotice
        tone="down"
        title={`${title(incident, service)} · ${t("incident.since", {
          when: when(incident.openedAt, true),
        })}`}
        actions={
          <>
            {RECONNECT.has(incident.error.category) && reconnect && (
              <Button size={32} icon="arrow-right" href={reconnect}>
                {service
                  ? t("incident.reconnect_service", { service })
                  : t("incident.reconnect")}
              </Button>
            )}
            {onOpenRun && incident.lastRunId && (
              <Button size={32} variant="ghost" onClick={onOpenRun}>
                {t("incident.open_run")}
              </Button>
            )}
            {!acknowledged && (
              <Button
                size={32}
                variant="ghost"
                loading={busy}
                onClick={() => void acknowledge()}
              >
                {t("incident.acknowledge")}
              </Button>
            )}
          </>
        }
      >
        <span className="flex flex-col gap-4">
          <span>
            {t(ownCode ? "incident.held_back" : "incident.failures", {
              count: incident.failureCount,
            })}
            {notRun.length > 0 &&
              ` ${t("incident.not_run", {
                count: notRun.length,
                steps: notRun.slice(0, 3).join(", "),
              })}`}
          </span>
          <span>
            {ownCode
              ? t(`incident.code.${ownCode}.todo`)
              : t(`incident.todo.${incident.error.category}`)}
          </span>
          {incident.error.rawCategory && (
            <span className="text-13 text-meta">
              {t("incident.raw_category")}{" "}
              <span className="font-mono">{incident.error.rawCategory}</span>
            </span>
          )}
          {incident.error.message && !ownCode && (
            <span className="text-13 break-words text-meta">
              {incident.error.message}
            </span>
          )}
          {acknowledged && (
            <span className="text-13 text-meta">
              {t("incident.acknowledged_at", {
                when: when(incident.acknowledgedAt ?? "", true),
              })}
            </span>
          )}
        </span>
      </InlineNotice>
      {failure !== undefined && (
        <ErrorBlock error={failure} what={ackFailure(failure)} />
      )}
    </Stack>
  );
}
