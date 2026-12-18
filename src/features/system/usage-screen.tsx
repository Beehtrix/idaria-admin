"use client";

import {
  useFormatter,
  useLocale,
  useTimeZone,
  useTranslations,
} from "next-intl";
import { useMemo, useState } from "react";

import {
  EmptyState,
  ErrorBlock,
  InlineNotice,
  Metric,
  Page,
  PageHeader,
  Pane,
  Row,
  Segmented,
  Skeleton,
  Stack,
  TextLink,
} from "@/components/ui";
import { useResource } from "@/lib/use-resource";

import {
  getUsageDashboard,
  type UsageBucketSize,
  type UsageDashboard,
} from "./api";
import { CostChart, CostTable } from "./usage-chart";
import {
  defaultCurrency,
  DISPLAY_CURRENCIES,
  type DisplayCurrency,
  eurPerUsdFor,
} from "./usage-currency";
import { BreakdownPane, EurPerUsdContext, useUsageFormat } from "./usage-table";

type RangeKey = "24h" | "7d" | "30d" | "all";

const BUCKET_MS: Record<UsageBucketSize, number> = {
  hour: 3_600_000,
  day: 86_400_000,
};

/** `buckets` counts the bars, the current one included. */
const RANGES: readonly {
  key: RangeKey;
  buckets: number | null;
  bucket: UsageBucketSize;
}[] = [
  { key: "24h", buckets: 24, bucket: "hour" },
  { key: "7d", buckets: 7, bucket: "day" },
  { key: "30d", buckets: 30, bucket: "day" },
  { key: "all", buckets: null, bucket: "day" },
];

/** A model is worth a mention from this share on. */
const NOTABLE_SHARE = 0.5;

/** Words only where they hold; anything else stays a percentage. */
const FRACTIONS = [
  { value: 1 / 2, key: "share_half" },
  { value: 2 / 3, key: "share_two_thirds" },
  { value: 3 / 4, key: "share_three_quarters" },
] as const;
const FRACTION_TOLERANCE = 0.02;

function sinceFor(range: (typeof RANGES)[number]): string | undefined {
  if (range.buckets === null) return undefined;
  // The server floors `since`; half a bucket short survives a DST shift.
  const unit = BUCKET_MS[range.bucket];
  const back = (range.buckets - 1) * unit - unit / 2;
  return new Date(Date.now() - back).toISOString();
}

function Kpi({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="glass-lit flex flex-col gap-6 rounded-panel border border-line px-18 py-16 shadow-lit">
      <span className="text-13 text-meta">{label}</span>
      <Metric size={32}>{value}</Metric>
      {hint && <span className="text-12 text-meta">{hint}</span>}
    </div>
  );
}

