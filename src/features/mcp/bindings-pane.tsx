"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  CopyValue,
  DegradedSection,
  EmptyState,
  Field,
  Hint,
  InlineNotice,
  Pane,
  Row,
  Select,
  Stack,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  TextArea,
  TextInput,
  TextLink,
  Th,
  Tr,
} from "@/components/ui";
import {
  listMcpAgents,
  listPublicMcpKeyBindings,
  type PublicMcpKeyBinding,
  type PublicMcpKeyBindingWarning,
  restorePublicMcpKeyBinding,
  revokePublicMcpKeyBinding,
  upsertPublicMcpKeyBinding,
} from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

import { ArmOn } from "./arm-on";
import { McpError } from "./mcp-error";
import { bindingKeyInactive, existingBinding, parseToolList } from "./mcp-lib";

const MAX_WRITE_RATE = 600;

function Warnings({
  keyId,
  warnings,
}: {
  keyId: string;
  warnings: readonly PublicMcpKeyBindingWarning[];
}) {
  const t = useTranslations("mcp");
  return (
    <>
      {warnings.map((warning) => (
        <InlineNotice
          key={`${keyId}-${warning.code}`}
          tone="warn"
          title={t(`binding.warning_${warning.code}`)}
        >
          <Code size={12} color="text">
            {keyId}
          </Code>
        </InlineNotice>
      ))}
    </>
  );
}

