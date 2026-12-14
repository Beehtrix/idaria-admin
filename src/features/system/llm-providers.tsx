"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  ErrorBlock,
  InlineNotice,
  Pane,
  Skeleton,
  Stack,
  Table,
  TableScroll,
  TableSkeletonRows,
  Th,
  useNow,
} from "@/components/ui";
import {
  ApiError,
  assignProvider,
  type ProvidersResponse,
  updateInstalledPluginConfig,
} from "@/lib/core/api";
import type { Resource } from "@/lib/use-resource";

import { LlmAssignments, type RowStatus } from "./llm-assignments";
import { isClassRef } from "./llm-model-options";
import { ProviderRow } from "./llm-provider-row";

const DEPENDENT_REBUILD_FAILED = "providers.dependent_rebuild_failed";
const REBUILD_FAILED = "providers.rebuild_failed";

/** The server stored the assignment, then a rebuild failed. */
export function isAssignmentPersisted(error: unknown): boolean {
  const code = error instanceof ApiError ? error.code : null;
  return code === DEPENDENT_REBUILD_FAILED || code === REBUILD_FAILED;
}

function primaryApplied(error: ApiError): boolean | null {
  try {
    const parsed = JSON.parse(error.body) as { primaryApplied?: unknown };
    return typeof parsed.primaryApplied === "boolean"
      ? parsed.primaryApplied
      : null;
  } catch {
    return null;
  }
}

/** A dependent failure whose own plugin is down too reads as plugin down. */
export function assignmentError(error: unknown): unknown {
  if (
    error instanceof ApiError &&
    error.code === DEPENDENT_REBUILD_FAILED &&
    primaryApplied(error) === false
  ) {
    return new ApiError(
      error.status,
      error.message,
      JSON.stringify({ code: REBUILD_FAILED, message: error.serverMessage }),
    );
  }
  return error;
}

function withAssignment(
  data: ProvidersResponse,
  pluginId: string,
  provider: string,
  model: string,
  resolvedModel: string | null | undefined,
): ProvidersResponse {
  return {
    ...data,
    assignments: data.assignments.map((assignment) => {
      if (assignment.pluginId !== pluginId) return assignment;
      // The server force-writes routing off for anything but Anthropic.
      const routingReset =
        provider !== "anthropic" && assignment.modelRouting !== undefined
          ? { modelRouting: "false" }
          : {};
      return { ...assignment, provider, model, resolvedModel, ...routingReset };
    }),
  };
}