function Kpis({
  data,
  isConverted,
}: {
  data: UsageDashboard;
  isConverted: boolean;
}) {
  const t = useTranslations("system_usage");
  const format = useFormatter();
  const { money, usd, tokens, count, percent } = useUsageFormat();
  const { totals, fx } = data;
  const unpriced = totals.unpricedCalls ?? 0;
  const savings = totals.cacheSavingsUsd ?? 0;
  // A converted figure is never shown as a ledger figure: name rate and day.
  const converted =
    isConverted && fx
      ? t("currency.converted", {
          usd: usd(totals.costUsd),
          // A publication day, not an instant: noon UTC keeps every zone on it.
          date: format.dateTime(new Date(`${fx.date}T12:00:00Z`), {
            dateStyle: "medium",
            timeZone: "UTC",
          }),
        })
      : undefined;
  const costHint = [
    converted,
    unpriced > 0 ? t("kpi.cost_unpriced", { count: unpriced }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-14 max-xl:grid-cols-[repeat(3,minmax(0,1fr))] max-lg:grid-cols-[repeat(2,minmax(0,1fr))]">
      <Kpi
        label={t("kpi.cost")}
        value={money(totals.costUsd)}
        hint={costHint || undefined}
      />
      <Kpi
        label={t("kpi.cache_savings")}
        value={money(savings)}
        // Net of the write surcharge: only a negative figure needs the reason.
        hint={t(
          savings < 0
            ? "kpi.cache_savings_hint_negative"
            : "kpi.cache_savings_hint",
          { uncached: money(totals.costUsd + savings) },
        )}
      />
      <Kpi
        label={t("kpi.calls")}
        value={count(totals.calls)}
        hint={
          totals.subscriptionCalls > 0
            ? t("kpi.calls_subscription", {
                count: totals.subscriptionCalls,
              })
            : undefined
        }
      />
      <Kpi
        label={t("kpi.cache")}
        value={percent(totals.cacheHitRatio)}
        hint={t("kpi.cache_hint")}
      />
      <Kpi
        label={t("kpi.tokens")}
        value={`${tokens(totals.inputTokens)} / ${tokens(totals.outputTokens)}`}
        hint={t("kpi.tokens_hint")}
      />
    </div>
  );
}

function UsageNotes({ data }: { data: UsageDashboard }) {
  const t = useTranslations("system_usage");
  const { money } = useUsageFormat();
  const { totals } = data;
  const unpriced = totals.unpricedCalls ?? 0;
  const models = totals.unpricedModels ?? [];
  if (totals.subscriptionCalls === 0 && unpriced === 0) return null;

  const unpricedTitle = t("note.unpriced_title", {
    calls: unpriced,
    models: models.length,
  });
  const modelNames = models.join(", ");
  const unpricedBody = t("note.unpriced_body", { models: modelNames });
  const subscriptionBody = t("note.subscription_body", {
    reference: money(totals.referenceCostUsd),
  });

  return (
    <InlineNotice
      tone="info"
      title={
        totals.subscriptionCalls > 0
          ? t("note.subscription_title", { count: totals.subscriptionCalls })
          : unpricedTitle
      }
    >
      {totals.subscriptionCalls > 0
        ? [
            subscriptionBody,
            unpriced > 0
              ? t("note.unpriced_inline", {
                  calls: unpriced,
                  models: modelNames,
                })
              : null,
          ]
            .filter(Boolean)
            .join(" ")
        : unpricedBody}
    </InlineNotice>
  );
}

function useSituation(
  data: UsageDashboard | undefined,
  range: RangeKey,
  eurPerUsd: number | null,
) {
  const t = useTranslations("system_usage");
  const { money, percent } = useUsageFormat(eurPerUsd);
  if (data === undefined) return undefined;

  const { totals, byModel } = data;
  const context = t(`situation.cost_${range}`, { cost: money(totals.costUsd) });

  // The total is short by these calls, which outweighs how it is split.
  const unpriced = totals.unpricedCalls ?? 0;
  if (unpriced > 0) {
    return { context, attention: t("situation.unpriced", { count: unpriced }) };
  }

  // Grouped rows are no single model. One model alone is no finding.
  const priced = byModel.filter((row) => row.costUsd > 0);
  const top = priced
    .filter((row) => row.group === undefined)
    .reduce<(typeof byModel)[number] | undefined>(
      (best, row) =>
        best === undefined || row.costUsd > best.costUsd ? row : best,
      undefined,
    );
  const share = top ? top.costUsd / totals.costUsd : 0;
  if (top === undefined || priced.length < 2 || share < NOTABLE_SHARE) {
    return { context };
  }

  const fraction = FRACTIONS.find(
    (item) => Math.abs(item.value - share) <= FRACTION_TOLERANCE,
  );
  return {
    context,
    attention: fraction
      ? t(`situation.${fraction.key}`, { model: top.key })
      : t("situation.share_percent", {
          model: top.key,
          share: percent(Math.floor(share * 100) / 100),
        }),
  };
}

export function UsageScreen() {
  const t = useTranslations("system_usage");
  const tSystem = useTranslations("system");
  const format = useFormatter();
  const timeZone = useTimeZone();
  const [rangeKey, setRangeKey] = useState<RangeKey>("24h");
  const [asTable, setAsTable] = useState(false);
  const locale = useLocale();
  const [currency, setCurrency] = useState<DisplayCurrency>(
    defaultCurrency(locale),
  );
  const range = RANGES.find((item) => item.key === rangeKey) ?? RANGES[0];

  const { data, error, loading, reload } = useResource(
    () =>
      getUsageDashboard({
        bucket: range?.bucket ?? "hour",
        since: range ? sinceFor(range) : undefined,
        tz: timeZone,
      }).then((dashboard) => ({ ...dashboard, rangeKey })),
    [rangeKey, timeZone],
  );
  const eurPerUsd = eurPerUsdFor(currency, data?.fx);
  // `data` outlives a range switch; the line only speaks for the selection.
  const situation = useSituation(
    data?.rangeKey === rangeKey && error == null ? data : undefined,
    rangeKey,
    eurPerUsd,
  );

  const hasUsage = data?.timeSeries.some((bucket) => bucket.calls > 0) ?? false;
  const size = range?.bucket ?? "hour";

  const bucketLabel = useMemo(
    () => (value: string, weekday: boolean) =>
      format.dateTime(
        new Date(value),
        weekday
          ? { weekday: "short" }
          : size === "day"
            ? { dateStyle: "medium" }
            : { dateStyle: "short", timeStyle: "short" },
      ),
    [format, size],
  );

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        situation={situation}
        description={t("page.description")}
        breadcrumbs={[
          { label: tSystem("crumb.system"), href: "/system/platform" },
          { label: tSystem("crumb.usage"), href: "/system/usage" },
        ]}
        actions={
          <Row>
            {data?.fx && (
              <Segmented
                aria-label={t("currency.label")}
                value={currency}
                onChange={setCurrency}
                options={DISPLAY_CURRENCIES.map((code) => ({
                  value: code,
                  label: code,
                }))}
              />
            )}
            <Segmented
              aria-label={t("page.range")}
              value={rangeKey}
              onChange={setRangeKey}
              options={RANGES.map((item) => ({
                value: item.key,
                label: t(`range.${item.key}`),
              }))}
            />
          </Row>
        }
      />

      {data === undefined && loading && (
        <Stack gap={14} aria-busy="true">
          <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-14">
            <Skeleton height={104} />
            <Skeleton height={104} />
            <Skeleton height={104} />
            <Skeleton height={104} />
            <Skeleton height={104} />
          </div>
          <Skeleton height={280} />
        </Stack>
      )}

      {data === undefined && !loading && (
        <ErrorBlock
          title={t("page.title")}
          error={error}
          onRetry={() => void reload()}
        />
      )}

      {data && (
        <EurPerUsdContext.Provider value={eurPerUsd}>
          {Boolean(error) && (
            <ErrorBlock error={error} onRetry={() => void reload()} />
          )}
          <Kpis data={data} isConverted={eurPerUsd !== null} />
          {hasUsage ? (
            <Pane
              title={t(
                size === "hour" ? "chart.title_hour" : "chart.title_day",
              )}
              description={[timeZone, t(`chart.span_${rangeKey}`)].join(" · ")}
              actions={
                <TextLink onClick={() => setAsTable((current) => !current)}>
                  {t(asTable ? "chart.as_chart" : "chart.as_table")}
                </TextLink>
              }
            >
              {asTable ? (
                <CostTable series={data.timeSeries} label={bucketLabel} />
              ) : (
                <CostChart
                  series={data.timeSeries}
                  size={size}
                  weekdays={rangeKey === "7d"}
                  label={bucketLabel}
                />
              )}
            </Pane>
          ) : (
            <EmptyState
              message={t("chart.empty")}
              hint={t("chart.empty_hint")}
            />
          )}
          <UsageNotes data={data} />
          {hasUsage && (
            <>
              <BreakdownPane
                title={t("breakdown.by_model")}
                column={t("breakdown.model")}
                rows={data.byModel}
                total={data.totals.costUsd}
                mono
              />
              <BreakdownPane
                title={t("breakdown.by_source")}
                column={t("breakdown.source")}
                rows={data.bySource}
                total={data.totals.costUsd}
              />
            </>
          )}
        </EurPerUsdContext.Provider>
      )}
    </Page>
  );
}