function BindingRow({
  binding,
  onEdit,
  onChanged,
}: {
  binding: PublicMcpKeyBinding;
  onEdit: () => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("mcp");
  const format = useFormatter();
  const tools = (names: string[]) =>
    names.length > 0 ? (
      <Code size={12} color="text">
        {names.join(", ")}
      </Code>
    ) : (
      <Hint>{t("binding.none")}</Hint>
    );
  const reach = [...binding.readTools, ...binding.writeTools];

  return (
    <Tr muted={!binding.enabled}>
      <Td strong>
        <CopyValue value={binding.keyId} label={t("binding.copy_key")} />
        {binding.warnings?.map((warning) => (
          <Hint key={warning.code} className="block font-normal">
            <Status tone="warn">{t("binding.warning_short")}</Status>
          </Hint>
        ))}
      </Td>
      <Td>
        <Code color="text">{binding.agentId}</Code>
      </Td>
      <Td>
        {binding.enabled && bindingKeyInactive(binding) ? (
          <Status tone="down">{t("binding.key_inactive")}</Status>
        ) : binding.enabled ? (
          <Status tone="ok">{t("binding.active")}</Status>
        ) : (
          <Status tone="rest">{t("binding.parked")}</Status>
        )}
      </Td>
      <Td>{tools(binding.readTools)}</Td>
      <Td>{tools(binding.writeTools)}</Td>
      <Td>{binding.writeRateLimitPerMinute}</Td>
      <Td>
        <Hint>
          {format.dateTime(new Date(binding.updatedAt), {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </Hint>
      </Td>
      <Td align="right">
        <Row gap={8}>
          <Button variant="ghost" size={32} onClick={onEdit}>
            {t("button.edit")}
          </Button>
          {binding.enabled ? (
            <ConfirmAction
              level={1}
              tone="warn"
              title={t("confirm.binding_revoke_title")}
              confirmLabel={t("button.revoke")}
              onConfirm={() =>
                revokePublicMcpKeyBinding(binding.keyId).then(onChanged)
              }
              trigger={({ start, busy }) => (
                <Button
                  variant="ghost"
                  size={32}
                  loading={busy}
                  onClick={start}
                >
                  {t("button.revoke")}
                </Button>
              )}
            >
              <Hint>
                {t("confirm.binding_revoke_text", { key: binding.keyId })}
              </Hint>
            </ConfirmAction>
          ) : (
            <ConfirmAction
              level={1}
              confirmVariant="primary"
              title={t("confirm.binding_restore_title")}
              confirmLabel={t("button.restore")}
              onConfirm={() =>
                restorePublicMcpKeyBinding(binding.keyId).then(onChanged)
              }
              trigger={({ start, busy }) => (
                <Button size={32} loading={busy} onClick={start}>
                  {t("button.restore")}
                </Button>
              )}
            >
              <Stack gap={8}>
                <Hint>
                  {t("confirm.binding_restore_text", { key: binding.keyId })}
                </Hint>
                <Code size={12} color="text">
                  {reach.join(", ") || t("binding.none")}
                </Code>
              </Stack>
            </ConfirmAction>
          )}
        </Row>
      </Td>
    </Tr>
  );
}

export function BindingsPane() {
  const t = useTranslations("mcp");
  const bindings = useResource(
    () => listPublicMcpKeyBindings().then((r) => r.bindings),
    [],
  );
  const mcpAgents = useResource(
    () => listMcpAgents().then((r) => r.agents),
    [],
  );
  const [keyId, setKeyId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [readTools, setReadTools] = useState("");
  const [writeTools, setWriteTools] = useState("");
  const [writeRate, setWriteRate] = useState("5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState<PublicMcpKeyBinding>();
  const [replaced, setReplaced] = useState(false);
  const [conflict, setConflict] = useState<PublicMcpKeyBinding>();
  const [armReplace, setArmReplace] = useState(false);

  const rate = Number(writeRate);
  const rateValid =
    writeRate.trim() !== "" &&
    Number.isInteger(rate) &&
    rate >= 0 &&
    rate <= MAX_WRITE_RATE;
  const canSave = Boolean(keyId.trim() && agentId.trim()) && rateValid;
  const parked = bindings.data?.some(
    (binding) => binding.keyId === keyId.trim() && !binding.enabled,
  );
  // Freetext only when the list failed. An empty list is no reason to guess.
  const useSelect = mcpAgents.data !== undefined;

  const edit = (binding: PublicMcpKeyBinding) => {
    setKeyId(binding.keyId);
    setAgentId(binding.agentId);
    setReadTools(binding.readTools.join(", "));
    setWriteTools(binding.writeTools.join(", "));
    setWriteRate(String(binding.writeRateLimitPerMinute));
    setSaved(undefined);
    setError(undefined);
  };

  // `enabled` stays out: saving must never re-arm a revoked key.
  const submit = (replace: boolean) =>
    upsertPublicMcpKeyBinding({
      keyId: keyId.trim(),
      agentId: agentId.trim(),
      readTools: parseToolList(readTools),
      writeTools: parseToolList(writeTools),
      writeRateLimitPerMinute: rate,
      ...(replace ? { replace: true } : {}),
    }).then(({ binding }) => binding);

  const afterSave = async (binding: PublicMcpKeyBinding, replace: boolean) => {
    setSaved(binding);
    setReplaced(replace);
    setKeyId("");
    setReadTools("");
    setWriteTools("");
    await bindings.reload();
  };

  const save = async () => {
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    setReplaced(false);
    await submit(false)
      .then((binding) => afterSave(binding, false))
      .catch((cause: unknown) => {
        // The form stays as typed: the administrator decides in the dialog.
        const stored = existingBinding(cause);
        if (stored) {
          setConflict(stored);
          setArmReplace(true);
          return;
        }
        setError(cause);
      });
    setBusy(false);
  };

  return (
    <Stack gap={24}>
      <Pane title={t("binding.title")} description={t("binding.description")}>
        <Stack>
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-12 max-md:grid-cols-1">
            <Field
              label={t("binding.key_id")}
              required
              hint={
                <>
                  {t("binding.key_id_hint")}{" "}
                  <TextLink href="/access/api-keys">
                    {t("binding.key_id_link")}
                  </TextLink>
                </>
              }
            >
              <TextInput
                mono
                value={keyId}
                onChange={(event) => setKeyId(event.target.value)}
              />
            </Field>
            <Field
              label={t("binding.agent")}
              required
              hint={useSelect ? undefined : t("error.agents_failed")}
            >
              {useSelect ? (
                <Select
                  value={agentId}
                  placeholder={t("binding.agent_placeholder")}
                  onChange={setAgentId}
                  options={(mcpAgents.data ?? []).map((entry) => ({
                    value: entry.slug,
                    label: entry.name,
                  }))}
                />
              ) : (
                <TextInput
                  mono
                  value={agentId}
                  onChange={(event) => setAgentId(event.target.value)}
                />
              )}
            </Field>
            <Field
              label={t("binding.read_tools")}
              hint={t("binding.tools_hint")}
            >
              <TextArea
                mono
                rows={2}
                value={readTools}
                onChange={(event) => setReadTools(event.target.value)}
              />
            </Field>
            <Field
              label={t("binding.write_tools")}
              hint={t("binding.write_tools_hint")}
            >
              <TextArea
                mono
                rows={2}
                value={writeTools}
                onChange={(event) => setWriteTools(event.target.value)}
              />
            </Field>
            <Field
              label={t("binding.write_rate")}
              error={rateValid ? undefined : t("binding.write_rate_error")}
            >
              <TextInput
                type="number"
                min={0}
                max={MAX_WRITE_RATE}
                value={writeRate}
                onChange={(event) => setWriteRate(event.target.value)}
              />
            </Field>
          </div>
          {parked && (
            <InlineNotice tone="info" title={t("binding.parked_save_title")}>
              {t("binding.parked_save_text")}
            </InlineNotice>
          )}
          {saved && replaced && (
            <Status tone="ok">{t("binding.replaced")}</Status>
          )}
          {saved && (
            <Warnings keyId={saved.keyId} warnings={saved.warnings ?? []} />
          )}
          <Row>
            <Button
              variant="primary"
              size={32}
              loading={busy}
              disabled={!canSave}
              onClick={() => void save()}
            >
              {t("button.save_binding")}
            </Button>
          </Row>
          {Boolean(error) && <McpError error={error} />}
          {/* A key has one binding; saving over it replaces agent, tools and
              budget, so that is confirmed with what would be lost. */}
          <ConfirmAction
            level={1}
            tone="warn"
            title={t("confirm.binding_replace_title")}
            confirmLabel={t("button.replace_binding")}
            trigger={({ start }) => (
              <ArmOn
                armed={armReplace}
                start={start}
                onArmed={() => setArmReplace(false)}
              />
            )}
            onConfirm={() =>
              submit(true).then((binding) => afterSave(binding, true))
            }
          >
            <Stack gap={8}>
              <Hint>
                {t("confirm.binding_replace_text", {
                  key: conflict?.keyId ?? "",
                  agent: conflict?.agentId ?? "",
                })}
              </Hint>
              <Code size={12} color="text">
                {[
                  ...(conflict?.readTools ?? []),
                  ...(conflict?.writeTools ?? []),
                ].join(", ") || t("binding.none")}
              </Code>
            </Stack>
          </ConfirmAction>
        </Stack>
      </Pane>

      {bindings.error && !bindings.data ? (
        <DegradedSection
          title={t("binding.list_title")}
          reason={t("error.bindings_failed")}
          onRetry={() => void bindings.reload()}
        />
      ) : bindings.data?.length === 0 ? (
        <EmptyState message={t("empty.no_bindings")} />
      ) : (
        <Stack>
          {bindings.data
            ?.filter((binding) => binding.keyId !== saved?.keyId)
            .map((binding) => (
              <Warnings
                key={binding.keyId}
                keyId={binding.keyId}
                warnings={binding.warnings ?? []}
              />
            ))}
          <Pane flush title={t("binding.list_title")}>
            <TableScroll>
              <Table className="min-w-860">
                <thead>
                  <tr>
                    <Th>{t("binding.key_id")}</Th>
                    <Th>{t("binding.agent")}</Th>
                    <Th>{t("column.status")}</Th>
                    <Th>{t("binding.read_tools")}</Th>
                    <Th>{t("binding.write_tools")}</Th>
                    <Th>{t("binding.write_rate")}</Th>
                    <Th>{t("binding.updated")}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {!bindings.data && <TableSkeletonRows rows={3} columns={8} />}
                  {bindings.data?.map((binding) => (
                    <BindingRow
                      key={binding.keyId}
                      binding={binding}
                      onEdit={() => edit(binding)}
                      onChanged={bindings.reload}
                    />
                  ))}
                </tbody>
              </Table>
            </TableScroll>
          </Pane>
        </Stack>
      )}
    </Stack>
  );
}
