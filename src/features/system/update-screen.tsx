"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  ErrorBlock,
  Fact,
  FactGrid,
  Hint,
  InlineNotice,
  Page,
  PageHeader,
  Pane,
  Pre,
  Skeleton,
  Stack,
  Status,
  type StatusTone,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import {
  ApiError,
  getUpdateHistory,
  getUpdateStatus,
  triggerUpdate,
  type UpdateAuditEntry,
  type UpdateStatus,
} from "@/lib/core/api";
import { trackResourceLoad } from "@/lib/resource-activity";

import {
  decodeFailure,
  deriveOutcome,
  type InflightUpdate,
} from "./update-failure";
import { manualTargetHint, manualUpdateTarget } from "./update-manual";
import { type PollingInfo, UpdateProgressModal } from "./update-progress-modal";

const IDLE_POLL_MS = 30_000;
const ACTIVE_POLL_MS = 4_000;
const INFLIGHT_KEY = "idaria.adminUpdate.inflight";
const INFLIGHT_TTL_MS = 60 * 60_000;

const KNOWN_ERRORS = new Set([
  "confirmation_mismatch",
  "invalid_target_version",
  "updater_not_configured",
  "audit_unavailable",
  "update_in_progress",
  "already_on_target",
  "updater_unreachable",
  "updater_rejected",
  "audit_write_failed",
]);

