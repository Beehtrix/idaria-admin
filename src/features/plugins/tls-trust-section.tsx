"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  DropZone,
  Fact,
  FactGrid,
  Field,
  Hint,
  Row,
  Select,
  Stack,
  Status,
  type StatusTone,
  TextArea,
  TextInput,
} from "@/components/ui";
import type { PluginTlsTrustView } from "@/lib/core/api";

import { shortDateTime } from "../shared/date-text";
import {
  isNamedHost,
  isWildcardHost,
  looksLikeCertificate,
  MAX_TLS_TRUST_HOSTS,
  normalizeTrustHost,
  type TlsTrustEntry,
  type TlsTrustRow,
  tlsTrustRows,
  withoutTlsTrust,
  withTlsTrust,
} from "./tls-trust";

const ROW_TONE: Record<TlsTrustRow["kind"], StatusTone> = {
  kept: "ok",
  added: "neutral",
  removed: "rest",
  no_effect: "warn",
};

function Certificates({ stored }: { stored: PluginTlsTrustView }) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  return (
    <Stack gap={10}>
      {stored.certificates.map((cert) => (
        <FactGrid key={cert.fingerprint_sha256}>
          <Fact label={t("tls_trust.subject")}>{cert.subject}</Fact>
          <Fact label={t("tls_trust.issuer")}>
            {cert.self_signed ? t("tls_trust.self_signed") : cert.issuer}
          </Fact>
          <Fact label={t("tls_trust.fingerprint")}>
            <Code size={12}>{cert.fingerprint_sha256}</Code>
          </Fact>
          <Fact label={t("tls_trust.valid_until")}>
            {shortDateTime(cert.not_after, format)}
          </Fact>
        </FactGrid>
      ))}
      <Hint>
        {t("tls_trust.set_by", {
          by: stored.granted_by,
          at: shortDateTime(stored.granted_at, format),
        })}
      </Hint>
    </Stack>
  );
}

function statusText(
  row: TlsTrustRow,
  t: ReturnType<typeof useTranslations<"plugins">>,
): string {
  if (row.kind === "added") {
    return t(
      row.replaces ? "tls_trust.status_replaced" : "tls_trust.status_added",
    );
  }
  return t(`tls_trust.status_${row.kind}`);
}

function TrustRow({
  row,
  disabled,
  onRemove,
  onRestore,
}: {
  row: TlsTrustRow;
  disabled: boolean;
  onRemove: () => void;
  onRestore: (entry: TlsTrustEntry) => void;
}) {
  const t = useTranslations("plugins");
  const action = () => {
    if (row.kind === "kept" || row.kind === "added") {
      return (
        <Button
          size={32}
          variant="ghost"
          disabled={disabled}
          onClick={onRemove}
        >
          {t(row.kind === "kept" ? "tls_trust.remove" : "tls_trust.discard")}
        </Button>
      );
    }
    if (row.kind === "removed") {
      const { host, ca_pem } = row.stored;
      return (
        <Button
          size={32}
          variant="ghost"
          icon="undo"
          disabled={disabled}
          onClick={() => onRestore({ host, ca_pem })}
        >
          {t("tls_trust.keep")}
        </Button>
      );
    }
    return null;
  };
  return (
    <Stack gap={10} className="border-t border-t-line pt-12">
      <Row justify="between">
        <Row gap={10}>
          <Code>{row.host}</Code>
          <Status tone={ROW_TONE[row.kind]}>{statusText(row, t)}</Status>
        </Row>
        {action()}
      </Row>
      {row.kind === "no_effect" && <Hint>{t("tls_trust.no_effect_hint")}</Hint>}
      {(row.kind === "kept" || row.kind === "no_effect") && (
        <Certificates stored={row.stored} />
      )}
    </Stack>
  );
}

type Draft = { choice: string; exactHost: string; pem: string };

const EMPTY_DRAFT: Draft = { choice: "", exactHost: "", pem: "" };

/** Checks the draft the way the kernel will, lightly. `null` when it fits. */
function draftProblem(
  draft: Draft,
  networkHosts: readonly string[],
  t: ReturnType<typeof useTranslations<"plugins">>,
): { host?: string; pem?: string } | null {
  const wildcard = isWildcardHost(draft.choice);
  const host = normalizeTrustHost(wildcard ? draft.exactHost : draft.choice);
  const hostProblem = !draft.choice
    ? t("tls_trust.error_host_missing")
    : !host
      ? t("tls_trust.error_host_invalid")
      : !isNamedHost(networkHosts, host)
        ? t("tls_trust.error_host_not_named", { pattern: draft.choice })
        : undefined;
  const pemProblem = looksLikeCertificate(draft.pem)
    ? undefined
    : t("tls_trust.error_no_certificate");
  return hostProblem || pemProblem
    ? { host: hostProblem, pem: pemProblem }
    : null;
}

