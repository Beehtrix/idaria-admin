"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Button,
  Card,
  ConfirmAction,
  ErrorBlock,
  Fact,
  FactGrid,
  Field,
  Hint,
  Prose,
  Radio,
  RadioGroup,
  Row,
  Stack,
  Status,
  type StatusTone,
  TextArea,
  TextLink,
} from "@/components/ui";
import { ApiError, type MemorableKnowledgeNode } from "@/lib/core/api";

import { CharCount } from "../shared/char-count";
import { clip, Quote } from "../shared/memory-quote";
import { useKnowledgeFormat } from "../shared/use-knowledge-format";
import { useUserNames } from "../shared/use-user-names";
import type { IssueStatus } from "./maintenance-types";

const REASON_MAX = 1000;

export const STATUS_TONE: Record<IssueStatus, StatusTone> = {
  open: "warn",
  resolved: "ok",
  dismissed: "rest",
};

/** One side of a pair: the memory as far as this viewer may see it. */
export function MemorySide({
  letter,
  memory,
}: {
  letter: "A" | "B";
  memory: MemorableKnowledgeNode | null;
}) {
  const t = useTranslations("maintenance");
  const format = useKnowledgeFormat();
  const nameOf = useUserNames();

  if (!memory) {
    return (
      <Card className="shadow-lit">
        <span className="text-13 font-medium text-meta">{letter}</span>
        <Hint>{t("side.not_accessible")}</Hint>
      </Card>
    );
  }

  const { kind, significance, summary, rationale, acl_owners, created_at } =
    memory.props;
  const owners = acl_owners.map((id) => nameOf(id) ?? id).join(", ");
  return (
    <Card className="shadow-lit">
      <Row gap={10}>
        <span className="text-13 font-medium text-meta">{letter}</span>
        <Hint>
          {significance === undefined
            ? kind
            : `${kind} · ${format.decimal(significance)}`}
        </Hint>
      </Row>
      <span className="text-16 leading-[1.5] text-ink">{summary}</span>
      {rationale && <Hint>{t("side.rationale", { rationale })}</Hint>}
      <Hint>
        {t("side.owner", { owners, date: format.shortDate(created_at) })}
      </Hint>
      <TextLink
        href={`/knowledge/memories/${encodeURIComponent(memory.id)}`}
        icon="arrow-right"
        className="self-start"
      >
        {t("side.open_memory")}
      </TextLink>
    </Card>
  );
}

export function PairGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-14">
      {children}
    </div>
  );
}

/** Resolved pairs are read-only: what was decided, when and by whom. */
export function ResolvedFacts({
  status,
  resolution,
  resolvedAt,
  resolvedBy,
}: {
  status: IssueStatus;
  resolution: ReactNode;
  resolvedAt: string | null;
  resolvedBy: string | null;
}) {
  const t = useTranslations("maintenance");
  const format = useKnowledgeFormat();
  const nameOf = useUserNames();
  return (
    <Stack>
      <FactGrid columns={3}>
        <Fact label={t("resolved.resolution")}>{resolution ?? "–"}</Fact>
        <Fact label={t("resolved.at")}>
          {resolvedAt ? format.dateTime(resolvedAt) : "–"}
        </Fact>
        <Fact label={t("resolved.by")}>
          {resolvedBy ? (nameOf(resolvedBy) ?? resolvedBy) : "–"}
        </Fact>
      </FactGrid>
      {status !== "open" && <Hint>{t(`resolved.read_only_${status}`)}</Hint>}
    </Stack>
  );
}

export type ResolveOption<R extends string> = {
  value: R;
  label: ReactNode;
  description: ReactNode;
  /** Text of what gets deleted. Set only on irreversible choices. */
  deletes?: string | null;
  /** Says what happens. */
  submitLabel: string;
  /** The choice keeps a side that no longer exists (`409 keeper_missing`). */
  disabled?: boolean;
};

/** The first choice that can be made; the first one when none can. */
export function firstEnabled<R extends string>(
  options: readonly ResolveOption<R>[],
): R {
  return (options.find((option) => !option.disabled) ?? options[0]).value;
}

export type ResolveFormProps<R extends string> = {
  options: readonly ResolveOption<R>[];
  onResolve: (resolution: R, reason?: string) => Promise<unknown>;
  /** Decided here. Picks the next entry. */
  onResolved: (resolution: R) => void;
  /** Someone else was faster (409): the shown state is stale. */
  onStale: () => void;
  /** Maps a failure code to administrator language. */
  describe: (error: ApiError) => ReactNode;
  confirmDeleteTitle: ReactNode;
  confirmResolveTitle: (label: ReactNode) => ReactNode;
  /** Line next to a destructive button. */
  quoteHint: ReactNode;
};

export function ResolveForm<R extends string>({
  options,
  onResolve,
  onResolved,
  onStale,
  describe,
  confirmDeleteTitle,
  confirmResolveTitle,
  quoteHint,
}: ResolveFormProps<R>) {
  const t = useTranslations("maintenance");
  const [choice, setChoice] = useState<R>(() => firstEnabled(options));
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<unknown>(undefined);

  const selected =
    options.find((option) => option.value === choice) ?? options[0];
  const destructive = selected.deletes !== undefined;

  const resolve = () =>
    onResolve(choice, reason.trim() || undefined)
      .then(() => {
        setFailure(undefined);
        onResolved(choice);
        return undefined;
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 409) {
          onStale();
          return undefined;
        }
        setFailure(error);
        return undefined;
      });

  return (
    <>
      <RadioGroup
        label={t("resolve.label")}
        value={choice}
        onChange={(value) => setChoice(value as R)}
      >
        {options.map((option) => (
          <Radio
            key={option.value}
            value={option.value}
            label={option.label}
            disabled={option.disabled}
            description={
              option.disabled ? (
                <>
                  {option.description} {t("resolve.side_missing")}
                </>
              ) : (
                option.description
              )
            }
          />
        ))}
      </RadioGroup>
      <Field
        label={t("resolve.reason")}
        aside={<CharCount value={reason} max={REASON_MAX} />}
      >
        <TextArea
          value={reason}
          rows={2}
          maxLength={REASON_MAX}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>
      {failure !== undefined && (
        <ErrorBlock
          error={failure}
          what={failure instanceof ApiError ? describe(failure) : undefined}
        />
      )}
      <Row>
        <ConfirmAction
          level={1}
          tone={destructive ? "down" : undefined}
          confirmVariant={destructive ? "danger" : "primary"}
          title={
            destructive
              ? confirmDeleteTitle
              : confirmResolveTitle(selected.label)
          }
          confirmLabel={selected.submitLabel}
          onConfirm={resolve}
          trigger={({ start }) => (
            <Button
              variant={destructive ? "danger" : "secondary"}
              onClick={start}
            >
              {selected.submitLabel}
            </Button>
          )}
        >
          {destructive ? (
            <Stack>
              <Quote>
                {selected.deletes
                  ? clip(selected.deletes)
                  : t("side.not_accessible")}
              </Quote>
              <Prose>{t("confirm.delete_body")}</Prose>
            </Stack>
          ) : (
            <Prose>{selected.description}</Prose>
          )}
        </ConfirmAction>
        {destructive && <Hint>{quoteHint}</Hint>}
      </Row>
    </>
  );
}

export function IssueStatusLabel({ status }: { status: IssueStatus }) {
  const t = useTranslations("maintenance");
  return <Status tone={STATUS_TONE[status]}>{t(`status.${status}`)}</Status>;
}

export function DetailSkeletonText() {
  const t = useTranslations("maintenance");
  return <Hint>{t("detail.loading")}</Hint>;
}
