"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  Code,
  ConfirmPanel,
  ErrorBlock,
  Fact,
  FactGrid,
  Field,
  Hint,
  Pane,
  Prose,
  Radio,
  RadioGroup,
  Row,
  Skeleton,
  Stack,
  Status,
  TextArea,
  TextInput,
} from "@/components/ui";

import {
  type Declaration,
  declarationOf,
  deleteReadership,
  draftOf,
  type DraftProblem,
  getReadership,
  putReadership,
  type ReaderChoice,
  readerChoice,
  type Readership,
  type ReadershipDraft,
  removalWidens,
  type Sensitivity,
  widens,
} from "./readership";

const CHOICES: readonly ReaderChoice[] = ["nobody", "people", "everyone"];
const SENSITIVITIES: readonly Sensitivity[] = ["internal", "restricted"];

type Notice = "saved" | "removed" | null;

/** A write that waits for the administrator to confirm it. */
type Pending =
  { action: "save"; declaration: Declaration } | { action: "remove" };

/**
 * The discretion readership of this plugin as an integration: shows it,
 * declares it and removes it. Saving asks first when it lets more reach the
 * system or lets its results reach other systems; removing asks first when the
 * declaration is restricted, because without one the system counts as
 * internal. Both decide against a fresh read, not the row shown since loading.
 */
