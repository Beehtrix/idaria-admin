"use client";

import { useState } from "react";

import { useResource } from "@/lib/use-resource";

import { getRunItems } from "./api";
import {
  readRunItemsPage,
  type RunItemsPage,
  type StepOutcome,
} from "./run-model";

export type RunItemsState = {
  /** Undefined until the first page arrives. */
  outcomes: StepOutcome[] | undefined;
  /** The first page failed: there is nothing to show. */
  error: unknown;
  /** A further page failed: the rows loaded so far stay. */
  moreError: unknown;
  loadingMore: boolean;
  hasMore: boolean;
  /** Loads the next page, or retries the page that failed. */
  loadMore: () => void;
  reload: () => void;
};

/** Pages after the first, tied to one run so nothing carries over. */
type MorePages = {
  key: string;
  steps: StepOutcome[];
  /** Undefined: no further page loaded yet, the first page's `next` holds. */
  next: RunItemsPage["next"] | undefined;
  error: unknown;
};

const EMPTY_PAGE: RunItemsPage = { steps: [], next: null };

const fresh = (key: string): MorePages => ({
  key,
  steps: [],
  next: undefined,
  error: undefined,
});

/**
 * ADR 0417 — a run's positions and messages, page by page. The kernel never
 * serves all at once; the next page is the administrator's choice.
 */
export function useRunItems(
  slug: string,
  runId: string,
  enabled: boolean,
  locale: string,
): RunItemsState {
  const key = `${slug}:${runId}:${String(enabled)}:${locale}`;
  const first = useResource(
    () =>
      enabled
        ? getRunItems(slug, runId).then((body) =>
            readRunItemsPage(body, locale),
          )
        : Promise.resolve(EMPTY_PAGE),
    [slug, runId, enabled, locale],
  );
  const [more, setMore] = useState<MorePages>(() => fresh(key));
  const [loadingMore, setLoadingMore] = useState(false);

  const extra = more.key === key ? more : fresh(key);
  const next =
    extra.next !== undefined ? extra.next : (first.data?.next ?? null);

  const loadMore = () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    // The cursor only advances on success, so a retry asks for the same page.
    void getRunItems(slug, runId, next)
      .then((body) => readRunItemsPage(body, locale))
      .then((page) => {
        setMore((earlier) => {
          const base = earlier.key === key ? earlier : fresh(key);
          return {
            key,
            steps: [...base.steps, ...page.steps],
            next: page.next,
            error: undefined,
          };
        });
        return page;
      })
      .catch((failure: unknown) =>
        setMore((earlier) => ({
          ...(earlier.key === key ? earlier : fresh(key)),
          error: failure,
        })),
      )
      .finally(() => setLoadingMore(false));
  };

  return {
    outcomes: first.data ? [...first.data.steps, ...extra.steps] : undefined,
    error: first.error,
    moreError: extra.error,
    loadingMore,
    hasMore: next !== null,
    loadMore,
    reload: () => {
      setMore(fresh(key));
      void first.reload();
    },
  };
}
