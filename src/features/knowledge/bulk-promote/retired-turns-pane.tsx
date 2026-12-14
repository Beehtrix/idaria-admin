"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  EmptyState,
  Hint,
  LoadMore,
  Pane,
  Skeleton,
  Stack,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import { listRetiredTurns, unretireTurn } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { SourceFailure } from "../shared/source-failure";
import { useKnowledgeFormat } from "../shared/use-knowledge-format";
import {
  ALLOWABLE_REASONS,
  KNOWN_REASONS,
  retiredErrorKey,
} from "./retired-turns";

const PAGE_SIZE = 100;

/**
 * Turns retired from promotion (ADR-0190) and the administrator's way back:
 * allowing one again drops the mark so the next run may promote it. Ids and
 * reasons only; the turn's text is never shown.
 */
export function RetiredTurnsPane() {
  const t = useTranslations("bulk_promote");
  const format = useKnowledgeFormat();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const resource = useResource(() => listRetiredTurns(limit), [limit]);
  const turns = resource.data;
  const unsupported =
    retiredErrorKey(resource.error) === "bulk_unretire_unsupported";

  const allow = async (turnId: string) => {
    await unretireTurn(turnId).catch(async (cause: unknown) => {
      // Already gone or changed: the fresh list tells.
      await resource.reload();
      throw cause;
    });
    resource.mutate((current) =>
      (current ?? []).filter((turn) => turn.turnId !== turnId),
    );
  };

  return (
    <Pane
      flush={turns !== undefined && turns.length > 0}
      title={t("retired.title")}
      description={t("retired.intro")}
    >
      {turns === undefined && resource.loading && <Skeleton height={64} />}
      {turns === undefined && !resource.loading && unsupported && (
        <Hint>{t("retired.error.bulk_unretire_unsupported")}</Hint>
      )}
      {turns === undefined && !resource.loading && !unsupported && (
        <SourceFailure
          error={resource.error}
          title={t("retired.title")}
          onRetry={() => void resource.reload()}
        />
      )}
      {turns?.length === 0 && <EmptyState message={t("retired.empty")} />}
      {turns !== undefined && turns.length > 0 && (
        <>
          <TableScroll>
            <Table>
              <thead>
                <tr>
                  <Th>{t("retired.turn")}</Th>
                  <Th>{t("retired.reason_label")}</Th>
                  <Th>{t("retired.agent")}</Th>
                  <Th>{t("retired.at")}</Th>
                  <Th>
                    <span className="sr-only">{t("retired.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {turns.map((turn) => (
                  <tr key={turn.turnId}>
                    <Td strong>
                      <Code>{turn.turnId}</Code>
                    </Td>
                    <Td>
                      {KNOWN_REASONS.has(turn.reason) ? (
                        t(`retired.reason.${turn.reason}`)
                      ) : (
                        <Code>{turn.reason}</Code>
                      )}
                    </Td>
                    <Td>
                      {turn.agentSlug ? <Code>{turn.agentSlug}</Code> : "—"}
                    </Td>
                    <Td>
                      {turn.retiredAt ? format.dateTime(turn.retiredAt) : "—"}
                    </Td>
                    <Td align="right">
                      {ALLOWABLE_REASONS.has(turn.reason) && (
                        <ConfirmAction
                          level={1}
                          confirmVariant="primary"
                          title={t("retired.confirm_title")}
                          confirmLabel={t("retired.allow")}
                          onConfirm={() => allow(turn.turnId)}
                          trigger={({ start }) => (
                            <Button
                              size={32}
                              aria-label={t("retired.allow_aria", {
                                turnId: turn.turnId,
                              })}
                              onClick={start}
                            >
                              {t("retired.allow")}
                            </Button>
                          )}
                        >
                          <Stack gap={8}>
                            <Code>{turn.turnId}</Code>
                            <span className="text-14 leading-[1.5] text-text">
                              {t("retired.confirm_body")}
                            </span>
                          </Stack>
                        </ConfirmAction>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
          {turns.length >= limit && (
            <div className="p-14">
              <LoadMore
                loading={resource.loading}
                onClick={() => setLimit((current) => current + PAGE_SIZE)}
              />
            </div>
          )}
        </>
      )}
    </Pane>
  );
}
