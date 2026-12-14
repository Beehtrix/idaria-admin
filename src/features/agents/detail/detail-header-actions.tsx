"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Field,
  Menu,
  Modal,
  Stack,
  TextArea,
  TextInput,
} from "@/components/ui";
import {
  type AdminAgentDto,
  deleteAdminAgent,
  drainAgentSessions,
  killAgentSessions,
  patchAdminAgent,
} from "@/lib/core/agents";

export function RenameModal({
  agent,
  onClose,
  onSaved,
}: {
  agent: AdminAgentDto;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  const [name, setName] = useState(agent.name);
  const [description, setDescription] = useState(agent.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  async function save() {
    setBusy(true);
    setError(undefined);
    await patchAdminAgent(agent.slug, {
      name: name.trim(),
      description: description.trim() || null,
    })
      .then(async () => {
        await onSaved();
        onClose();
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={t("rename.title")}
      width={520}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            loading={busy}
            onClick={() => void save()}
          >
            {t("button.save")}
          </Button>
        </>
      }
    >
      <Stack>
        <Field label={t("create.name")} required>
          <TextInput
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label={t("create.description")} qualifier={t("label.optional")}>
          <TextArea
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        {error !== undefined && <ErrorBlock error={error} />}
      </Stack>
    </Modal>
  );
}

export function HeaderActions({
  agent,
  reload,
  onError,
  onRename,
  onExport,
}: {
  agent: AdminAgentDto;
  reload: () => Promise<void>;
  onError: (cause: unknown) => void;
  onRename: () => void;
  onExport: () => void;
}) {
  const t = useTranslations("agents");
  const tDetail = useTranslations("agent_detail");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const enabled = agent.status === "enabled";

  async function run(op: () => Promise<unknown>) {
    setBusy(true);
    onError(undefined);
    await op()
      .then(() => reload())
      .catch(onError);
    setBusy(false);
  }

  return (
    <>
      <Button
        icon="chat"
        href={`/workbench/chat?agent=${encodeURIComponent(agent.slug)}`}
      >
        {t("button.debug_chat")}
      </Button>
      <ConfirmAction
        level={2}
        tone="down"
        title={t("kill.title", { slug: agent.slug })}
        confirmLabel={t("button.kill")}
        acknowledgeLabel={t("kill.acknowledge")}
        onConfirm={() => killAgentSessions(agent.slug).then(() => reload())}
        trigger={({ start: startKill }) => (
          <ConfirmAction
            level={3}
            tone="down"
            title={t("delete.title", { slug: agent.slug })}
            confirmLabel={t("button.delete")}
            acknowledgeLabel={t("delete.acknowledge")}
            typeValue={agent.slug}
            typeLabel={t("delete.type_label", { slug: agent.slug })}
            onConfirm={() =>
              deleteAdminAgent(agent.slug).then(() =>
                router.push("/agents/all"),
              )
            }
            trigger={({ start: startDelete }) => (
              <Menu
                label={t("button.more")}
                items={[
                  { label: t("rename.action"), onSelect: onRename },
                  { label: tDetail("template.action"), onSelect: onExport },
                  {
                    label: t(enabled ? "button.disable" : "button.enable"),
                    disabled: busy,
                    onSelect: () =>
                      void run(() =>
                        patchAdminAgent(agent.slug, {
                          status: enabled ? "disabled" : "enabled",
                        }),
                      ),
                  },
                  {
                    label: t("button.drain"),
                    disabled: busy,
                    onSelect: () =>
                      void run(() => drainAgentSessions(agent.slug)),
                  },
                  {
                    label: t("button.kill"),
                    danger: true,
                    disabled: busy,
                    onSelect: startKill,
                  },
                  {
                    label: t("button.delete"),
                    danger: true,
                    disabled: busy,
                    onSelect: startDelete,
                  },
                ]}
              />
            )}
          >
            {t("delete.body")}
          </ConfirmAction>
        )}
      >
        {t("kill.body")}
      </ConfirmAction>
    </>
  );
}