function AddForm({
  networkHosts,
  selection,
  disabled,
  onAdd,
  onCancel,
}: {
  networkHosts: readonly string[];
  selection: readonly TlsTrustEntry[];
  disabled: boolean;
  onAdd: (entry: TlsTrustEntry) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("plugins");
  const choices = networkHosts.filter(
    (host) => isWildcardHost(host) || normalizeTrustHost(host) !== null,
  );
  const [draft, setDraft] = useState<Draft>({
    ...EMPTY_DRAFT,
    choice: choices.length === 1 ? (choices[0] ?? "") : "",
  });
  const [checked, setChecked] = useState(false);
  const [fileError, setFileError] = useState(false);
  const problem = draftProblem(draft, networkHosts, t);
  const wildcard = isWildcardHost(draft.choice);
  const host = normalizeTrustHost(wildcard ? draft.exactHost : draft.choice);
  const full =
    selection.length >= MAX_TLS_TRUST_HOSTS &&
    !selection.some((entry) => entry.host === host);

  const loadFile = async (file: File) => {
    setFileError(false);
    await file
      .text()
      .then((pem) => setDraft((value) => ({ ...value, pem })))
      .catch(() => setFileError(true));
  };

  const add = () => {
    setChecked(true);
    if (problem || !host || full) return;
    onAdd({ host, ca_pem: draft.pem.trim() });
  };

  return (
    <Stack gap={14}>
      <Field
        label={t("tls_trust.host")}
        error={checked && !wildcard ? problem?.host : undefined}
      >
        <Select
          value={draft.choice}
          placeholder={t("tls_trust.host_placeholder")}
          disabled={disabled}
          options={choices.map((choice) => ({
            value: choice,
            mono: !isWildcardHost(choice),
            label: isWildcardHost(choice)
              ? t("tls_trust.host_pattern", { pattern: choice })
              : choice,
            text: choice,
          }))}
          onChange={(choice) => setDraft((value) => ({ ...value, choice }))}
        />
      </Field>
      {wildcard && (
        <Field
          label={t("tls_trust.exact_host")}
          hint={t("tls_trust.exact_host_hint", { pattern: draft.choice })}
          error={checked ? problem?.host : undefined}
        >
          <TextInput
            mono
            value={draft.exactHost}
            disabled={disabled}
            onChange={(event) =>
              setDraft((value) => ({ ...value, exactHost: event.target.value }))
            }
          />
        </Field>
      )}
      <Field
        label={t("tls_trust.certificate")}
        hint={t("tls_trust.certificate_hint")}
        error={
          fileError
            ? t("tls_trust.error_file")
            : checked
              ? problem?.pem
              : undefined
        }
      >
        <TextArea
          mono
          rows={6}
          value={draft.pem}
          disabled={disabled}
          spellCheck={false}
          placeholder="-----BEGIN CERTIFICATE-----"
          onChange={(event) =>
            setDraft((value) => ({ ...value, pem: event.target.value }))
          }
        />
      </Field>
      <DropZone
        label={t("tls_trust.file_label")}
        hint={t("tls_trust.file_hint")}
        accept=".pem,.crt,.cer"
        disabled={disabled}
        onFile={(file) => void loadFile(file)}
      />
      {full && (
        <Hint>{t("tls_trust.limit", { max: MAX_TLS_TRUST_HOSTS })}</Hint>
      )}
      <Row gap={8}>
        <Button size={32} disabled={disabled || full} onClick={add}>
          {t("tls_trust.add")}
        </Button>
        <Button
          size={32}
          variant="ghost"
          disabled={disabled}
          onClick={onCancel}
        >
          {t("button.cancel")}
        </Button>
        <Hint>{t("tls_trust.add_hint")}</Hint>
      </Row>
    </Stack>
  );
}

/** ADR-0395: CA certificates the administrator trusts for one plugin and host. */
export function TlsTrustSection({
  networkHosts,
  stored,
  selection,
  disabled,
  onChange,
}: {
  networkHosts: readonly string[];
  stored: readonly PluginTlsTrustView[];
  selection: readonly TlsTrustEntry[];
  disabled: boolean;
  onChange: (next: TlsTrustEntry[]) => void;
}) {
  const t = useTranslations("plugins");
  const [adding, setAdding] = useState(false);
  const rows = tlsTrustRows(stored, selection);

  return (
    <Stack gap={12}>
      <Stack gap={4}>
        <span className="text-14 font-medium text-ink">
          {t("tls_trust.title")}
        </span>
        <Hint>{t("tls_trust.intro")}</Hint>
      </Stack>
      {rows.length === 0 && <Hint>{t("tls_trust.none")}</Hint>}
      {rows.map((row) => (
        <TrustRow
          key={row.host}
          row={row}
          disabled={disabled}
          onRemove={() => onChange(withoutTlsTrust(selection, row.host))}
          onRestore={(entry) => onChange(withTlsTrust(selection, entry))}
        />
      ))}
      {networkHosts.length === 0 ? (
        <Hint>{t("tls_trust.no_hosts")}</Hint>
      ) : adding ? (
        <AddForm
          networkHosts={networkHosts}
          selection={selection}
          disabled={disabled}
          onCancel={() => setAdding(false)}
          onAdd={(entry) => {
            onChange(withTlsTrust(selection, entry));
            setAdding(false);
          }}
        />
      ) : (
        <Row>
          <Button
            size={32}
            icon="plus"
            disabled={disabled}
            onClick={() => setAdding(true)}
          >
            {t("tls_trust.add_title")}
          </Button>
        </Row>
      )}
    </Stack>
  );
}
