"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Button,
  Callout,
  ErrorBlock,
  Pane,
  Skeleton,
  Stack,
  TextLink,
} from "@/components/ui";
import {
  type CliBackendsResponse,
  getCliBackends,
  recheckCliBackends,
} from "@/lib/core/api";

import { CliRow } from "./llm-cli-row";
import { TurnBudget } from "./llm-turn-budget";

const REFRESHED_MS = 4_000;

type Load =
  | { kind: "loading" }
  | { kind: "ready"; data: CliBackendsResponse }
  | { kind: "error"; error: unknown };

export function LlmSubscriptions({
  onShowProviders,
  onRefreshed,
}: {
  onShowProviders: () => void;
  onRefreshed: () => void;
}) {
  const t = useTranslations("system_llm");
  const format = useFormatter();
  const [state, setState] = useState<Load>({ kind: "loading" });
  const [rechecking, setRechecking] = useState(false);
  const [justRefreshed, setJustRefreshed] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  const load = async (force: boolean) => {
    if (force) setRechecking(true);
    // The re-check also adopts an already signed-in CLI as the provider.
    await (force ? recheckCliBackends() : getCliBackends())
      .then((data) => {
        setState({ kind: "ready", data });
        if (force) {
          onRefreshed();
          setJustRefreshed(true);
          if (refreshTimer.current) clearTimeout(refreshTimer.current);
          refreshTimer.current = setTimeout(
            () => setJustRefreshed(false),
            REFRESHED_MS,
          );
        }
        return data;
      })
      .catch((error: unknown) => {
        // Only the first load fails loudly; later the last good state stays.
        setState((current) =>
          current.kind === "ready" ? current : { kind: "error", error },
        );
      });
    if (force) setRechecking(false);
  };

  useEffect(() => {
    void getCliBackends(false)
      .then((data) => {
        setState({ kind: "ready", data });
        return data;
      })
      .catch((error: unknown) => setState({ kind: "error", error }));
  }, []);

  return (
    <>
      <Callout title={t("subscription.explainer_title")}>
        <Stack gap={8}>
          <span>{t("subscription.explainer_body")}</span>
          <span>{t("subscription.explainer_single")}</span>
          <span>{t("subscription.explainer_fact_check")}</span>
          <TextLink
            icon="arrow-right"
            onClick={onShowProviders}
            className="self-start"
          >
            {t("subscription.assign_link")}
          </TextLink>
        </Stack>
      </Callout>

      {state.kind === "loading" && (
        <Pane flush title={t("subscription.pane")}>
          <Stack gap={14} className="p-16" aria-busy="true">
            <Skeleton height={36} />
            <Skeleton height={36} />
          </Stack>
        </Pane>
      )}
      {state.kind === "error" && (
        <ErrorBlock
          title={t("subscription.pane")}
          error={state.error}
          onRetry={() => void load(true)}
        />
      )}
      {state.kind === "ready" && (
        <Pane
          flush
          title={t("subscription.pane")}
          description={
            justRefreshed
              ? t("subscription.refreshed")
              : t("subscription.last_checked", {
                  time: format.dateTime(new Date(state.data.generatedAt), {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  }),
                })
          }
          actions={
            <Button
              size={32}
              icon="refresh"
              loading={rechecking}
              onClick={() => void load(true)}
            >
              {rechecking
                ? t("subscription.rechecking")
                : t("subscription.recheck")}
            </Button>
          }
        >
          {state.data.backends.map((backend) => (
            <CliRow
              key={backend.id}
              backend={backend}
              toolsDir={state.data.cliToolsDir}
              onChanged={() => void load(true)}
            />
          ))}
        </Pane>
      )}

      <TurnBudget />
    </>
  );
}