/** Plain comparison: server and client collations can differ. */
function byConnection(
  a: ProvidersResponse["providers"][number],
  b: ProvidersResponse["providers"][number],
): number {
  if (a.connected !== b.connected) return a.connected ? -1 : 1;
  if (a.label !== b.label) return a.label < b.label ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

function LoadingPanes() {
  const t = useTranslations("system_llm");
  return (
    <>
      <Pane flush title={t("provider.pane")} description={t("provider.hint")}>
        <Stack gap={14} className="p-16" aria-busy="true">
          <Skeleton height={36} />
          <Skeleton height={36} />
          <Skeleton height={36} />
        </Stack>
      </Pane>
      <Pane
        flush
        title={t("assignment.pane")}
        description={t("assignment.hint")}
      >
        <TableScroll>
          <Table rowHeight={52}>
            <thead>
              <tr>
                <Th>{t("assignment.plugin")}</Th>
                <Th>{t("assignment.provider")}</Th>
                <Th>{t("assignment.model")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              <TableSkeletonRows rows={3} columns={4} />
            </tbody>
          </Table>
        </TableScroll>
      </Pane>
    </>
  );
}

export function LlmProviders({
  resource,
  onShowSubscriptions,
}: {
  resource: Resource<ProvidersResponse>;
  onShowSubscriptions: () => void;
}) {
  const t = useTranslations("system_llm");
  const { mutate } = resource;
  const now = useNow(60_000);
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const [errors, setErrors] = useState<Record<string, unknown>>({});

  const begin = useCallback((pluginId: string) => {
    setStatus((current) => ({ ...current, [pluginId]: "saving" }));
    setErrors((current) => {
      const next = { ...current };
      delete next[pluginId];
      return next;
    });
  }, []);

  const finish = useCallback(
    (pluginId: string, outcome: "saved" | "error", cause?: unknown) => {
      setStatus((current) => ({ ...current, [pluginId]: outcome }));
      if (outcome === "error") {
        setErrors((current) => ({ ...current, [pluginId]: cause }));
      }
    },
    [],
  );

  const apply = useCallback(
    async (pluginId: string, provider: string, model: string) => {
      begin(pluginId);
      const commit = (stored: string, resolved: string | null | undefined) =>
        mutate((current) =>
          current
            ? withAssignment(current, pluginId, provider, stored, resolved)
            : (current as unknown as ProvidersResponse),
        );
      await assignProvider({ pluginId, provider, model })
        .then((res) => {
          const stored = res?.model ?? model;
          commit(
            stored,
            res?.resolvedModel ?? (isClassRef(stored) ? undefined : stored),
          );
          finish(pluginId, "saved");
          return res;
        })
        .catch((cause: unknown) => {
          if (isAssignmentPersisted(cause)) {
            commit(model, isClassRef(model) ? undefined : model);
          }
          finish(pluginId, "error", cause);
        });
    },
    [begin, finish, mutate],
  );

  const toggleRouting = useCallback(
    async (pluginId: string, next: boolean) => {
      const value = next ? "true" : "false";
      begin(pluginId);
      await updateInstalledPluginConfig(pluginId, {
        model_routing: value,
      })
        .then((res) => {
          // Stored either way; the reactivation behind it may still fail.
          mutate((current) =>
            current
              ? {
                  ...current,
                  assignments: current.assignments.map((assignment) =>
                    assignment.pluginId === pluginId
                      ? { ...assignment, modelRouting: value }
                      : assignment,
                  ),
                }
              : (current as unknown as ProvidersResponse),
          );
          if (res.updated?.status === "errored") {
            throw new ApiError(
              200,
              `PATCH installed/${pluginId}/config: left errored`,
              JSON.stringify({ code: "runtime.agent_inactive" }),
            );
          }
          finish(pluginId, "saved");
          return res;
        })
        .catch((cause: unknown) => finish(pluginId, "error", cause));
    },
    [begin, finish, mutate],
  );

  const failure = (
    <ErrorBlock
      title={t("provider.pane")}
      error={resource.error}
      what={
        resource.error instanceof ApiError && resource.error.code
          ? undefined
          : t("provider.load_failed")
      }
      onRetry={() => void resource.reload()}
    />
  );

  if (resource.data === undefined) {
    return resource.loading ? <LoadingPanes /> : failure;
  }

  const {
    providers,
    assignments,
    vault_available: vaultAvailable,
  } = resource.data;

  return (
    <>
      {resource.error != null && !resource.loading && failure}
      {!vaultAvailable && (
        <InlineNotice tone="warn" title={t("provider.vault_title")}>
          {t("provider.vault_body")}
        </InlineNotice>
      )}
      <Pane flush title={t("provider.pane")} description={t("provider.hint")}>
        {[...providers].sort(byConnection).map((provider) => (
          <ProviderRow
            key={provider.id}
            provider={provider}
            now={now}
            onReload={resource.reload}
            onShowSubscriptions={onShowSubscriptions}
          />
        ))}
      </Pane>
      <LlmAssignments
        assignments={assignments}
        providers={providers}
        status={status}
        errors={errors}
        onApply={(pluginId, provider, model) =>
          void apply(pluginId, provider, model)
        }
        onToggleRouting={(pluginId, next) => void toggleRouting(pluginId, next)}
      />
    </>
  );
}
