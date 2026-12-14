"use client";

import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";

import {
  Button,
  Code,
  EmptyState,
  ErrorBlock,
  Field,
  Hint,
  IconButton,
  Menu,
  Pane,
  Row,
  Segmented,
  Select,
  Stack,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  TextInput,
  Th,
} from "@/components/ui";
import { listAdminAgents } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import {
  listPriorities,
  type PriorityAction,
  type PriorityRecord,
  removePriority,
  upsertPriority,
} from "../knowledge-api";
import { CharCount } from "../shared/char-count";
import { KnowledgePage, useKnowledgeCrumbs } from "../shared/page-shell";
import { SourceFailure } from "../shared/source-failure";
import { useKnowledgeFormat } from "../shared/use-knowledge-format";

const DEFAULT_AGENT = "orchestrator-default";
const OTHER = "__other__";
const ENTRY_PATTERN = /^(turn:|Session::)/;
const REASON_MAX = 500;
const DEFAULT_WEIGHT = "1.3";

function parseWeight(text: string): number | null {
  const value = Number(text.replace(",", "."));
  return text.trim().length > 0 && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

export function PrioritiesScreen() {
  const t = useTranslations("priorities");
  const crumbs = useKnowledgeCrumbs();
  const agents = useResource(() => listAdminAgents(), []);
  const [choice, setChoice] = useState(DEFAULT_AGENT);
  const [customId, setCustomId] = useState("");

  const agentId = choice === OTHER ? customId.trim() : choice;
  const records = useResource(
    () =>
      agentId.length > 0
        ? listPriorities(agentId)
        : Promise.resolve({ records: [] }),
    [agentId],
  );

  const sorted = useMemo(
    () =>
      [...(records.data?.records ?? [])].sort((a, b) =>
        a.entryExternalId.localeCompare(b.entryExternalId),
      ),
    [records.data],
  );

  const options = useMemo(() => {
    const known = (agents.data?.agents ?? []).map((agent) => ({
      value: agent.slug,
      label: agent.name,
      text: `${agent.name} ${agent.slug}`,
      description: (
        <Code size={12} color="meta">
          {agent.slug}
        </Code>
      ),
    }));
    return [
      {
        value: DEFAULT_AGENT,
        label: t("agent.default"),
        text: `${t("agent.default")} ${DEFAULT_AGENT}`,
        description: (
          <Code size={12} color="meta">
            {DEFAULT_AGENT}
          </Code>
        ),
      },
      ...known.filter((agent) => agent.value !== DEFAULT_AGENT),
      { value: OTHER, label: t("agent.other") },
    ];
  }, [agents.data, t]);

  return (
    <KnowledgePage
      breadcrumbs={[crumbs.root, { label: t("title.page") }]}
      title={t("title.page")}
      description={t("description.page")}
      actions={
        <Button
          size={32}
          icon="refresh"
          loading={records.loading}
          disabled={agentId.length === 0}
          onClick={() => void records.reload()}
        >
          {t("button.reload")}
        </Button>
      }
    >
      <Pane pad={16}>
        <Stack>
          <Row align="end">
            <Field label={t("agent.label")}>
              <Select
                aria-label={t("agent.label")}
                searchable
                value={choice}
                onChange={setChoice}
                options={options}
                className="w-300"
              />
            </Field>
            {choice === OTHER && (
              <Field label={t("agent.custom_label")}>
                <TextInput
                  mono
                  value={customId}
                  placeholder={t("agent.custom_placeholder")}
                  className="w-300"
                  onChange={(event) => setCustomId(event.target.value)}
                />
              </Field>
            )}
          </Row>
          {agents.error !== undefined && (
            <Hint>{t("agent.list_unavailable")}</Hint>
          )}
        </Stack>
      </Pane>

      {records.error !== undefined ? (
        <SourceFailure
          error={records.error}
          title={t("title.page")}
          unavailable={t("error.unavailable")}
          onRetry={() => void records.reload()}
        />
      ) : agentId.length === 0 ? (
        <EmptyState message={t("empty.pick_agent")} />
      ) : (
        <PriorityWorkspace
          key={agentId}
          agentId={agentId}
          records={sorted}
          loading={records.loading}
          onChanged={() => records.reload()}
        />
      )}
    </KnowledgePage>
  );
}

function PriorityWorkspace({
  agentId,
  records,
  loading,
  onChanged,
}: {
  agentId: string;
  records: PriorityRecord[];
  loading: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("priorities");
  const format = useKnowledgeFormat();
  const entryRef = useRef<HTMLInputElement>(null);
  const [entry, setEntry] = useState("");
  const [action, setAction] = useState<PriorityAction>("block");
  const [weight, setWeight] = useState(DEFAULT_WEIGHT);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(undefined);

  const trimmed = entry.trim();
  const entryValid = trimmed.length === 0 || ENTRY_PATTERN.test(trimmed);
  const weightValue = parseWeight(weight);
  const weightValid = action === "block" || weightValue !== null;
  const overrides = records.some((row) => row.entryExternalId === trimmed);

  const save = async () => {
    setBusy("save");
    setError(undefined);
    await upsertPriority(agentId, trimmed, {
      action,
      ...(action === "boost" && weightValue !== null
        ? { weight: weightValue }
        : {}),
      reason: reason.trim() || null,
    })
      .then(async () => {
        setEntry("");
        setReason("");
        await onChanged();
        return undefined;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(null);
  };

  const remove = async (id: string) => {
    setBusy(id);
    setError(undefined);
    await removePriority(agentId, id)
      .then(() => onChanged())
      .catch((cause: unknown) => setError(cause));
    setBusy(null);
  };

  const edit = (row: PriorityRecord) => {
    setEntry(row.entryExternalId);
    setAction(row.action);
    setWeight(String(row.weight));
    setReason(row.reason ?? "");
    entryRef.current?.focus();
  };

  return (
    <>
      <Pane title={t("title.form")} description={t("form.description")}>
        <Stack>
          <Field
            label={t("form.entry")}
            required
            hint={overrides ? t("form.overrides") : t.raw("form.entry_hint")}
            error={entryValid ? undefined : t("form.entry_invalid")}
          >
            <TextInput
              ref={entryRef}
              mono
              value={entry}
              spellCheck={false}
              placeholder={t.raw("form.entry_placeholder")}
              onChange={(event) => setEntry(event.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-start gap-12">
            <Field label={t("form.action")}>
              <Segmented
                aria-label={t("form.action")}
                options={[
                  { value: "block" as const, label: t("action.block") },
                  { value: "boost" as const, label: t("action.boost") },
                ]}
                value={action}
                onChange={setAction}
              />
            </Field>
            {action === "boost" && (
              <Field
                label={t("form.weight")}
                error={weightValid ? undefined : t("form.weight_invalid")}
              >
                <TextInput
                  inputMode="decimal"
                  value={weight}
                  className="w-120"
                  onChange={(event) => setWeight(event.target.value)}
                />
              </Field>
            )}
          </div>
          <Hint>{t(`form.${action}_hint`)}</Hint>
          <Field
            label={t("form.reason")}
            aside={<CharCount value={reason} max={REASON_MAX} />}
          >
            <TextInput
              value={reason}
              maxLength={REASON_MAX}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {error !== undefined && <ErrorBlock error={error} />}
          <div>
            <Button
              variant="primary"
              loading={busy === "save"}
              disabled={
                trimmed.length === 0 ||
                !entryValid ||
                !weightValid ||
                busy !== null
              }
              onClick={() => void save()}
            >
              {overrides ? t("form.overwrite") : t("form.save")}
            </Button>
          </div>
        </Stack>
      </Pane>

      {!loading && records.length === 0 ? (
        <EmptyState
          title={t("title.entries")}
          message={t("empty.none")}
          hint={t("empty.hint")}
        />
      ) : (
        <Pane flush title={t("title.entries")}>
          <TableScroll>
            <Table className="min-w-860">
              <thead>
                <tr>
                  <Th>{t("column.entry")}</Th>
                  <Th className="w-120">{t("column.action")}</Th>
                  <Th className="w-90" align="right">
                    {t("column.weight")}
                  </Th>
                  <Th>{t("column.reason")}</Th>
                  <Th className="w-150">{t("column.updated")}</Th>
                  <Th className="w-80" />
                </tr>
              </thead>
              <tbody>
                {loading && records.length === 0 ? (
                  <TableSkeletonRows columns={6} rows={3} />
                ) : (
                  records.map((row) => (
                    <tr key={row.entryExternalId}>
                      <Td strong>
                        <Code>{row.entryExternalId}</Code>
                      </Td>
                      <Td>
                        <Status
                          tone={row.action === "block" ? "warn" : "neutral"}
                        >
                          {t(`action.${row.action}`)}
                        </Status>
                      </Td>
                      <Td align="right">
                        {row.action === "boost"
                          ? format.decimal(row.weight, 1)
                          : "–"}
                      </Td>
                      <Td>{row.reason ?? "–"}</Td>
                      <Td>{format.dateTime(row.updatedAt)}</Td>
                      <Td align="right">
                        <span className="inline-flex items-center gap-4">
                          <Menu
                            label={t("column.menu")}
                            items={[
                              {
                                label: t("button.edit"),
                                onSelect: () => edit(row),
                              },
                            ]}
                          />
                          <IconButton
                            icon="x"
                            size={26}
                            label={t("button.remove", {
                              id: row.entryExternalId,
                            })}
                            disabled={busy !== null}
                            onClick={() => void remove(row.entryExternalId)}
                          />
                        </span>
                      </Td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </TableScroll>
        </Pane>
      )}
    </>
  );
}
