"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Field,
  Hint,
  IconButton,
  Select,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextInput,
  TextLink,
  Th,
} from "@/components/ui";
import {
  type AdminAgentBindingDto,
  replaceAgentBindings,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

type Row = AdminAgentBindingDto & { id: number; added?: boolean };

function clean(rows: readonly AdminAgentBindingDto[]) {
  return rows
    .map((row) => ({
      channel_type: row.channel_type.trim(),
      channel_key: row.channel_key.trim(),
    }))
    .filter((row) => row.channel_type !== "" && row.channel_key !== "");
}

function signature(rows: readonly AdminAgentBindingDto[]) {
  return JSON.stringify(clean(rows));
}

/** Rows of type and key. Saving replaces the whole set. */
export function ChannelBindings({
  slug,
  bindings,
  channelTypes,
  locked,
  onSaved,
}: {
  slug: string;
  bindings: readonly AdminAgentBindingDto[];
  channelTypes: readonly string[];
  locked: boolean;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  const [rows, setRows] = useState<Row[]>(() =>
    bindings.map((binding, id) => ({ ...binding, id })),
  );
  const [nextId, setNextId] = useState(bindings.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const dirty = signature(rows) !== signature(bindings);
  const taken =
    error instanceof ApiError &&
    (error.serverMessage ?? "").includes("already bound");
  const changes = (() => {
    const before = new Set(clean(bindings).map((row) => JSON.stringify(row)));
    const after = new Set(clean(rows).map((row) => JSON.stringify(row)));
    const added = [...after].filter((row) => !before.has(row)).length;
    const removed = [...before].filter((row) => !after.has(row)).length;
    return added + removed;
  })();

  function patch(id: number, change: Partial<AdminAgentBindingDto>) {
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...change } : row)),
    );
  }

  async function save() {
    setBusy(true);
    setError(undefined);
    await replaceAgentBindings(slug, clean(rows))
      .then(() => onSaved())
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  return (
    <Stack>
      <span className="text-13 font-medium text-meta">
        {t("binding.title")}
      </span>
      {rows.length === 0 ? (
        <Hint>{t("binding.empty")}</Hint>
      ) : (
        <TableScroll>
          <Table rowHeight={44}>
            <thead>
              <tr>
                <Th>{t("binding.channel_type")}</Th>
                <Th>{t("binding.channel_key")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <Td strong>
                    {row.added && channelTypes.length > 1 ? (
                      <Select
                        aria-label={t("binding.channel_type")}
                        value={row.channel_type}
                        options={channelTypes.map((value) => ({
                          value,
                          label: value,
                          mono: true,
                        }))}
                        onChange={(value) =>
                          patch(row.id, { channel_type: value })
                        }
                      />
                    ) : row.added && channelTypes.length === 0 ? (
                      <TextInput
                        mono
                        aria-label={t("binding.channel_type")}
                        maxLength={64}
                        value={row.channel_type}
                        onChange={(event) =>
                          patch(row.id, { channel_type: event.target.value })
                        }
                      />
                    ) : (
                      <Code size={13}>{row.channel_type}</Code>
                    )}
                  </Td>
                  <Td>
                    {row.added ? (
                      <Field label="">
                        <TextInput
                          mono
                          aria-label={t("binding.channel_key")}
                          placeholder={t("binding.channel_key")}
                          maxLength={500}
                          value={row.channel_key}
                          onChange={(event) =>
                            patch(row.id, { channel_key: event.target.value })
                          }
                        />
                      </Field>
                    ) : (
                      <Code size={13} color="text">
                        {row.channel_key}
                      </Code>
                    )}
                  </Td>
                  <Td>
                    <IconButton
                      icon="x"
                      label={t(
                        row.added ? "binding.remove_row" : "binding.remove",
                      )}
                      disabled={busy || locked}
                      onClick={() =>
                        setRows((current) =>
                          current.filter((item) => item.id !== row.id),
                        )
                      }
                    />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-start gap-16">
        <TextLink
          icon="plus"
          onClick={
            busy || locked
              ? undefined
              : () => {
                  setRows((current) => [
                    ...current,
                    {
                      id: nextId,
                      added: true,
                      channel_type: channelTypes[0] ?? "",
                      channel_key: "",
                    },
                  ]);
                  setNextId(nextId + 1);
                }
          }
        >
          {t("binding.add")}
        </TextLink>
        {dirty && (
          <>
            <Button
              size={32}
              variant="primary"
              disabled={locked}
              loading={busy}
              onClick={() => void save()}
            >
              {t("binding.save")}
            </Button>
            <Status tone="warn">
              {t("status.unsaved", { count: Math.max(changes, 1) })}
            </Status>
          </>
        )}
      </div>
      {error !== undefined && (
        <ErrorBlock
          error={error}
          what={taken ? t("binding.taken") : undefined}
          todo={taken ? t("binding.taken_next") : undefined}
        />
      )}
    </Stack>
  );
}
