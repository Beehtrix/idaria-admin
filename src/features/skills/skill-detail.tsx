"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button, Code, ConfirmAction, Hint, Stack } from "@/components/ui";
import {
  deleteSkill,
  exportSkill,
  forkSkill,
  getSkill,
  listSkillResources,
  patchSkill,
  type SkillNode,
  type SkillVerdict,
} from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

import { SkillContracts } from "./skill-contracts";
import { SkillEditor, type SkillForm } from "./skill-editor";
import { SkillError } from "./skill-error";
import { SkillVerdictPane } from "./skill-verdict-pane";

function download(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/markdown" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export type SkillDetailProps = {
  skill: SkillNode;
  /** The editable copy of this import, if one exists. */
  fork?: SkillNode;
  /** The import this skill was forked from. */
  origin?: SkillNode;
  onSelect: (id: string) => void;
  onChanged: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onVerdict: (verdict: SkillVerdict) => void;
  acknowledgement?: SkillAcknowledgement;
  onAcknowledged: (acknowledgement: SkillAcknowledgement) => void;
};

/** `GET /skills/:id` omits the acknowledgement, only the acknowledgement write returns it. */
export type SkillAcknowledgement = Pick<
  SkillVerdict,
  "acknowledgedBy" | "acknowledgedAt"
> & {
  contentHash: string | null;
};

export function SkillDetail({
  skill,
  fork,
  origin,
  onSelect,
  onChanged,
  onDeleted,
  onVerdict,
  acknowledgement,
  onAcknowledged,
}: SkillDetailProps) {
  const t = useTranslations("skills");
  const detail = useResource(() => getSkill(skill.id), [skill.id]);
  const resources = useResource(() => listSkillResources(skill.id), [skill.id]);
  const [form, setForm] = useState<SkillForm>({
    name: skill.name,
    description: skill.description ?? "",
    body: skill.body,
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>();
  const [exportError, setExportError] = useState<unknown>();

  const loaded = detail.data;
  const contentHash = loaded?.contentHash ?? skill.contentHash ?? null;
  const read = loaded?.verdict ?? skill.verdict;
  // An edit changes the hash, and with it voids the acknowledgement.
  const verdict =
    read && acknowledgement?.contentHash === contentHash
      ? {
          ...read,
          acknowledgedBy: acknowledgement.acknowledgedBy,
          acknowledgedAt: acknowledgement.acknowledgedAt,
        }
      : read;
  useEffect(() => {
    if (loaded?.verdict && verdict) onVerdict(verdict);
    // The parent's callback changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, acknowledgement]);

  const willFork = skill.source === "file";
  const dirty =
    form.name !== skill.name ||
    form.description !== (skill.description ?? "") ||
    form.body !== skill.body;

  const save = async () => {
    setSaving(true);
    setSaveError(undefined);
    const input = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      body: form.body,
    };
    // Forking is idempotent, so a failed patch can simply be retried.
    await (
      willFork
        ? forkSkill(skill.id).then((copy) => patchSkill(copy.id, input))
        : patchSkill(skill.id, input)
    )
      .then(async (updated) => {
        await onChanged();
        if (updated.id !== skill.id) {
          onSelect(updated.id);
          return updated;
        }
        setForm({
          name: updated.name,
          description: updated.description ?? "",
          body: updated.body,
        });
        await detail.reload();
        return updated;
      })
      .catch((cause: unknown) => setSaveError(cause));
    setSaving(false);
  };

  const runExport = async () => {
    setExportError(undefined);
    await exportSkill(skill.id)
      .then((content) => {
        download(`${skill.slug}.SKILL.md`, content);
        return content;
      })
      .catch((cause: unknown) => setExportError(cause));
  };

  const direct = loaded?.usedByCount ?? 0;
  const personality = loaded?.usedByAgentsCount ?? 0;
  const used = direct + personality;
  // Without the usage figures nobody can promise that the skill is unused.
  const confirmDelete = loaded === undefined || used > 0;
  const names = (resources.data ?? []).map((resource) => resource.name);

  return (
    <div className="flex min-w-0 flex-col gap-16">
      <div className="flex flex-wrap justify-between gap-12">
        <div className="flex min-w-0 flex-col gap-4">
          <h2 className="m-0 text-22 leading-[1.3] font-medium tracking-[-0.2px] text-ink">
            {skill.name}
          </h2>
          <span className="flex flex-wrap items-center gap-12">
            <Code color="meta">{skill.slug}</Code>
            {skill.source === "file" && skill.sourcePath && (
              <Hint>
                {t("meta.imported_from")}{" "}
                <Code color="text">{skill.sourcePath}</Code>
              </Hint>
            )}
            {origin && (
              <Hint>
                {t("meta.forked_from")} <Code color="text">{origin.slug}</Code>
              </Hint>
            )}
            {loaded && <Hint>{t("meta.used_by", { count: direct })}</Hint>}
            {personality > 0 && (
              <Hint>
                {t("meta.used_as_personality", { count: personality })}
              </Hint>
            )}
          </span>
          {names.length > 0 && (
            <Hint>
              {t("meta.resources", { count: names.length })}{" "}
              <Code size={12} color="meta">
                {names.join(", ")}
              </Code>
            </Hint>
          )}
        </div>
        <div className="flex gap-8">
          <Button
            variant="ghost"
            size={32}
            icon="download"
            onClick={() => void runExport()}
          >
            {t("button.export")}
          </Button>
          <ConfirmAction
            level={confirmDelete ? 2 : 0}
            tone="down"
            title={t("confirm.delete_title", { name: skill.name })}
            confirmLabel={t("button.delete")}
            acknowledgeLabel={t("confirm.delete_acknowledge")}
            onConfirm={() => deleteSkill(skill.id).then(onDeleted)}
            trigger={({ start, busy }) => (
              <Button variant="danger" size={32} loading={busy} onClick={start}>
                {t("button.delete")}
              </Button>
            )}
          >
            <Hint>
              {loaded
                ? t("confirm.delete_used", { count: used })
                : t("confirm.delete_unknown")}
            </Hint>
          </ConfirmAction>
        </div>
      </div>

      {Boolean(exportError) && (
        <SkillError error={exportError} what={t("error.export_failed")} />
      )}
      {Boolean(detail.error) && (
        <SkillError
          error={detail.error}
          what={t("error.detail_failed")}
          onRetry={() => void detail.reload()}
        />
      )}

      <SkillVerdictPane
        skill={skill}
        verdict={verdict}
        dirty={dirty}
        onReload={detail.reload}
        onAcknowledged={(answer) =>
          onAcknowledged({
            acknowledgedBy: answer.acknowledgedBy,
            acknowledgedAt: answer.acknowledgedAt,
            contentHash,
          })
        }
      />

      <Stack gap={8}>
        <SkillEditor
          skill={skill}
          fork={fork}
          form={form}
          dirty={dirty}
          acknowledged={Boolean(verdict?.acknowledgedAt)}
          saving={saving}
          onChange={setForm}
          onSave={() => void save()}
          onOpenFork={onSelect}
        />
        {Boolean(saveError) && (
          <SkillError error={saveError} what={t("error.save_failed")} />
        )}
      </Stack>

      <SkillContracts skillId={skill.id} />
    </div>
  );
}
