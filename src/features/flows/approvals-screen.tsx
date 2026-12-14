"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Button,
  EmptyState,
  ErrorBlock,
  Hint,
  Page,
  PageHeader,
  Pane,
  Row,
  Skeleton,
  Stack,
  Status,
  UndoToast,
  useNow,
} from "@/components/ui";
import {
  listConductorRuns,
  listConductorWorkflows,
  respondToAwait,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { apiCode, type FlowAwait, listFlowAwaits } from "./api";
import { useClickGuard } from "./use-click-guard";
import { useWhen } from "./when";

const CHANNEL_LABEL: Record<string, string> = {
  teams: "Teams",
  telegram: "Telegram",
  discord: "Discord",
  whatsapp: "WhatsApp",
};

const HOUR = 3_600_000;

/** `GET /awaits/pending` answers with the oldest 100 at most. */
const LIST_LIMIT = 100;

function overdueHours(iso: string, now: number): number {
  return Math.max(1, Math.round((now - new Date(iso).getTime()) / HOUR));
}

/** Which workflow owns which run. The awaits endpoint does not say. */
async function runOwners(): Promise<Map<string, string>> {
  const { workflows } = await listConductorWorkflows();
  const owners = new Map<string, string>();
  await Promise.all(
    workflows
      .filter((workflow) => workflow.activeVersionId !== null)
      .map(async (workflow) => {
        await listConductorRuns(workflow.slug)
          .then(({ runs }) => {
            for (const run of runs) owners.set(run.id, workflow.name);
            return runs;
          })
          .catch(() => undefined);
      }),
  );
  return owners;
}

function Deadline({ iso }: { iso: string }) {
  const t = useTranslations("approvals");
  const format = useFormatter();
  const when = useWhen("approvals");
  const now = useNow(60_000);
  if (now === null) return null;
  const remaining = new Date(iso).getTime() - now;
  if (remaining <= 0) {
    return (
      <Status tone="warn">
        {t("deadline.overdue", { hours: overdueHours(iso, now) })}
      </Status>
    );
  }
  const hours = Math.round(remaining / HOUR);
  return (
    <span className="text-13 text-text">
      {hours < 12 && hours >= 1
        ? t("deadline.in_hours", { hours })
        : hours < 1
          ? t("deadline.in_minutes", {
              minutes: format.number(Math.ceil(remaining / 60_000)),
            })
          : t("deadline.at", { when: when(iso) })}
    </span>
  );
}

type Conflict = "gone" | "forbidden" | "failed";

function ApprovalCard({
  item,
  workflow,
  noted,
  onRespond,
}: {
  item: FlowAwait;
  workflow?: string;
  noted: boolean;
  onRespond: (approved: boolean) => Promise<void>;
}) {
  const t = useTranslations("approvals");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const holders = item.resolvedHolders ?? [];

  const respond = async (approved: boolean) => {
    setBusy(approved ? "approve" : "reject");
    await onRespond(approved);
    setBusy(null);
  };

  return (
    <Pane pad={16} gap={10}>
      <Stack>
        <div className="flex min-w-0 flex-wrap items-start justify-start gap-8">
          <span className="min-w-240 flex-1 text-16 leading-[1.45] text-ink">
            {item.message || item.stepId}
          </span>
          <Button
            variant="ghost"
            loading={busy === "reject"}
            disabled={busy !== null || noted}
            onClick={() => void respond(false)}
          >
            {t("button.reject")}
          </Button>
          <Button
            variant="primary"
            loading={busy === "approve"}
            disabled={busy !== null || noted}
            onClick={() => void respond(true)}
          >
            {t("button.approve")}
          </Button>
        </div>
        <Row gap={16}>
          <Hint>
            {workflow ? `${workflow} · ` : ""}
            <code className="bg-transparent font-mono text-13 text-text">
              {item.stepId}
            </code>
          </Hint>
          <Hint>
            {item.principalKind === "group"
              ? t("meta.to_group", { group: item.principalRef })
              : t("meta.to_user", { user: item.principalRef })}
          </Hint>
          {holders.length > 0 ? (
            <Hint>{t("meta.holders", { names: holders.join(", ") })}</Hint>
          ) : (
            <Status tone="warn">{t("meta.no_holder")}</Status>
          )}
          <Hint>{CHANNEL_LABEL[item.channelType] ?? item.channelType}</Hint>
          {item.deadlineAt && <Deadline iso={item.deadlineAt} />}
          <Hint>{t(`meta.quorum_${item.quorum}`)}</Hint>
        </Row>
        {item.unreachable && (
          <div>
            <Status tone="warn">{t("meta.unreachable")}</Status>
          </div>
        )}
        {noted && <Hint>{t("meta.answered_waiting")}</Hint>}
      </Stack>
    </Pane>
  );
}

/** Passed deadlines first, then steps nobody can answer. */
function attentionOf(
  items: readonly FlowAwait[],
  now: number | null,
  t: ReturnType<typeof useTranslations>,
): string | undefined {
  const overdue =
    now === null
      ? []
      : items
          .flatMap((item) => (item.deadlineAt ? [item.deadlineAt] : []))
          .filter((iso) => new Date(iso).getTime() <= now)
          .sort();
  const [oldest] = overdue;
  if (oldest !== undefined && now !== null) {
    return t("situation.overdue", {
      count: overdue.length,
      hours: overdueHours(oldest, now),
    });
  }
  const noHolder = items.filter(
    (item) => (item.resolvedHolders ?? []).length === 0,
  ).length;
  if (noHolder > 0) return t("situation.no_holder", { count: noHolder });
  const unreachable = items.filter((item) => item.unreachable).length;
  if (unreachable > 0)
    return t("situation.unreachable", { count: unreachable });
  return undefined;
}

/** Open human steps, oldest first. No polling; the list reloads on demand. */
export function ApprovalsScreen() {
  const t = useTranslations("approvals");
  const guard = useClickGuard();
  const now = useNow(60_000);
  const awaits = useResource(() => listFlowAwaits(), []);
  const owners = useResource(() => runOwners(), []);
  const [done, setDone] = useState<{ id: number; approved: boolean } | null>(
    null,
  );
  const [conflict, setConflict] = useState<{
    kind: Conflict;
    error: unknown;
  } | null>(null);
  const [noted, setNoted] = useState<ReadonlySet<string>>(new Set());

  const refresh = useCallback(() => {
    setConflict(null);
    void awaits.reload();
    void owners.reload();
  }, [awaits, owners]);

  const respond = async (item: FlowAwait, approved: boolean) => {
    if (!guard()) return;
    setConflict(null);
    await respondToAwait(item.id, { approved })
      .then(async (result) => {
        setDone({ id: Date.now(), approved });
        if (result.run.status === "waiting" && item.quorum === "all") {
          setNoted((current) => new Set(current).add(item.id));
        }
        await awaits.reload();
        return result;
      })
      .catch(async (error: unknown) => {
        const code = apiCode(error);
        const kind: Conflict =
          code === "conductor.await_not_pending"
            ? "gone"
            : code === "conductor.await_forbidden"
              ? "forbidden"
              : "failed";
        setConflict({ kind, error });
        // A stale entry must leave the list; the server state decides.
        if (kind === "gone") await awaits.reload();
      });
  };

  const sorted = [...(awaits.data ?? [])].sort((a, b) =>
    (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
  );

  return (
    <Page>
      <PageHeader
        title={t("title")}
        breadcrumbs={[
          { label: t("breadcrumb.flows") },
          { label: t("title"), href: "/flows/approvals" },
        ]}
        situation={
          awaits.data && awaits.error === undefined
            ? {
                context:
                  sorted.length >= LIST_LIMIT
                    ? t("situation.count_capped", { limit: LIST_LIMIT })
                    : t("situation.count", { count: sorted.length }),
                attention: attentionOf(sorted, now, t),
              }
            : undefined
        }
        description={t("description")}
        actions={
          <Button variant="ghost" icon="refresh" onClick={refresh}>
            {t("button.refresh")}
          </Button>
        }
      />
      {done && (
        <UndoToast
          key={done.id}
          message={t(done.approved ? "result.approved" : "result.rejected")}
          onExpire={() => setDone(null)}
        />
      )}
      {conflict && (
        <ErrorBlock
          error={conflict.error}
          what={
            conflict.kind === "gone"
              ? t("error.gone")
              : conflict.kind === "forbidden"
                ? t("error.forbidden")
                : undefined
          }
          todo={
            conflict.kind === "gone"
              ? t("error.gone_todo")
              : conflict.kind === "forbidden"
                ? t("error.forbidden_todo")
                : undefined
          }
        />
      )}
      {awaits.error !== undefined && awaits.data === undefined ? (
        <ErrorBlock
          title={t("error.load")}
          error={awaits.error}
          onRetry={() => void awaits.reload()}
        />
      ) : awaits.data === undefined ? (
        <Stack gap={12}>
          <Skeleton height={112} />
          <Skeleton height={112} />
        </Stack>
      ) : sorted.length === 0 ? (
        <EmptyState title={t("empty.title")} message={t("empty.message")} />
      ) : (
        <Stack gap={12}>
          {sorted.map((item) => (
            <ApprovalCard
              key={item.id}
              item={item}
              workflow={owners.data?.get(item.runId)}
              noted={noted.has(item.id)}
              onRespond={(approved) => respond(item, approved)}
            />
          ))}
        </Stack>
      )}
    </Page>
  );
}
