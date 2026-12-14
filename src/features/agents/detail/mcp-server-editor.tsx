"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  canAcknowledge,
  Checkbox,
  Code,
  ConfirmAction,
  ErrorBlock,
  Hint,
  InlineNotice,
  isReleaseBlocked,
  Pane,
  ScanAcknowledge,
  ScanVerdict,
  type ScanVerdictValue,
  Spacer,
  Stack,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import {
  acknowledgeMcpToolVerdict,
  type McpDiscoveredTool,
  type McpServerNode,
  parseMcpGrantErrorCode,
  replaceMcpToolAllowlist,
} from "@/lib/core/agent-builder";
import { serverErrorMessage } from "@/lib/core/api-error-message";

import { McpAuthSection } from "./mcp-auth-section";

function verdictOf(tool: McpDiscoveredTool): ScanVerdictValue {
  const verdict = tool.verdict;
  if (!verdict || verdict.notYetScanned) return "not_yet_scanned";
  return verdict.severity ?? "not_yet_scanned";
}

/** The acknowledgement counts only for the current tool content. */
function isAcked(tool: McpDiscoveredTool): boolean {
  return Boolean(
    tool.verdict?.acknowledged && !tool.verdict.acknowledgementStale,
  );
}

export function isGrantable(tool: McpDiscoveredTool): boolean {
  return !isReleaseBlocked(verdictOf(tool), isAcked(tool));
}

function riskTone(verdict: ScanVerdictValue) {
  return verdict === "high_risk" ? "text-status-danger" : "text-status-warning";
}

