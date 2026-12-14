"use client";

import { useFormatter, useTranslations } from "next-intl";

import {
  Button,
  ConfirmAction,
  DegradedSection,
  EmptyState,
  Hint,
  Pane,
  Prose,
  Skeleton,
  Stack,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import {
  ApiError,
  deleteOwnerlessMemory,
  listOwnerlessMemories,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { ownerlessErrorKey } from "./ownerless-errors";

/**
 * Memorable knowledge nobody owns (ADR-0185): reaper output, seeded rules.
 * No owner can delete it, so the administrator does, one entry at a time.
 */
export function OwnerlessMemoriesSection() {
  const t = useTranslations("system_purge");
  const format = useFormatter();
  const resource = useResource(() => listOwnerlessMemories());
  const { data } = resource;

  const remove = async (id: string) => {
    await deleteOwnerlessMemory(id)
      .then(() =>
        resource.mutate((current) =>
          current
            ? { ...current, items: current.items.filter((i) => i.id !== id) }
            : { supported: true, items: [] },
        ),
      )
      .catch(async (cause: unknown) => {
        // The entry may have changed under us: show the fresh list, keep the error.
        if (cause instanceof ApiError && cause.status !== 403) {
          await resource.reload();
        }
        throw cause;
      });
  };

  return (
    <Pane
      flush={Boolean(data?.supported && data.items.length > 0)}
      title={t("ownerless.title")}
      description={t("ownerless.intro")}
    >
      {data === undefined && resource.loading && <Skeleton height={64} />}
      {data === undefined && !resource.loading && (
        <DegradedSection
          title={t("ownerless.title")}
          reason={t(ownerlessErrorKey(resource.error))}
          onRetry={() => void resource.reload()}
        />
      )}
      {data && !data.supported && <Hint>{t("ownerless.unsupported")}</Hint>}
      {data?.supported && data.items.length === 0 && (
        <EmptyState message={t("ownerless.empty")} />
      )}
      {data?.supported && data.items.length > 0 && (
        <TableScroll>
          <Table>
            <thead>
              <tr>
                <Th>{t("ownerless.summary")}</Th>
                <Th>{t("ownerless.source")}</Th>
                <Th>{t("ownerless.created")}</Th>
                <Th>
                  <span className="sr-only">{t("ownerless.actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <Td strong>{item.summary}</Td>
                  <Td>
                    {item.isRule
                      ? t("ownerless.source_rule")
                      : t("ownerless.source_system", {
                          createdBy: item.createdBy ?? "—",
                          agent: item.originAgent ?? "—",
                        })}
                  </Td>
                  <Td>
                    {item.createdAt === null
                      ? "—"
                      : format.dateTime(new Date(item.createdAt), {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                  </Td>
                  <Td align="right">
                    <ConfirmAction
                      level={1}
                      tone="down"
                      title={t("ownerless.confirm_title")}
                      confirmLabel={t("ownerless.delete")}
                      onConfirm={() => remove(item.id)}
                      trigger={({ start }) => (
                        <Button
                          size={32}
                          variant="danger"
                          aria-label={t("ownerless.delete_aria", {
                            summary: item.summary,
                          })}
                          onClick={start}
                        >
                          {t("ownerless.delete")}
                        </Button>
                      )}
                    >
                      <Stack gap={8}>
                        <Prose>{item.summary}</Prose>
                        <Hint>
                          {t(
                            item.isRule
                              ? "ownerless.confirm_rule"
                              : "ownerless.confirm_body",
                          )}
                        </Hint>
                      </Stack>
                    </ConfirmAction>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
    </Pane>
  );
}
