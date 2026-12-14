"use client";

import { useTranslations } from "next-intl";

import { Code, Hint, Pane, Row, Stack } from "@/components/ui";
import {
  ApiError,
  getMergeCandidateDetail,
  type MergeCandidateResolution,
  resolveMergeCandidate,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { useKnowledgeFormat } from "../shared/use-knowledge-format";
import { type DetailProps, FailureOrMissing } from "./inconsistency-detail";
import {
  DetailSkeletonText,
  IssueStatusLabel,
  MemorySide,
  PairGrid,
  ResolvedFacts,
  ResolveForm,
} from "./issue-parts";

export function DuplicateDetail({ id, onResolved, onStale }: DetailProps) {
  const t = useTranslations("maintenance");
  const format = useKnowledgeFormat();
  const detail = useResource(() => getMergeCandidateDetail(id), [id]);
  const data = detail.data?.id === id ? detail.data : undefined;

  const describe = (error: ApiError) => {
    if (error.code === "duplicates.not_an_owner") {
      return t("error.not_an_owner");
    }
    if (error.code === "duplicates.not_found") return t("error.not_found");
    return undefined;
  };

  return (
    <Pane pad={16} title={t("title.duplicate")}>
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
            <IssueStatusLabel status={data.props.status} />
            <Hint>
              {t("duplicate.cosine_label")}{" "}
              <Code size={12} color="meta">
                {format.decimal(data.props.cosine_sim, 3)}
              </Code>
            </Hint>
          </Row>
          <PairGrid>
            <MemorySide letter="A" memory={data.mkA} />
            <MemorySide letter="B" memory={data.mkB} />
          </PairGrid>
          {data.props.status === "open" ? (
            <ResolveForm<MergeCandidateResolution>
              key={data.id}
              options={[
                {
                  value: "keep_a",
                  label: t("resolve.keep_a"),
                  description: t("resolve.keep_a_hint"),
                  deletes: data.mkB?.props.summary ?? null,
                  submitLabel: t("resolve.delete_b"),
                  disabled: !data.mkA,
                },
                {
                  value: "keep_b",
                  label: t("resolve.keep_b"),
                  description: t("resolve.keep_b_hint"),
                  deletes: data.mkA?.props.summary ?? null,
                  submitLabel: t("resolve.delete_a"),
                  disabled: !data.mkB,
                },
                {
                  value: "not_duplicate",
                  label: t("resolve.not_duplicate"),
                  description: t("resolve.not_duplicate_hint"),
                  submitLabel: t("resolve.submit_not_duplicate"),
                },
              ]}
              onResolve={(resolution, reason) =>
                resolveMergeCandidate(id, {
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
