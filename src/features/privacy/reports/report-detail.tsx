"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  Row,
  Skeleton,
  Stack,
  TextLink,
} from "@/components/ui";
import {
  type FieldClassificationItem,
  listFieldClassifications,
} from "@/lib/core/api";
import type { MissReportDto } from "@/lib/core/privacy-reports";
import { PRIVACY_SHIELD_STORE_HREF } from "@/lib/core/privacy-shield";
import { getReceipt } from "@/lib/core/receipts";
import { useResource } from "@/lib/use-resource";

import { fieldsHref } from "../paths";
import {
  addDenyTerm,
  isSingleTerm,
  listsTerm,
  readDenyList,
} from "./deny-list";

type Cleared = { toolName: string; field: string; scope?: string };

function FieldLink({
  entry,
  items,
}: {
  entry: Cleared;
  items: readonly FieldClassificationItem[];
}) {
  const t = useTranslations("privacy_reports");
  const item = items.find(
    (candidate) =>
      candidate.toolName === entry.toolName &&
      candidate.fieldPath === entry.field &&
      (entry.scope === undefined || candidate.scope === entry.scope),
  );
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-12 gap-y-2">
      <Code size={13} color="text">
        {entry.toolName}: {entry.field}
      </Code>
      <TextLink
        icon="arrow-right"
        href={fieldsHref(item?.status ?? "confirmed", entry.toolName, item?.id)}
      >
        {t("detail.check_field")}
      </TextLink>
    </li>
  );
}

/** The receipt holds no values, so this names candidates, never the culprit. */
function ValueSource({ turnId }: { turnId?: string }) {
  const t = useTranslations("privacy_reports");
  const receipt = useResource(
    () => (turnId ? getReceipt(turnId) : Promise.resolve(null)),
    [turnId],
  );
  const fields = useResource(() => listFieldClassifications());

  if (!turnId) return <Hint>{t("detail.source_no_turn")}</Hint>;
  if (receipt.loading && receipt.data === undefined) {
    return <Skeleton height={56} />;
  }
  if (receipt.error !== undefined) {
    return <ErrorBlock error={receipt.error} />;
  }
  if (receipt.data === null || receipt.data === undefined) {
    return <Hint>{t("detail.source_gone")}</Hint>;
  }

  // `scope` is on the wire since contract v2; the ported type predates it.
  const cleared: readonly Cleared[] =
    receipt.data.receipt.operatorClearedFields ?? [];
  const bypassed = receipt.data.receipt.bypassedTools ?? [];
  return (
    <Stack gap={8}>
      {cleared.length > 0 ? (
        <>
          <Hint>{t("detail.source_hint")}</Hint>
          <ul className="m-0 flex list-none flex-col gap-6 p-0">
            {cleared.map((entry) => (
              <FieldLink
                key={`${entry.toolName}-${entry.scope ?? ""}-${entry.field}`}
                entry={entry}
                items={fields.data?.items ?? []}
              />
            ))}
          </ul>
        </>
      ) : (
        <Hint>{t("detail.source_none")}</Hint>
      )}
      {bypassed.length > 0 && (
        <Hint>
          {t("detail.source_bypassed", {
            tools: bypassed.map((entry) => entry.toolName).join(", "),
          })}
        </Hint>
      )}
    </Stack>
  );
}

function DenyListAction({
  term,
  busy,
  onAdd,
}: {
  term: string;
  busy: boolean;
  onAdd: () => void;
}) {
  const t = useTranslations("privacy_reports");
  const list = useResource(readDenyList);
  const data = list.data;

  if (list.error !== undefined && data === undefined) {
    return <Hint>{t("detail.deny_unavailable")}</Hint>;
  }
  if (data === undefined) return <Skeleton height={32} />;
  if (listsTerm(data, term)) return <Hint>{t("detail.deny_listed")}</Hint>;

  const single = isSingleTerm(term);
  return (
    <Stack gap={8}>
      <Hint>{t("detail.deny_text")}</Hint>
      {!single && <Hint>{t("detail.deny_separator")}</Hint>}
      {!data.promptMasking && (
        <Hint>
          {t("detail.deny_masking_off")}{" "}
          <TextLink href={PRIVACY_SHIELD_STORE_HREF}>
            {t("detail.guard_settings")}
          </TextLink>
        </Hint>
      )}
      <div>
        <Button
          size={32}
          variant="primary"
          loading={busy}
          disabled={!single || busy}
          onClick={onAdd}
        >
          {t("button.add_term")}
        </Button>
      </div>
    </Stack>
  );
}

/** What an admin needs to close a report: where it came from, what to do. */
export function ReportDetail({
  report,
  resolving,
  onResolve,
  onTermAdded,
}: {
  report: MissReportDto;
  resolving: boolean;
  onResolve: () => void;
  onTermAdded: () => Promise<void>;
}) {
  const t = useTranslations("privacy_reports");
  const [adding, setAdding] = useState(false);
  const [failure, setFailure] = useState<unknown>(undefined);

  const add = async () => {
    setAdding(true);
    setFailure(undefined);
    await addDenyTerm(report.term)
      .then(() => onTermAdded())
      .catch((cause: unknown) => setFailure(cause));
    setAdding(false);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-32 p-16 max-lg:grid-cols-1">
      <Stack gap={8}>
        <span className="text-14 font-medium text-ink">
          {t("detail.source_title")}
        </span>
        <ValueSource turnId={report.turnId} />
      </Stack>
      <Stack gap={12}>
        <span className="text-14 font-medium text-ink">
          {t("detail.fix_title")}
        </span>
        <DenyListAction
          term={report.term}
          busy={adding}
          onAdd={() => void add()}
        />
        {failure !== undefined && <ErrorBlock error={failure} />}
        <Row gap={8}>
          <Button
            size={32}
            loading={resolving}
            disabled={adding}
            onClick={onResolve}
          >
            {t("button.resolve")}
          </Button>
        </Row>
      </Stack>
    </div>
  );
}
