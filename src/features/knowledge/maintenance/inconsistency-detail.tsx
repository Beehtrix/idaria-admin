"use client";

import { useTranslations } from "next-intl";

import {
  Hint,
  Pane,
  Row,
  Stack,
  Status,
  type StatusTone,
} from "@/components/ui";
import {
  ApiError,
  getInconsistencyDetail,
  type InconsistencyResolution,
  type InconsistencySeverity,
  resolveInconsistency,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { SourceFailure } from "../shared/source-failure";
import {
  DetailSkeletonText,
  IssueStatusLabel,
  MemorySide,
  PairGrid,
  ResolvedFacts,
  ResolveForm,
} from "./issue-parts";

export const SEVERITY_TONE: Record<InconsistencySeverity, StatusTone> = {
  high: "down",
  medium: "warn",
  low: "neutral",
};

export type DetailProps = {
  id: string;
  onResolved: () => void;
  onStale: () => void;
};

export function InconsistencyDetail({ id, onResolved, onStale }: DetailProps) {
  const t = useTranslations("maintenance");
  const detail = useResource(() => getInconsistencyDetail(id), [id]);
  const data = detail.data?.id === id ? detail.data : undefined;

  const describe = (error: ApiError) => {
    if (error.code === "inconsistency.not_an_owner") {
      return t("error.not_an_owner");
    }
    if (error.code === "inconsistency.not_found") return t("error.not_found");
    return undefined;
  };

  return (
    <Pane pad={16} title={t("title.inconsistency")}>
      {detail.error !== undefined && !data ? (
        <FailureOrMissing
          error={detail.error}
          onRetry={() => void detail.reload()}
        />
      ) : !data ? (
        <DetailSkeletonText />
      ) : (
        <Stack>
          <Row>
            <Status tone={SEVERITY_TONE[data.props.severity]}>
              {t(`severity.${data.props.severity}`)}
            </Status>
            {data.props.status !== "open" && (
              <IssueStatusLabel status={data.props.status} />
            )}
            <Hint>{data.props.summary}</Hint>
          </Row>
          <PairGrid>
            <MemorySide letter="A" memory={data.mkA} />
            <MemorySide letter="B" memory={data.mkB} />
          </PairGrid>
          {data.props.status === "open" ? (
            <ResolveForm<InconsistencyResolution>
              key={data.id}
              options={[
                {
                  value: "a_wins",
                  label: t("resolve.a_wins"),
                  description: t("resolve.a_wins_hint"),
                  deletes: data.mkB?.props.summary ?? null,
                  submitLabel: t("resolve.delete_b"),
                  disabled: !data.mkA,
                },
                {
                  value: "b_wins",
                  label: t("resolve.b_wins"),
                  description: t("resolve.b_wins_hint"),
                  deletes: data.mkA?.props.summary ?? null,
                  submitLabel: t("resolve.delete_a"),
                  disabled: !data.mkB,
                },
                {
                  value: "both",
                  label: t("resolve.both"),
                  description: t("resolve.both_hint"),
                  submitLabel: t("resolve.submit_both"),
                },
                {
                  value: "dismiss",
                  label: t("resolve.dismiss"),
                  description: t("resolve.dismiss_hint"),
                  submitLabel: t("resolve.submit_dismiss"),
                },
              ]}
              onResolve={(resolution, reason) =>
                resolveInconsistency(id, {
                  resolution,
                  ...(reason ? { reason } : {}),
                })
              }
              onResolved={onResolved}
              onStale={onStale}
              describe={describe}
              quoteHint={t("resolve.quote_hint")}
              confirmDeleteTitle={t("confirm.delete_title")}
              confirmResolveTitle={(label) =>
                t("confirm.resolve_title", { label: String(label) })
              }
            />
          ) : (
            <ResolvedFacts
              status={data.props.status}
              resolution={
                data.props.resolution
                  ? t(`resolve.${data.props.resolution}`)
                  : null
              }
              resolvedAt={data.props.resolved_at}
              resolvedBy={data.props.resolved_by}
            />
          )}
        </Stack>
      )}
    </Pane>
  );
}

export function FailureOrMissing({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const t = useTranslations("maintenance");
  if (error instanceof ApiError && error.status === 404) {
    return <Hint>{t("error.not_found")}</Hint>;
  }
  return (
    <SourceFailure error={error} title={t("title.detail")} onRetry={onRetry} />
  );
}