function readInflight(): InflightUpdate | null {
  try {
    const raw = window.localStorage.getItem(INFLIGHT_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<InflightUpdate> | null;
    if (
      typeof parsed?.target !== "string" ||
      typeof parsed.startedAt !== "number"
    ) {
      return null;
    }
    if (Date.now() - parsed.startedAt > INFLIGHT_TTL_MS) {
      window.localStorage.removeItem(INFLIGHT_KEY);
      return null;
    }
    return {
      target: parsed.target,
      previous: parsed.previous ?? null,
      startedAt: parsed.startedAt,
    };
  } catch {
    return null;
  }
}

function writeInflight(value: InflightUpdate | null): void {
  try {
    if (value === null) window.localStorage.removeItem(INFLIGHT_KEY);
    else window.localStorage.setItem(INFLIGHT_KEY, JSON.stringify(value));
  } catch {
    // Without storage the dialog just does not survive a reload.
  }
}

const OUTCOME_TONE: Record<UpdateAuditEntry["outcome"], StatusTone> = {
  requested: "neutral",
  succeeded: "ok",
  failed: "down",
};

function StatusLine({ status }: { status: UpdateStatus }) {
  const t = useTranslations("system_update");
  const lines: React.ReactNode[] = [];
  if (status.updateAvailable && status.latest) {
    lines.push(
      <Status key="available" tone="warn">
        {t("status.available", { version: status.latest.tag })}
      </Status>,
    );
  }
  if (
    !status.updateAvailable &&
    status.current.source === "release" &&
    status.latest !== null &&
    !status.check.stale
  ) {
    lines.push(
      <Status key="current" tone="ok">
        {t("status.up_to_date")}
      </Status>,
    );
  }
  if (
    status.latest === null ||
    (!status.updateAvailable && status.current.source !== "release")
  ) {
    lines.push(
      <Status key="unknown" tone="neutral">
        {t("status.unknown")}
      </Status>,
    );
  }
  if (status.check.stale) {
    lines.push(<Hint key="stale">{t("status.stale")}</Hint>);
  }
  return lines.length > 0 ? <Stack gap={4}>{lines}</Stack> : null;
}

function ManualInstructions({
  status,
  webUiApp,
}: {
  status: UpdateStatus;
  webUiApp?: string;
}) {
  const t = useTranslations("system_update");
  const target = manualUpdateTarget(status);
  const targetHint = manualTargetHint(status);
  const version = target ?? "vX.Y.Z";
  const onFly = status.platform?.kind === "fly";
  const middlewareApp = status.platform?.appName ?? "<middleware-app>";
  const uiApp = webUiApp ?? "<web-ui-app>";
  const flyCommand = [
    `fly deploy --app ${middlewareApp} --config fly/middleware.fly.toml \\`,
    `  --image ghcr.io/byte5ai/idaria-middleware:${version}`,
    `fly deploy --app ${uiApp} --config fly/web-ui.fly.toml \\`,
    `  --image ghcr.io/byte5ai/idaria-web-ui:${version}`,
  ].join("\n");

  return (
    <Pane title={t("manual.pane")} description={t("manual.hint")}>
      <Stack>
        {targetHint !== null && <Hint>{t(`manual.${targetHint}`)}</Hint>}
        <Stack gap={6}>
          <span className="text-13 font-medium text-meta">
            {t("manual.compose")}
          </span>
          <Pre>
            {`IDARIA_VERSION=${version} docker compose -f docker-compose.yaml [-f docker-compose.OVERLAY.yaml …] up -d`}
          </Pre>
          <Hint>{t("manual.compose_hint")}</Hint>
        </Stack>
        <Stack gap={6}>
          <span className="text-13 font-medium text-meta">
            {t("manual.fly")}
          </span>
          <Pre>{flyCommand}</Pre>
          {onFly && <Hint>{t("manual.fly_order")}</Hint>}
          {onFly && <Hint>{t("manual.fly_pin")}</Hint>}
        </Stack>
        <Hint>
          {t.rich("manual.docs", {
            code: (chunks) => <Code color="text">{chunks}</Code>,
          })}
        </Hint>
      </Stack>
    </Pane>
  );
}

export function UpdateScreen({ webUiApp }: { webUiApp?: string }) {
  const t = useTranslations("system_update");
  const tSystem = useTranslations("system");

  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [history, setHistory] = useState<UpdateAuditEntry[]>([]);
  const [loadError, setLoadError] = useState<unknown>(undefined);
  // The history is read after the status; its failure is its own, so the
  // status shown stays current and the history pane says what went wrong.
  const [historyError, setHistoryError] = useState<unknown>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [triggerError, setTriggerError] = useState<unknown>(undefined);
  const [inflight, setInflight] = useState<InflightUpdate | null>(null);
  const [polling, setPolling] = useState<Omit<PollingInfo, "intervalMs">>({
    lastAttemptAt: null,
    lastOkAt: null,
    attempts: 0,
  });

  const dismissed = useRef<{
    target: string;
    startedAt: string | null;
  } | null>(null);
  const awaiting = useRef(false);
  const awaitingRestart = inflight !== null;

  useEffect(() => {
    awaiting.current = awaitingRestart;
  }, [awaitingRestart]);

  useEffect(() => {
    // Deferred: the server render knows no local storage.
    queueMicrotask(() => {
      const remembered = readInflight();
      if (remembered !== null) setInflight(remembered);
    });
  }, []);

  const load = useCallback(async (refresh = false) => {
    const attemptAt = Date.now();
    let okAt: number | null = null;
    await getUpdateStatus(refresh)
      .then(async (next) => {
        okAt = Date.now();
        setStatus(next);
        setLoadError(undefined);
        if (next.auditAvailable) {
          await getUpdateHistory()
            .then((trail) => {
              setHistory(trail.entries);
              setHistoryError(undefined);
            })
            .catch((cause: unknown) => setHistoryError(cause));
        }
        return next;
      })
      .catch((cause: unknown) => {
        // The middleware is meant to vanish during the restart.
        if (!awaiting.current) setLoadError(cause);
      })
      .finally(() => {
        setPolling((current) => ({
          lastAttemptAt: attemptAt,
          attempts: current.attempts + 1,
          lastOkAt: okAt ?? current.lastOkAt,
        }));
      });
  }, []);

  const updating = status?.executor.state === "updating";
  const active = awaitingRestart || updating;

  useEffect(() => {
    void trackResourceLoad(load());
    const timer = setInterval(
      () => void load(),
      active ? ACTIVE_POLL_MS : IDLE_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [load, active]);

  // An update from another browser shows up as the sidecar being busy.
  useEffect(() => {
    if (inflight !== null || status?.executor.state !== "updating") return;
    const target = status.executor.targetVersion;
    if (typeof target !== "string" || target.length === 0) return;
    const gone = dismissed.current;
    if (
      gone !== null &&
      gone.target === target &&
      gone.startedAt === (status.executor.startedAt ?? null)
    ) {
      return;
    }
    const started =
      typeof status.executor.startedAt === "string"
        ? Date.parse(status.executor.startedAt)
        : Number.NaN;
    const adopted: InflightUpdate = {
      target,
      previous: status.executor.previousVersion ?? status.current.version,
      startedAt: Number.isNaN(started) ? Date.now() : started,
    };
    setInflight(adopted);
    writeInflight(adopted);
  }, [inflight, status]);

  const outcome =
    inflight === null ? "running" : deriveOutcome(status, inflight);
  const target = status?.latest?.tag ?? "";
  const startedAtSidecar = status?.executor.startedAt ?? null;

  const closeDialog = useCallback(() => {
    if (inflight !== null) {
      dismissed.current = {
        target: inflight.target,
        startedAt: startedAtSidecar,
      };
    }
    setInflight(null);
    writeInflight(null);
    void load(true);
  }, [inflight, load, startedAtSidecar]);

  const reloadPage = useCallback(() => {
    writeInflight(null);
    window.location.reload();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  const trigger = async () => {
    setTriggerError(undefined);
    await triggerUpdate({ targetVersion: target, confirm: target })
      .then((result) => {
        const run: InflightUpdate = {
          target,
          previous: status?.current.version ?? null,
          startedAt: Date.now(),
        };
        setInflight(run);
        writeInflight(run);
        dismissed.current = null;
        setPolling({ attempts: 0, lastOkAt: null, lastAttemptAt: null });
        return result;
      })
      .catch((cause: unknown) => {
        setTriggerError(cause);
        // Keeps the dialog open; the readable text sits in its body.
        return Promise.reject();
      });
  };

  const triggerMessage = useMemo(() => {
    if (triggerError === undefined) return undefined;
    const code = triggerError instanceof ApiError ? triggerError.code : null;
    return code !== null && KNOWN_ERRORS.has(code)
      ? t(`error.${code}`)
      : t("error.generic");
  }, [t, triggerError]);

  const rolledBack = useMemo(() => {
    if (status?.executor.state !== "rolled_back" || awaitingRestart) {
      return null;
    }
    const decoded = decodeFailure(
      status.executor.failure,
      status.executor.error,
    );
    const from = status.executor.targetVersion ?? "?";
    const to = status.current.version;
    switch (decoded.kind) {
      case "never_reachable":
        return t("rollback.never_reachable", { from, to });
      case "version_never_matched":
        return t("rollback.version", {
          from,
          to,
          observed: decoded.observedVersion,
        });
      case "replace":
        return t("rollback.replace", {
          from,
          to,
          service: decoded.service ?? "?",
        });
      default:
        return t("rollback.generic", { message: decoded.message });
    }
  }, [awaitingRestart, status, t]);

  const executor = status?.executor;
  const executorReady = executor?.configured === true && executor.reachable;
  const canTrigger =
    status?.updateAvailable === true &&
    executorReady &&
    status.auditAvailable &&
    !updating &&
    !awaitingRestart;

  const updaterValue = () => {
    if (!executor) return "—";
    if (!executor.configured) return t("fact.updater_none");
    const engine = executor.engine ?? "docker";
    return executor.reachable
      ? t("fact.updater_reachable", { engine })
      : t("fact.updater_unreachable", { engine });
  };

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: tSystem("crumb.system"), href: "/system/platform" },
          { label: tSystem("crumb.update"), href: "/system/update" },
        ]}
        actions={
          <>
            <Button
              variant="ghost"
              icon="refresh"
              loading={refreshing}
              onClick={() => void refresh()}
            >
              {refreshing ? t("page.checking") : t("page.check_now")}
            </Button>
            {canTrigger && (
              <ConfirmAction
                level={3}
                tone="down"
                width={520}
                title={t("confirm.title", { version: target })}
                confirmLabel={t("confirm.action", { version: target })}
                acknowledgeLabel={t("confirm.acknowledge")}
                typeLabel={t("confirm.type", { version: target })}
                typeValue={target}
                onConfirm={trigger}
                trigger={({ start }) => (
                  <Button
                    variant="primary"
                    onClick={() => {
                      setTriggerError(undefined);
                      start();
                    }}
                  >
                    {t("confirm.action", { version: target })}
                  </Button>
                )}
              >
                <Stack gap={8}>
                  <span className="text-14 leading-[1.5] text-text">
                    {t("confirm.warning")}
                  </span>
                  {executor?.pinPersisted === false && (
                    <span className="text-14 leading-[1.5] text-status-warning">
                      {t("confirm.pin")}
                    </span>
                  )}
                  {triggerMessage && (
                    <ErrorBlock error={triggerError} what={triggerMessage} />
                  )}
                </Stack>
              </ConfirmAction>
            )}
          </>
        }
      />

      {status === null && loadError !== undefined ? (
        <ErrorBlock
          title={t("page.title")}
          error={loadError}
          what={t("error.load_failed")}
          onRetry={() => void load(true)}
        />
      ) : (
        <Pane>
          {status === null ? (
            <FactGrid columns={3}>
              <Skeleton height={36} />
              <Skeleton height={36} />
              <Skeleton height={36} />
            </FactGrid>
          ) : (
            <Stack>
              <FactGrid columns={3}>
                <Fact label={t("fact.running")}>
                  {t(`fact.source_${status.current.source}`, {
                    version: status.current.version,
                  })}
                </Fact>
                <Fact label={t("fact.latest")}>
                  {status.latest ? (
                    <a
                      href={status.latest.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-ink no-underline hover:underline"
                    >
                      {status.latest.tag}
                    </a>
                  ) : (
                    t("fact.latest_unknown")
                  )}
                </Fact>
                <Fact label={t("fact.updater")}>{updaterValue()}</Fact>
                {executor?.state && executor.state !== "idle" && !updating && (
                  <Fact label={t("fact.state")}>
                    {t(`fact.state_${executor.state}`)}
                  </Fact>
                )}
                {status.platform?.kind === "desktop" && (
                  <Fact label={t("fact.platform")}>
                    {t("fact.platform_desktop")}
                  </Fact>
                )}
                {status.platform?.kind === "fly" && (
                  <Fact label={t("fact.platform")}>
                    {t("fact.platform_fly", {
                      app: status.platform.appName ?? "?",
                      machine: status.platform.machineId ?? "?",
                    })}
                  </Fact>
                )}
              </FactGrid>
              {!updating && <StatusLine status={status} />}
            </Stack>
          )}
        </Pane>
      )}

      {loadError !== undefined && status !== null && (
        <InlineNotice tone="warn" title={t("error.load_failed")}>
          {t("error.stale_state")}
        </InlineNotice>
      )}

      {executor?.configured === true && !executor.reachable && (
        <InlineNotice tone="down" title={t("notice.unreachable_title")}>
          {t("notice.unreachable_body", { message: executor.error ?? "" })}
        </InlineNotice>
      )}

      {executor?.configured === true && status?.auditAvailable === false && (
        <InlineNotice tone="warn" title={t("notice.audit_title")}>
          {t("notice.audit_body")}
        </InlineNotice>
      )}

      {updating && inflight === null && (
        <InlineNotice tone="info" title={t("notice.running_title")}>
          {t("notice.running_body")}
        </InlineNotice>
      )}

      {rolledBack !== null && (
        <InlineNotice tone="down" title={rolledBack}>
          {t("rollback.hint")}
        </InlineNotice>
      )}

      {status?.platform?.kind === "desktop" && (
        <InlineNotice tone="info" title={t("desktop.title")}>
          {t("desktop.body")}
        </InlineNotice>
      )}

      {status !== null &&
        !status.executor.configured &&
        status.platform?.kind !== "desktop" && (
          <ManualInstructions status={status} webUiApp={webUiApp} />
        )}

      {status?.auditAvailable === true && historyError !== undefined && (
        <ErrorBlock
          title={t("history.pane")}
          error={historyError}
          onRetry={() => void load(true)}
        />
      )}

      {status?.auditAvailable === true && history.length > 0 && (
        <Pane flush title={t("history.pane")}>
          <TableScroll>
            <Table>
              <thead>
                <tr>
                  <Th>{t("history.version")}</Th>
                  <Th>{t("history.result")}</Th>
                  <Th>{t("history.actor")}</Th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <Td strong>
                      {entry.fromVersion} → {entry.toVersion}
                    </Td>
                    <Td>
                      <Status tone={OUTCOME_TONE[entry.outcome]}>
                        {t(`history.outcome_${entry.outcome}`)}
                      </Status>
                    </Td>
                    <Td>{entry.actor}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        </Pane>
      )}

      {inflight !== null && (
        <UpdateProgressModal
          inflight={inflight}
          status={status}
          outcome={outcome}
          polling={{
            ...polling,
            intervalMs: active ? ACTIVE_POLL_MS : IDLE_POLL_MS,
          }}
          onClose={closeDialog}
          onReload={reloadPage}
        />
      )}
    </Page>
  );
}
