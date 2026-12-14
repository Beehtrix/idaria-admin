"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  DegradedSection,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  isReleaseBlocked,
  Modal,
  Pane,
  ScanVerdict,
  Select,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import {
  bindSkillContract,
  listMcpServers,
  listSkillToolBindings,
  type McpDiscoveredTool,
  type McpServerNode,
  type SkillContractBinding,
  unbindSkillContract,
} from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

import { SkillError } from "./skill-error";
import { toVerdict } from "./verdict";

function toolGate(tool: McpDiscoveredTool) {
  const v = tool.verdict;
  const verdict = v?.notYetScanned ? "not_yet_scanned" : toVerdict(v?.severity);
  const stale = Boolean(v?.acknowledgementStale);
  const acknowledged = Boolean(v?.acknowledged) && !stale;
  return {
    verdict,
    stale,
    acknowledged,
    blocked: isReleaseBlocked(verdict, acknowledged),
  };
}

function BindModal({
  skillId,
  contract,
  servers,
  onClose,
  onBound,
}: {
  skillId: string;
  contract: string;
  servers: McpServerNode[];
  onClose: () => void;
  onBound: () => Promise<void>;
}) {
  const t = useTranslations("skills");
  const tGlobal = useTranslations("global");
  const [serverId, setServerId] = useState("");
  const [toolName, setToolName] = useState("");
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const server = servers.find((entry) => entry.id === serverId);

  const bind = async () => {
    setBusy(true);
    setError(undefined);
    await bindSkillContract(skillId, contract, {
      mcpServerId: serverId,
      toolName,
    })
      .then(onBound)
      .then(onClose)
      .catch((cause: unknown) => {
        setError(cause);
        setArmed(false);
      });
    setBusy(false);
  };

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      width={520}
      title={t("contract.bind_title", { contract })}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant={armed ? "danger" : "primary"}
            loading={busy}
            disabled={!serverId || !toolName}
            onClick={() => (armed ? void bind() : setArmed(true))}
          >
            {armed ? t("button.bind_confirm") : t("button.bind")}
          </Button>
        </>
      }
    >
      <Stack>
        {servers.length === 0 ? (
          <InlineNotice
            tone="info"
            title={t("contract.no_servers")}
            actions={
              <TextLink href="/capabilities/mcp">
                {t("contract.open_mcp")}
              </TextLink>
            }
          />
        ) : (
          <Field label={t("field.server")} required>
            <Select
              value={serverId}
              placeholder={t("contract.pick_server")}
              onChange={(value) => {
                setServerId(value);
                setToolName("");
                setArmed(false);
              }}
              options={servers.map((entry) => ({
                value: entry.id,
                label: entry.name,
              }))}
            />
          </Field>
        )}
        {server && server.discoveredTools.length === 0 && (
          <Hint>{t("contract.no_tools")}</Hint>
        )}
        {server && server.discoveredTools.length > 0 && (
          <Field
            label={t("field.tool")}
            required
            hint={t("contract.tool_hint")}
          >
            <Select
              value={toolName}
              placeholder={t("contract.pick_tool")}
              searchable
              onChange={(value) => {
                setToolName(value);
                setArmed(false);
              }}
              options={server.discoveredTools.map((tool) => {
                const gate = toolGate(tool);
                return {
                  value: tool.name,
                  label: tool.name,
                  text: tool.name,
                  mono: true,
                  disabled: gate.blocked,
                  description: (
                    <ScanVerdict
                      verdict={gate.verdict}
                      acknowledged={gate.acknowledged}
                      stale={gate.stale}
                    />
                  ),
                };
              })}
            />
          </Field>
        )}
        {armed && server && (
          <InlineNotice tone="warn" title={t("contract.bind_warning_title")}>
            {t("contract.bind_warning", { server: server.name })}
          </InlineNotice>
        )}
        {Boolean(error) && (
          <SkillError error={error} what={t("error.bind_failed")} />
        )}
      </Stack>
    </Modal>
  );
}

function ContractRow({
  entry,
  skillId,
  servers,
  serversFailed,
  onChanged,
}: {
  entry: SkillContractBinding;
  skillId: string;
  servers: McpServerNode[] | undefined;
  serversFailed: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("skills");
  const format = useFormatter();
  const [binding, setBinding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const bound = entry.binding;

  const unbind = async () => {
    setBusy(true);
    setError(undefined);
    await unbindSkillContract(skillId, entry.contract)
      .then(onChanged)
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  return (
    <tr>
      <Td strong>
        <Code>{entry.contract}</Code>
        {entry.description && (
          <>
            <br />
            <Hint>{entry.description}</Hint>
          </>
        )}
      </Td>
      <Td>
        {bound ? (
          <>
            {bound.serverName ?? t("contract.server_removed")} ·{" "}
            <Code color="text">{bound.toolName}</Code>
            <br />
            <Hint>
              {t("contract.bound_by", {
                name: bound.boundBy,
                date: format.dateTime(new Date(bound.boundAt), {
                  day: "2-digit",
                  month: "2-digit",
                }),
              })}
            </Hint>
          </>
        ) : (
          <Status tone="warn">{t("contract.unbound")}</Status>
        )}
        {Boolean(error) && <ErrorBlock error={error} className="mt-8" />}
      </Td>
      <Td>
        {bound ? (
          <Button
            variant="ghost"
            size={32}
            loading={busy}
            onClick={() => void unbind()}
          >
            {t("button.unbind")}
          </Button>
        ) : (
          <Button
            size={32}
            disabled={serversFailed}
            onClick={() => setBinding(true)}
          >
            {t("button.bind")}
          </Button>
        )}
        {binding && servers && (
          <BindModal
            skillId={skillId}
            contract={entry.contract}
            servers={servers}
            onClose={() => setBinding(false)}
            onBound={onChanged}
          />
        )}
      </Td>
    </tr>
  );
}

export function SkillContracts({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  const contracts = useResource(
    () => listSkillToolBindings(skillId).then((r) => r.contracts),
    [skillId],
  );
  const servers = useResource(
    () =>
      listMcpServers().then((r) =>
        r.servers.filter((server) => server.status === "enabled"),
      ),
    [],
  );

  if (contracts.error && !contracts.data) {
    return (
      <DegradedSection
        title={t("title.contracts")}
        reason={t("error.contracts_failed")}
        onRetry={() => void contracts.reload()}
      />
    );
  }
  if (!contracts.data || contracts.data.length === 0) return null;

  return (
    <Stack gap={8}>
      <Pane flush title={t("title.contracts")}>
        <TableScroll>
          <Table>
            <thead>
              <tr>
                <Th>{t("contract.column_contract")}</Th>
                <Th>{t("contract.column_binding")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {contracts.data.map((entry) => (
                <ContractRow
                  key={entry.contract}
                  entry={entry}
                  skillId={skillId}
                  servers={servers.data}
                  serversFailed={Boolean(servers.error) && !servers.data}
                  onChanged={contracts.reload}
                />
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Pane>
      {Boolean(servers.error) && !servers.data && (
        <DegradedSection
          title={t("field.server")}
          reason={t("error.servers_failed")}
          onRetry={() => void servers.reload()}
        />
      )}
    </Stack>
  );
}