export function ReadershipPane({ pluginId }: { pluginId: string }) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const [current, setCurrent] = useState<Readership | null>(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<unknown>(undefined);
  const [draft, setDraft] = useState<ReadershipDraft | null>(null);
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<"saving" | "removing" | null>(null);
  const [writeError, setWriteError] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<Notice>(null);
  // Only the latest read may settle what is shown.
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    setLoading(true);
    await getReadership(pluginId)
      .then((row) => {
        if (mine !== generation.current) return row;
        setCurrent(row);
        setReadError(undefined);
        setLoading(false);
        return row;
      })
      .catch((cause: unknown) => {
        if (mine !== generation.current) return;
        setReadError(cause);
        setLoading(false);
      });
  }, [pluginId]);

  useEffect(() => {
    // Reading on mount and whenever the plugin changes is the point.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const edit = () => {
    setDraft(draftOf(current));
    setProblem(null);
    setPending(null);
    setWriteError(undefined);
    setNotice(null);
  };

  const change = (patch: Partial<ReadershipDraft>) => {
    setDraft((before) => (before ? { ...before, ...patch } : before));
    setProblem(null);
    setPending(null);
  };

  const write = async (declaration: Declaration) => {
    setBusy("saving");
    setWriteError(undefined);
    setNotice(null);
    const ok = await putReadership(pluginId, declaration)
      .then(() => true)
      .catch((cause: unknown) => {
        setWriteError(cause);
        return false;
      });
    setBusy(null);
    if (!ok) return;
    setDraft(null);
    setNotice("saved");
    await load();
  };

  /**
   * The row as stored now, so that a change another administrator made since
   * this pane loaded counts when deciding whether to ask. `undefined` when the
   * read failed; the error is shown.
   */
  const fresh = async (
    activity: "saving" | "removing",
  ): Promise<Readership | null | undefined> => {
    setBusy(activity);
    setWriteError(undefined);
    setNotice(null);
    const row = await getReadership(pluginId).catch((cause: unknown) => {
      setWriteError(cause);
      return undefined;
    });
    setBusy(null);
    if (row !== undefined) setCurrent(row);
    return row;
  };

  const save = async () => {
    if (!draft) return;
    const result = declarationOf(draft);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    const before = await fresh("saving");
    if (before === undefined) return;
    if (widens(before, result.declaration)) {
      setPending({ action: "save", declaration: result.declaration });
    } else await write(result.declaration);
  };

  const askRemove = async () => {
    const before = await fresh("removing");
    if (before === undefined) return;
    if (before === null) {
      setNotice("removed");
      return;
    }
    if (removalWidens(before)) setPending({ action: "remove" });
    else await remove();
  };

  const remove = async () => {
    setBusy("removing");
    setWriteError(undefined);
    setNotice(null);
    const ok = await deleteReadership(pluginId)
      .then(() => true)
      .catch((cause: unknown) => {
        setWriteError(cause);
        return false;
      });
    setBusy(null);
    if (!ok) return;
    setDraft(null);
    setNotice("removed");
    await load();
  };

  const problemText = (field: DraftProblem["field"]) => {
    if (problem?.field !== field) return undefined;
    return problem.kind === "missing"
      ? t("readership.people_missing")
      : t("readership.invalid_value", { value: problem.value });
  };

  const readersText = (row: Readership) => {
    const choice = readerChoice(row.readers);
    if (choice !== "people" || row.readers.kind !== "set") {
      return t(`readership.readers_${choice}`);
    }
    return t("readership.readers_count", { count: row.readers.ids.length });
  };

  const list = (values: readonly string[]) =>
    values.length === 0 ? (
      <span className="text-meta">{t("readership.none")}</span>
    ) : (
      <Code size={12}>{values.join(", ")}</Code>
    );

  return (
    <Pane
      title={t("readership.title")}
      description={t("readership.description")}
      pad={20}
      gap={16}
    >
      {loading && current === null && readError === undefined ? (
        <Skeleton height={120} />
      ) : readError !== undefined ? (
        <ErrorBlock error={readError} onRetry={() => void load()} />
      ) : (
        <Stack>
          <Prose>{t("readership.explain")}</Prose>
          <Hint>{t("readership.explain_nobody")}</Hint>
          {draft === null ? (
            <Stack>
              {current === null ? (
                <Stack gap={6}>
                  <Status tone="rest">
                    {t("readership.status_undeclared")}
                  </Status>
                  <Hint>{t("readership.undeclared_help")}</Hint>
                </Stack>
              ) : (
                <Stack>
                  <Status tone="neutral">
                    {t("readership.status_declared")}
                  </Status>
                  <FactGrid>
                    <Fact label={t("readership.readers")}>
                      {readersText(current)}
                    </Fact>
                    <Fact label={t("readership.sensitivity")}>
                      {t(`readership.sensitivity_${current.sensitivity}`)}
                    </Fact>
                    <Fact label={t("readership.accepts_systems")}>
                      {list(current.acceptsSystems)}
                    </Fact>
                    <Fact label={t("readership.accepts_classifications")}>
                      {list(current.acceptsClassifications)}
                    </Fact>
                    {current.readers.kind === "set" &&
                      current.readers.ids.length > 0 && (
                        <Fact label={t("readership.people")}>
                          {list(current.readers.ids)}
                        </Fact>
                      )}
                    {current.updatedAt && (
                      <Fact label={t("readership.updated")}>
                        {t("readership.updated_by", {
                          date: format.dateTime(new Date(current.updatedAt), {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }),
                          who: current.updatedBy ?? "—",
                        })}
                      </Fact>
                    )}
                  </FactGrid>
                </Stack>
              )}
              <Row>
                <Button
                  variant={current === null ? "primary" : "secondary"}
                  size={32}
                  disabled={busy !== null}
                  onClick={edit}
                >
                  {current === null
                    ? t("readership.declare")
                    : t("readership.edit")}
                </Button>
                {current !== null && (
                  <Button
                    size={32}
                    loading={busy === "removing"}
                    disabled={busy !== null || pending !== null}
                    onClick={() => void askRemove()}
                  >
                    {t("readership.remove")}
                  </Button>
                )}
              </Row>
              {pending?.action === "remove" && (
                <ConfirmPanel
                  standalone
                  level={1}
                  tone="warn"
                  title={t("readership.confirm_remove_title")}
                  confirmLabel={t("readership.confirm_remove_button")}
                  confirmVariant="primary"
                  busy={busy === "removing"}
                  onConfirm={() => {
                    setPending(null);
                    void remove();
                  }}
                  onCancel={() => setPending(null)}
                >
                  {t("readership.confirm_remove_body")}
                </ConfirmPanel>
              )}
            </Stack>
          ) : (
            <Stack>
              <RadioGroup
                label={t("readership.readers")}
                value={draft.choice}
                disabled={busy !== null || pending !== null}
                onChange={(value) => change({ choice: value as ReaderChoice })}
              >
                {CHOICES.map((choice) => (
                  <Radio
                    key={choice}
                    value={choice}
                    label={t(`readership.readers_${choice}`)}
                    description={t(`readership.readers_${choice}_help`)}
                  />
                ))}
              </RadioGroup>
              {draft.choice === "people" && (
                <Field
                  label={t("readership.people")}
                  hint={t("readership.people_hint")}
                  error={problemText("people")}
                >
                  <TextArea
                    mono
                    rows={4}
                    value={draft.people}
                    disabled={busy !== null || pending !== null}
                    onChange={(event) => change({ people: event.target.value })}
                  />
                </Field>
              )}
              <RadioGroup
                label={t("readership.sensitivity")}
                value={draft.sensitivity}
                disabled={busy !== null || pending !== null}
                onChange={(value) =>
                  change({ sensitivity: value as Sensitivity })
                }
              >
                {SENSITIVITIES.map((value) => (
                  <Radio
                    key={value}
                    value={value}
                    label={t(`readership.sensitivity_${value}`)}
                    description={t(`readership.sensitivity_${value}_help`)}
                  />
                ))}
              </RadioGroup>
              <Field
                label={t("readership.accepts_systems")}
                hint={t("readership.accepts_systems_hint")}
                error={problemText("systems")}
              >
                <TextInput
                  mono
                  value={draft.acceptsSystems}
                  disabled={busy !== null || pending !== null}
                  onChange={(event) =>
                    change({ acceptsSystems: event.target.value })
                  }
                />
              </Field>
              <Field
                label={t("readership.accepts_classifications")}
                hint={t("readership.accepts_classifications_hint")}
                error={problemText("classifications")}
              >
                <TextInput
                  mono
                  value={draft.acceptsClassifications}
                  disabled={busy !== null || pending !== null}
                  onChange={(event) =>
                    change({ acceptsClassifications: event.target.value })
                  }
                />
              </Field>
              {pending?.action === "save" ? (
                <ConfirmPanel
                  standalone
                  level={1}
                  tone="warn"
                  title={t("readership.confirm_title")}
                  confirmLabel={t("readership.confirm_button")}
                  confirmVariant="primary"
                  busy={busy === "saving"}
                  onConfirm={() => {
                    const next = pending.declaration;
                    setPending(null);
                    void write(next);
                  }}
                  onCancel={() => setPending(null)}
                >
                  {t("readership.confirm_body")}
                </ConfirmPanel>
              ) : (
                <Row>
                  <Button
                    variant="primary"
                    size={32}
                    loading={busy === "saving"}
                    disabled={busy !== null}
                    onClick={() => void save()}
                  >
                    {t("readership.save")}
                  </Button>
                  <Button
                    variant="ghost"
                    size={32}
                    disabled={busy !== null}
                    onClick={() => setDraft(null)}
                  >
                    {t("readership.cancel")}
                  </Button>
                </Row>
              )}
            </Stack>
          )}
          {busy === "saving" && <Hint>{t("readership.saving")}</Hint>}
          {busy === "removing" && <Hint>{t("readership.removing")}</Hint>}
          {notice === "saved" && <Hint>{t("readership.saved")}</Hint>}
          {notice === "removed" && <Hint>{t("readership.removed")}</Hint>}
          {writeError !== undefined && <ErrorBlock error={writeError} />}
        </Stack>
      )}
    </Pane>
  );
}
