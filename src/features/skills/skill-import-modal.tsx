"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import {
  Button,
  Code,
  DropZone,
  Fact,
  FactGrid,
  Field,
  Hint,
  InlineNotice,
  Modal,
  ResultReceipt,
  ScanVerdict,
  Stack,
  TextArea,
} from "@/components/ui";
import {
  importSkill,
  previewImportSkill,
  type SkillImportResult,
} from "@/lib/core/agent-builder";

import { RiskCode } from "./risk-codes";
import { SkillError } from "./skill-error";
import { toVerdict } from "./verdict";

const ACCEPT = ".md,.txt,.json,text/markdown,text/plain,application/json";
const EXTENSIONS = /\.(md|txt|json)$/i;

function Preview({ preview }: { preview: SkillImportResult }) {
  const t = useTranslations("skills");
  const unparsed = preview.unparsedFrontmatter ?? [];
  return (
    <Stack>
      <FactGrid>
        <Fact label={t("field.name")}>{preview.skill.name}</Fact>
        <Fact label={t("import.outcome")}>
          {t(`import.outcome_${preview.outcome}`)}
        </Fact>
        <Fact label={t("field.description")}>
          {preview.skill.description ?? t("import.no_description")}
        </Fact>
        <Fact label={t("title.verdict")}>
          <ScanVerdict verdict={toVerdict(preview.verdict?.severity)} />
        </Fact>
      </FactGrid>
      {unparsed.length > 0 && (
        <InlineNotice tone="warn" title={t("import.unparsed_title")}>
          <Stack gap={4}>
            <span>{t("import.unparsed_text")}</span>
            {unparsed.map((line, index) => (
              <Code key={index} size={12} color="text">
                {line}
              </Code>
            ))}
          </Stack>
        </InlineNotice>
      )}
      {preview.risks.length > 0 && (
        <InlineNotice tone="warn" title={t("import.risks_title")}>
          <Stack gap={6}>
            {preview.risks.map((risk, index) => (
              <span key={index}>
                <RiskCode code={risk.code} /> {risk.excerpt}
              </span>
            ))}
          </Stack>
        </InlineNotice>
      )}
    </Stack>
  );
}

export function SkillImportModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (skillId: string | undefined) => Promise<void>;
}) {
  const t = useTranslations("skills");
  const tGlobal = useTranslations("global");
  const [raw, setRaw] = useState("");
  const [sourcePath, setSourcePath] = useState<string>();
  const [preview, setPreview] = useState<SkillImportResult>();
  const [receipt, setReceipt] = useState<SkillImportResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [fileProblem, setFileProblem] = useState<string>();
  // An answer for text the administrator has since changed must not count.
  const current = useRef(raw);

  const change = (next: string, path?: string) => {
    current.current = next;
    setRaw(next);
    setSourcePath(next.trim() ? path : undefined);
    setPreview(undefined);
    setError(undefined);
  };

  const readFile = async (file: File) => {
    setFileProblem(undefined);
    if (!EXTENSIONS.test(file.name)) {
      setFileProblem(t("import.file_type"));
      return;
    }
    await file
      .text()
      .then((text) => {
        change(text, file.name);
        return text;
      })
      .catch(() => setFileProblem(t("import.file_unreadable")));
  };

  const runPreview = async () => {
    const asked = raw;
    setBusy(true);
    setError(undefined);
    await previewImportSkill({ raw, sourcePath })
      .then((result) => {
        if (current.current === asked) setPreview(result);
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  const confirm = async () => {
    setBusy(true);
    setError(undefined);
    await importSkill({ raw, sourcePath })
      .then(async (result) => {
        await onImported(result.skillId);
        setReceipt(result);
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  if (receipt) {
    return (
      <Modal
        open
        onClose={onClose}
        width={520}
        title={t("import.receipt_title")}
        footer={<Button onClick={onClose}>{t("button.close")}</Button>}
      >
        <ResultReceipt
          applied={t(`import.receipt_${receipt.outcome}`, {
            name: receipt.skill.name,
          })}
          note={
            receipt.resourceCount > 0
              ? t("import.receipt_resources", { count: receipt.resourceCount })
              : undefined
          }
          action={
            <ScanVerdict verdict={toVerdict(receipt.verdict?.severity)} />
          }
        />
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      width={640}
      title={t("import.title")}
      description={t("import.description")}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          {preview ? (
            <Button
              variant="primary"
              loading={busy}
              onClick={() => void confirm()}
            >
              {t("button.import_confirm")}
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={busy}
              disabled={!raw.trim()}
              onClick={() => void runPreview()}
            >
              {t("button.preview")}
            </Button>
          )}
        </>
      }
    >
      <Stack>
        <DropZone
          label={sourcePath ?? t("import.drop_label")}
          hint={t("import.drop_hint")}
          accept={ACCEPT}
          disabled={busy}
          onFile={(file) => void readFile(file)}
        />
        {fileProblem && <Hint>{fileProblem}</Hint>}
        <Field label={t("import.paste_label")}>
          <TextArea
            mono
            rows={8}
            spellCheck={false}
            value={raw}
            onChange={(event) => change(event.target.value, sourcePath)}
          />
        </Field>
        {preview && <Preview preview={preview} />}
        {Boolean(error) && (
          <SkillError error={error} what={t("error.import_failed")} />
        )}
      </Stack>
    </Modal>
  );
}