export function McpServerEditor({
  slug,
  server,
  granted,
  onChanged,
}: {
  slug: string;
  server: McpServerNode;
  granted: ReadonlySet<string>;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  const [selection, setSelection] = useState<ReadonlySet<string>>(
    () => new Set(granted),
  );
  const [busy, setBusy] = useState(false);
  const [acknowledging, setAcknowledging] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);

  const tools = server.discoveredTools;
  const added = [...selection].filter((name) => !granted.has(name)).length;
  const revoked = [...granted].filter((name) => !selection.has(name)).length;
  const dirty = added + revoked > 0;

  function grantError(cause: unknown): string {
    const code = parseMcpGrantErrorCode(cause);
    return code !== null
      ? t(`mcp.errors.${code}`)
      : t("mcp.errors.unknown", {
          detail:
            serverErrorMessage(cause) ??
            (cause instanceof Error ? cause.message : String(cause)),
        });
  }

  async function save() {
    setBusy(true);
    setError(null);
    setReceipt(null);
    await replaceMcpToolAllowlist(slug, server.id, [...selection].sort())
      .then(async (result) => {
        setReceipt(
          t("mcp.saved_summary", {
            granted: result.granted?.length ?? added,
            revoked: result.revoked?.length ?? revoked,
          }),
        );
        await onChanged();
      })
      .catch((cause: unknown) => setError(grantError(cause)));
    setBusy(false);
  }

  async function acknowledge(tool: string) {
    setAcknowledging(tool);
    setError(null);
    await acknowledgeMcpToolVerdict(server.id, tool)
      .then(() => onChanged())
      .catch((cause: unknown) => setError(grantError(cause)));
    setAcknowledging(null);
  }

  return (
    <Pane flush title={server.name} description={t("tool.server_hint")}>
      <div className="flex flex-col gap-16 p-16">
        <Stack>
          <McpAuthSection
            key={server.id}
            serverId={server.id}
            signInMode={t("tool.sign_in_mode_line", {
              mode: t(
                server.signInMode === "per_user"
                  ? "mcp.sign_in_mode.mode_per_user"
                  : "mcp.sign_in_mode.mode_service",
              ),
            })}
            manage={
              <TextLink href="/capabilities/mcp" icon="arrow-right">
                {t("tool.manage_in_mcp")}
              </TextLink>
            }
          />
          {server.signInMode === "per_user" && (
            <Hint>{t("mcp.sign_in_mode.per_user_fail_closed")}</Hint>
          )}
          <InlineNotice
            tone="info"
            icon="shield"
            title={t("tool.fail_closed_title")}
          >
            {t("tool.fail_closed_body")}
          </InlineNotice>
        </Stack>
      </div>
      {tools.length === 0 ? (
        <div className="px-16 pb-16">
          <Hint>{t("mcp.no_tools")}</Hint>
        </div>
      ) : (
        <TableScroll>
          <Table rowHeight={44}>
            <thead>
              <tr>
                <Th className="w-40" />
                <Th className="w-140">{t("tool.tool")}</Th>
                <Th>{t("tool.description")}</Th>
                <Th className="w-180">{t("tool.risk_codes")}</Th>
                <Th className="w-150">{t("tool.verdict")}</Th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => {
                const verdict = verdictOf(tool);
                const checked = selection.has(tool.name);
                // Revoking is always possible; only a new grant is gated.
                const blocked = !isGrantable(tool) && !checked;
                const codes = tool.verdict?.riskCodes ?? [];
                return (
                  <tr key={tool.name}>
                    <Td strong>
                      <Checkbox
                        aria-label={t("mcp.tool_aria", { tool: tool.name })}
                        checked={checked}
                        disabled={blocked || busy}
                        onChange={(event) =>
                          setSelection((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(tool.name);
                            else next.delete(tool.name);
                            return next;
                          })
                        }
                      />
                    </Td>
                    <Td>
                      <Code size={13}>{tool.name}</Code>
                    </Td>
                    <Td>
                      <span className="text-13">{tool.description}</span>
                    </Td>
                    <Td>
                      {codes.length === 0 ? (
                        <span className="text-dim">–</span>
                      ) : (
                        <span className="inline-flex flex-wrap gap-x-6">
                          {codes.map((code) => (
                            <code
                              key={code}
                              className={`bg-transparent font-mono text-11 ${riskTone(verdict)}`}
                            >
                              {code}
                            </code>
                          ))}
                        </span>
                      )}
                    </Td>
                    <Td>
                      <div className="flex flex-col items-start gap-4">
                        {canAcknowledge(verdict) && !isAcked(tool) && (
                          <ScanVerdict verdict={verdict} />
                        )}
                        <ScanAcknowledge
                          verdict={verdict}
                          acknowledged={isAcked(tool)}
                          busy={acknowledging === tool.name}
                          onAcknowledge={() => void acknowledge(tool.name)}
                        />
                      </div>
                      {tool.verdict?.acknowledgementStale && (
                        <span className="text-12 text-meta">
                          {t("tool.acknowledgement_stale")}
                        </span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableScroll>
      )}
      {error && (
        <div className="px-16 pt-12">
          <ErrorBlock what={error} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-10 border-t border-t-line px-16 py-12">
        <Button
          size={32}
          variant="ghost"
          disabled={busy || tools.length === 0}
          onClick={() =>
            setSelection(
              new Set(
                tools
                  .filter(
                    (tool) => isGrantable(tool) || selection.has(tool.name),
                  )
                  .map((tool) => tool.name),
              ),
            )
          }
        >
          {t("mcp.select_all_grantable")}
        </Button>
        <Button
          size={32}
          variant="ghost"
          disabled={busy || !dirty}
          onClick={() => setSelection(new Set(granted))}
        >
          {t("mcp.discard_draft")}
        </Button>
        <Spacer />
        <Hint>
          {receipt ?? t("tool.pending_summary", { granted: added, revoked })}
        </Hint>
        <Button
          size={32}
          variant="primary"
          disabled={!dirty}
          loading={busy}
          onClick={() => void save()}
        >
          {t("mcp.save")}
        </Button>
        {granted.size > 0 && (
          <ConfirmAction
            level={1}
            tone="warn"
            title={t("mcp.unassign_title")}
            confirmLabel={t("mcp.unassign_confirm")}
            onConfirm={() =>
              replaceMcpToolAllowlist(slug, server.id, []).then(() =>
                onChanged(),
              )
            }
            trigger={({ start, busy: revoking }) => (
              <Button
                size={32}
                variant="danger"
                disabled={busy}
                loading={revoking}
                onClick={start}
              >
                {t("tool.revoke_server")}
              </Button>
            )}
          >
            {t("mcp.unassign_body", {
              count: granted.size,
              server: server.name,
            })}
          </ConfirmAction>
        )}
      </div>
    </Pane>
  );
}
