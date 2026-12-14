"use client";

import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  DegradedSection,
  EmptyState,
  Field,
  Hint,
  Icon,
  Pane,
  ResultReceipt,
  Row,
  ScanVerdict,
  Select,
  Stack,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import {
  grantMcpToolToAgent,
  listMcpAgents,
  type McpGrantMatrixRow,
  type McpServerNode,
  revokeMcpGrant,
} from "@/lib/core/agent-builder";
import { ApiError } from "@/lib/core/api";
import { type Resource, useResource } from "@/lib/use-resource";

import { useBroadReachConfirm } from "../agents/shared/broad-reach";
import { McpError } from "./mcp-error";
import { toolState } from "./mcp-lib";

type GrantGroup = {
  key: string;
  kind: McpGrantMatrixRow["holderKind"];
  holder: string;
  sub: string | null;
  server: string;
  tools: McpGrantMatrixRow[];
};

function groupGrants(rows: readonly McpGrantMatrixRow[]): GrantGroup[] {
  const groups = new Map<string, GrantGroup>();
  for (const row of rows) {
    const sub =
      row.holderKind === "helper" || row.holderKind === "skill"
        ? row.helperName
        : null;
    const key = [
      row.holderKind,
      row.agentSlug ?? row.agentName ?? "",
      row.helperId ?? sub ?? "",
      row.serverId ?? row.serverName ?? "",
    ].join("|");
    const group = groups.get(key) ?? {
      key,
      kind: row.holderKind,
      holder: row.agentName ?? row.agentSlug ?? "?",
      sub,
      server: row.serverName ?? row.serverId ?? "?",
      tools: [],
    };
    group.tools.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

type GrantReceipt = {
  applied: number;
  skipped: { count: number; code: string }[];
  failed: number;
  /** The administrator declined the broad-reach confirmation; the run stopped. */
  declined: boolean;
};

const HTTP_CONFLICT = 409;
/** Receipt code of the tools left out after a declined confirmation. */
const DECLINED = "broad_reach_declined";

function ReleaseForm({
  servers,
  grants,
  initialServer,
}: {
  servers: McpServerNode[];
  grants: Resource<McpGrantMatrixRow[]>;
  initialServer: string | undefined;
}) {
  const t = useTranslations("mcp");
  const tr = useTranslations("agent_reach");
  const broadReach = useBroadReachConfirm();
  const mcpAgents = useResource(
    () => listMcpAgents().then((r) => r.agents),
    [],
  );
  const [pickedAgent, setPickedAgent] = useState("");
  const [serverId, setServerId] = useState(initialServer ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const [receipt, setReceipt] = useState<GrantReceipt>();

  const agent = pickedAgent || mcpAgents.data?.[0]?.slug || "";
  const agentName =
    mcpAgents.data?.find((entry) => entry.slug === agent)?.name ?? agent;
  const server = servers.find((entry) => entry.id === serverId);
  const granted = new Set(
    (grants.data ?? [])
      .filter(
        (row) =>
          row.holderKind === "agent" &&
          row.agentSlug === agent &&
          row.serverId === serverId,
      )
      .map((row) => row.toolName),
  );
  const tools = (server?.discoveredTools ?? []).map((tool) => ({
    tool,
    state: toolState(tool),
  }));
  const open = tools.filter((entry) => !granted.has(entry.tool.name));

  const grantOne = async (toolName: string) => {
    setBusy(toolName);
    setError(undefined);
    setReceipt(undefined);
    await broadReach
      .guard(agentName, (confirm) =>
        grantMcpToolToAgent(agent, serverId, toolName, {
          confirmBroadReach: confirm,
        }),
      )
      .then(grants.reload)
      .catch((cause: unknown) => setError(cause));
    setBusy(null);
  };

  /**
   * One tool after the other: the first grant that makes the reach broad asks
   * once; declining stops the run (#2054). A tool the server refuses with 409
   * (e.g. a verdict that changed since the list loaded) is skipped.
   */
  const grantAll = async () => {
    setBusy("all");
    setError(undefined);
    setReceipt(undefined);
    const skipped = new Map<string, number>();
    const skip = (code: string) =>
      skipped.set(code, (skipped.get(code) ?? 0) + 1);
    for (const entry of open.filter((item) => item.state.blocked)) {
      skip(entry.state.verdict);
    }
    const allowed = open.filter((entry) => !entry.state.blocked);
    let applied = 0;
    let failed = 0;
    let declined = false;
    let firstError: unknown;
    for (const [index, entry] of allowed.entries()) {
      const outcome = await broadReach
        .guard(agentName, (confirm) =>
          grantMcpToolToAgent(agent, serverId, entry.tool.name, {
            confirmBroadReach: confirm,
          }),
        )
        .then((done) => (done ? "applied" : "declined"))
        .catch((cause: unknown) => {
          if (cause instanceof ApiError && cause.status === HTTP_CONFLICT) {
            skip(cause.code ?? "conflict");
            return "skipped";
          }
          firstError ??= cause;
          return "failed";
        });
      if (outcome === "applied") applied += 1;
      if (outcome === "failed") failed += 1;
      if (outcome === "declined") {
        declined = true;
        for (let rest = index; rest < allowed.length; rest += 1) skip(DECLINED);
        break;
      }
    }
    setReceipt({
      applied,
      skipped: [...skipped].map(([code, count]) => ({ code, count })),
      failed,
      declined,
    });
    setError(firstError);
    await grants.reload();
    setBusy(null);
  };

  return (
    <Pane title={t("grant.title")} description={t("grant.description")}>
      {broadReach.dialog}
      <Stack>
        {Boolean(mcpAgents.error) && !mcpAgents.data && (
          <DegradedSection
            title={t("grant.agent")}
            reason={t("error.agents_failed")}
            onRetry={() => void mcpAgents.reload()}
          />
        )}
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-12 max-md:grid-cols-1">
          <Field label={t("grant.agent")}>
            <Select
              value={agent}
              disabled={!mcpAgents.data?.length}
              onChange={setPickedAgent}
              options={(mcpAgents.data ?? []).map((entry) => ({
                value: entry.slug,
                label: entry.name,
              }))}
            />
          </Field>
          <Field label={t("field.server")}>
            <Select
              value={serverId}
              placeholder={t("grant.pick_server")}
              onChange={(value) => {
                setServerId(value);
                setReceipt(undefined);
              }}
              options={servers.map((entry) => ({
                value: entry.id,
                label: entry.name,
              }))}
            />
          </Field>
        </div>
        {!server && <Hint>{t("grant.pick_hint")}</Hint>}
        {server && tools.length === 0 && <Hint>{t("grant.no_tools")}</Hint>}
        {tools.length > 0 && (
          <>
            <TableScroll>
              <Table>
                <thead>
                  <tr>
                    <Th>{t("column.tool")}</Th>
                    <Th>{t("column.verdict")}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {tools.map(({ tool, state }) => (
                    <tr key={tool.name}>
                      <Td strong>
                        <Code>{tool.name}</Code>
                      </Td>
                      <Td>
                        <ScanVerdict
                          verdict={state.verdict}
                          acknowledged={state.acknowledged}
                          stale={state.stale}
                        />
                      </Td>
                      <Td align="right">
                        {granted.has(tool.name) && (
                          <Status tone="ok">{t("grant.granted")}</Status>
                        )}
                        {!granted.has(tool.name) && state.blocked && (
                          <Hint>
                            {state.needsAcknowledgement
                              ? t("grant.blocked_acknowledgement")
                              : t("grant.blocked_scan")}
                          </Hint>
                        )}
                        {!granted.has(tool.name) && !state.blocked && (
                          <Button
                            size={32}
                            loading={busy === tool.name}
                            disabled={!agent || busy === "all"}
                            onClick={() => void grantOne(tool.name)}
                          >
                            {t("button.grant")}
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableScroll>
            <Row>
              <Button
                variant="primary"
                size={32}
                loading={busy === "all"}
                disabled={!agent || open.length === 0}
                onClick={() => void grantAll()}
              >
                {t("button.grant_all")}
              </Button>
              <Hint>{t("grant.gate_hint")}</Hint>
            </Row>
          </>
        )}
        {receipt && (
          <ResultReceipt
            applied={t("grant.receipt_applied", { count: receipt.applied })}
            skipped={
              receipt.skipped.length > 0
                ? t("grant.receipt_skipped", {
                    count: receipt.skipped.reduce(
                      (sum, entry) => sum + entry.count,
                      0,
                    ),
                  })
                : undefined
            }
            failed={
              receipt.failed > 0
                ? t("grant.receipt_failed", { count: receipt.failed })
                : undefined
            }
            reasons={receipt.skipped}
            note={receipt.declined ? tr("declined_rest") : undefined}
          />
        )}
        {Boolean(error) && <McpError error={error} />}
      </Stack>
    </Pane>
  );
}

function GrantToolRow({
  row,
  onChanged,
}: {
  row: McpGrantMatrixRow;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("mcp");
  const revocable = row.holderKind === "agent" || row.holderKind === "helper";
  return (
    <tr>
      <Td className="pl-40">
        <Code color="text">{row.toolName}</Code>
      </Td>
      <Td colSpan={2}>
        {row.blocked ? (
          <Status tone="down">{t("grant.state_blocked")}</Status>
        ) : row.notYetScanned ? (
          <Status tone="warn">{t("grant.state_unscanned")}</Status>
        ) : (
          <Status tone="ok">{t("grant.state_active")}</Status>
        )}
      </Td>
      <Td align="right">
        {revocable ? (
          <ConfirmAction
            level={1}
            tone="warn"
            title={t("confirm.revoke_grant_title", { tool: row.toolName })}
            confirmLabel={t("button.revoke")}
            onConfirm={() => revokeMcpGrant(row.grantId).then(onChanged)}
            trigger={({ start, busy }) => (
              <Button variant="ghost" size={32} loading={busy} onClick={start}>
                {t("button.revoke")}
              </Button>
            )}
          >
            <Hint>
              {t("confirm.revoke_grant_text", {
                holder: row.helperName ?? row.agentName ?? "?",
              })}
            </Hint>
          </ConfirmAction>
        ) : (
          <Hint>{t(`grant.manage_${row.holderKind}`)}</Hint>
        )}
      </Td>
    </tr>
  );
}

function GrantMatrix({ grants }: { grants: Resource<McpGrantMatrixRow[]> }) {
  const t = useTranslations("mcp");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  if (grants.error && !grants.data) {
    return (
      <DegradedSection
        title={t("grant.matrix_title")}
        reason={t("error.grants_failed")}
        onRetry={() => void grants.reload()}
      />
    );
  }
  if (grants.data?.length === 0) {
    return <EmptyState message={t("empty.no_grants")} />;
  }

  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };

  return (
    <Pane flush title={t("grant.matrix_title")}>
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th>{t("column.holder")}</Th>
              <Th>{t("column.server")}</Th>
              <Th>{t("column.tools")}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {!grants.data && <TableSkeletonRows rows={3} columns={4} />}
            {groupGrants(grants.data ?? []).map((group) => {
              const expanded = open.has(group.key);
              return (
                <Fragment key={group.key}>
                  <Tr onClick={() => toggle(group.key)}>
                    <Td strong>
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle(group.key);
                        }}
                        className="inline-flex cursor-pointer items-center gap-8 border-0 bg-transparent p-0 text-left font-medium text-ink"
                      >
                        <Icon
                          name={expanded ? "chevron-down" : "chevron-right"}
                          size={14}
                          className="text-meta"
                        />
                        {group.holder}
                        {group.sub && ` · ${group.sub}`}
                      </button>
                      <Hint className="ml-8 font-normal">
                        {t(`grant.kind_${group.kind}`)}
                      </Hint>
                    </Td>
                    <Td>{group.server}</Td>
                    <Td>{group.tools.length}</Td>
                    <Td />
                  </Tr>
                  {expanded &&
                    group.tools.map((row) => (
                      <GrantToolRow
                        key={row.grantId}
                        row={row}
                        onChanged={grants.reload}
                      />
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
    </Pane>
  );
}

export function GrantsPane({
  initialServer,
  servers,
  grants,
}: {
  initialServer: string | undefined;
  servers: Resource<McpServerNode[]>;
  grants: Resource<McpGrantMatrixRow[]>;
}) {
  const t = useTranslations("mcp");
  const enabled = (servers.data ?? []).filter(
    (server) => server.status === "enabled",
  );
  return (
    <Stack gap={24}>
      {servers.error && !servers.data ? (
        <DegradedSection
          title={t("grant.title")}
          reason={t("error.servers_failed")}
          onRetry={() => void servers.reload()}
        />
      ) : (
        <ReleaseForm
          servers={enabled}
          grants={grants}
          initialServer={initialServer}
        />
      )}
      <GrantMatrix grants={grants} />
    </Stack>
  );
}
