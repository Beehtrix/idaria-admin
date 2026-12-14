"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import {
  Button,
  ErrorBlock,
  Hint,
  Row,
  Skeleton,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import { listAdminAgents } from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { shortDateTime } from "../shared/date-text";
import { channelName } from "./channel-names";
import {
  type DirectSendRecord,
  KNOWN_SEND_CODES,
  listDirectSends,
  nextBefore,
  outcomeTone,
} from "./direct-sends";
import { useDirectoryNames } from "./directory-people";

function useOutcomeText(): (record: DirectSendRecord) => string {
  const t = useTranslations("plugins");
  return (record) => {
    const outcome = t(`direct_sends.outcome_${record.outcome}`);
    if (!record.code) return outcome;
    const reason = KNOWN_SEND_CODES.has(record.code)
      ? t(`direct_sends.code_${record.code}`)
      : record.code;
    return `${outcome}: ${reason}`;
  };
}

/**
 * ADR-0420 — whom this plugin let an agent write to, newest first. The log
 * keeps no text, only person, agent, channel and outcome, for 90 days.
 */
export function DirectSendsList({ pluginId }: { pluginId: string }) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const outcomeText = useOutcomeText();
  const [rows, setRows] = useState<DirectSendRecord[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [retention, setRetention] = useState(90);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(undefined);
  const { names } = useDirectoryNames(rows.map((row) => row.personId));
  const agents = useResource(() => listAdminAgents(), []);
  const agentName = (slug: string) =>
    agents.data?.agents.find((agent) => agent.slug === slug)?.name ?? slug;

  const load = useCallback(
    async (from?: string) => {
      await listDirectSends(pluginId, from)
        .then((page) => {
          setError(undefined);
          setRows((current) =>
            from ? [...current, ...page.sends] : page.sends,
          );
          setBefore(nextBefore(page));
          setRetention(page.retention_days);
          setLoading(false);
          return page;
        })
        .catch((cause: unknown) => {
          setError(cause);
          setLoading(false);
        });
    },
    [pluginId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const unavailable =
    error instanceof ApiError &&
    error.code === "runtime.direct_sends_unavailable";

  return (
    <Stack gap={12}>
      <Stack gap={4}>
        <span className="text-14 font-medium text-ink">
          {t("direct_sends.title")}
        </span>
        <Hint>{t("direct_sends.intro", { days: retention })}</Hint>
      </Stack>
      {loading && rows.length === 0 ? (
        <Skeleton height={44} />
      ) : unavailable ? (
        <Hint>{t("direct_sends.unavailable")}</Hint>
      ) : error !== undefined && rows.length === 0 ? (
        <ErrorBlock
          error={error}
          what={t("direct_sends.load_failed")}
          onRetry={() => {
            setLoading(true);
            void load();
          }}
        />
      ) : rows.length === 0 ? (
        <Hint>{t("direct_sends.empty")}</Hint>
      ) : (
        <TableScroll>
          <Table>
            <thead>
              <tr>
                <Th>{t("direct_sends.column_at")}</Th>
                <Th>{t("direct_sends.column_person")}</Th>
                <Th>{t("direct_sends.column_agent")}</Th>
                <Th>{t("direct_sends.column_channel")}</Th>
                <Th>{t("direct_sends.column_outcome")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const person = names.get(row.personId);
                return (
                  <tr key={row.id}>
                    <Td className="whitespace-nowrap tabular-nums">
                      {shortDateTime(row.at, format)}
                    </Td>
                    <Td strong>
                      {person === undefined
                        ? t("direct_sends.person_loading")
                        : person.kind === "named"
                          ? person.name
                          : t(
                              person.kind === "gone"
                                ? "direct_sends.person_gone"
                                : "direct_messages.person_unread",
                            )}
                    </Td>
                    <Td>{agentName(row.agentSlug)}</Td>
                    <Td>{channelName(row.channelType)}</Td>
                    <Td>
                      <Row gap={8}>
                        <Status tone={outcomeTone(row)}>
                          {outcomeText(row)}
                        </Status>
                        {row.dryRun && <Hint>{t("direct_sends.dry_run")}</Hint>}
                        {row.replayed && (
                          <Hint>{t("direct_sends.replayed")}</Hint>
                        )}
                      </Row>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableScroll>
      )}
      {error !== undefined && rows.length > 0 && !unavailable && (
        <ErrorBlock error={error} what={t("direct_sends.load_failed")} />
      )}
      {before && (
        <Row>
          <Button
            size={32}
            loading={loading}
            onClick={() => {
              setLoading(true);
              void load(before);
            }}
          >
            {t("direct_sends.more")}
          </Button>
        </Row>
      )}
    </Stack>
  );
}
