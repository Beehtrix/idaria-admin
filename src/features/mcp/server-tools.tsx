"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  EmptyState,
  Hint,
  Pane,
  Row,
  ScanAcknowledge,
  ScanVerdict,
  Stack,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import { RiskCode } from "@/features/skills/risk-codes";
import {
  acknowledgeMcpToolVerdict,
  type McpDiscoveredTool,
  type McpServerNode,
} from "@/lib/core/agent-builder";

import { McpError } from "./mcp-error";
import { toolState } from "./mcp-lib";
import { ToolTestModal } from "./tool-test-modal";

function ToolRow({
  server,
  tool,
  onChanged,
}: {
  server: McpServerNode;
  tool: McpDiscoveredTool;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("mcp");
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const state = toolState(tool);
  const codes = tool.verdict?.riskCodes ?? [];

  const acknowledge = async () => {
    setBusy(true);
    setError(undefined);
    await acknowledgeMcpToolVerdict(server.id, tool.name)
      .then(onChanged)
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  return (
    <tr>
      <Td strong className="min-w-220">
        <Code>{tool.name}</Code>
        {tool.description && (
          <Hint className="mt-2 line-clamp-2 block font-normal">
            {tool.description}
          </Hint>
        )}
        {tool.outputSchema && (
          <Hint className="mt-2 block font-normal">
            {t("tool.structured_output")}
          </Hint>
        )}
      </Td>
      <Td>
        <Row gap={8}>
          {codes.length === 0 && <Hint>–</Hint>}
          {codes.map((code) => (
            <RiskCode
              key={code}
              code={code}
              danger={state.verdict === "high_risk"}
            />
          ))}
        </Row>
      </Td>
      <Td>
        <ScanVerdict
          verdict={state.verdict}
          acknowledged={state.acknowledged}
          stale={state.stale}
        />
      </Td>
      <Td>
        <Row gap={8}>
          {state.needsAcknowledgement && (
            <ScanAcknowledge
              verdict={state.verdict}
              busy={busy}
              onAcknowledge={() => void acknowledge()}
            />
          )}
          <Button
            variant="ghost"
            size={32}
            disabled={server.status === "disabled"}
            onClick={() => setTesting(true)}
          >
            {t("button.test")}
          </Button>
        </Row>
        {Boolean(error) && <McpError error={error} className="mt-8" />}
        {testing && (
          <ToolTestModal
            serverId={server.id}
            tool={tool}
            onClose={() => setTesting(false)}
          />
        )}
      </Td>
    </tr>
  );
}

export function ServerTools({
  server,
  discovering,
  onDiscover,
  onChanged,
}: {
  server: McpServerNode;
  discovering: boolean;
  onDiscover: () => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("mcp");
  const tools = server.discoveredTools;

  if (tools.length === 0) {
    return (
      <EmptyState
        message={t("empty.no_tools")}
        action={
          <div>
            <Button size={32} loading={discovering} onClick={onDiscover}>
              {t("button.discover")}
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <Stack gap={8}>
      <Pane
        flush
        title={t("tool.title", { count: tools.length })}
        actions={
          <Button
            variant="ghost"
            size={32}
            loading={discovering}
            onClick={onDiscover}
          >
            {t("button.discover")}
          </Button>
        }
      >
        <TableScroll>
          <Table rowHeight={52} className="min-w-860">
            <thead>
              <tr>
                <Th>{t("column.tool")}</Th>
                <Th>{t("column.risk_codes")}</Th>
                <Th>{t("column.verdict")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <ToolRow
                  key={tool.name}
                  server={server}
                  tool={tool}
                  onChanged={onChanged}
                />
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Pane>
      {server.status === "disabled" && <Hint>{t("tool.test_disabled")}</Hint>}
    </Stack>
  );
}
