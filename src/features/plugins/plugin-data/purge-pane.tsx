"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  Field,
  Hint,
  Pane,
  Row,
  Stack,
  TextInput,
} from "@/components/ui";

import {
  deletePluginData,
  type PluginDataPreview,
  type PluginDataPurgeResult,
} from "./plugin-data-api";
import { PluginDataError } from "./plugin-data-error";
import {
  confirmMatches,
  hasDeletable,
  pluginDataErrorCode,
  purgeBlock,
} from "./plugin-data-model";

const BLOCK_TEXT = {
  known_ids_incomplete: "delete.blocked_incomplete",
  declarations_pending: "delete.blocked_declarations",
} as const;

/**
 * The typed confirmation and the delete. The button stays off until the
 * admin typed the plugin id exactly and the preview belongs to the
 * selection on screen.
 */
export function PurgePane({
  pluginId,
  preview,
  fresh,
  onReload,
  onDeleted,
}: {
  pluginId: string;
  preview: PluginDataPreview;
  /** The preview answers the current selection and is not being replaced. */
  fresh: boolean;
  /** `resetSelection`: the kernel refused a selected name. */
  onReload: (resetSelection: boolean) => void;
  onDeleted: (result: PluginDataPurgeResult) => void;
}) {
  const t = useTranslations("plugin_data");
  const format = useFormatter();
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const { inventory, previewToken, previewExpiresAt } = preview;
  const deletable = hasDeletable(inventory);
  const block = purgeBlock(inventory);
  const blocked = block !== null;
  const ready =
    fresh &&
    deletable &&
    !blocked &&
    previewToken !== undefined &&
    confirmMatches(typed, pluginId) &&
    !deleting;

  const run = async () => {
    if (!ready || previewToken === undefined) return;
    setDeleting(true);
    setError(undefined);
    await deletePluginData(pluginId, {
      confirm: typed,
      previewToken,
      include: inventory.include,
    })
      .then((result) => {
        setTyped("");
        onDeleted(result);
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setDeleting(false);
  };

  const reload = () => {
    const code = pluginDataErrorCode(error);
    const reset =
      code === "include_invalid" || code === "other_plugin_installed";
    setError(undefined);
    setTyped("");
    onReload(reset);
  };

  const expires = previewExpiresAt ? new Date(previewExpiresAt) : null;

  return (
    <Pane title={t("delete.title")} tone="down" pad={16}>
      {!deletable ? (
        <Hint>{t("delete.nothing")}</Hint>
      ) : (
        <Stack>
          <Field
            label={t.rich("delete.type", {
              id: pluginId,
              code: (chunks) => <Code>{chunks}</Code>,
            })}
          >
            <TextInput
              mono
              value={typed}
              autoComplete="off"
              spellCheck={false}
              disabled={deleting}
              onChange={(event) => setTyped(event.target.value)}
            />
          </Field>
          <Row>
            <Button
              variant="danger"
              loading={deleting}
              disabled={!ready}
              onClick={() => void run()}
            >
              {t("delete.action")}
            </Button>
            <Hint>{t("delete.after")}</Hint>
          </Row>
          {block && (
            <Row>
              <Hint>{t(BLOCK_TEXT[block])}</Hint>
              <Button disabled={!fresh} onClick={reload}>
                {t("delete.reload")}
              </Button>
            </Row>
          )}
          {!fresh && <Hint>{t("delete.refreshing")}</Hint>}
          {fresh && previewToken === undefined && (
            <Hint>{t("delete.no_token")}</Hint>
          )}
          {fresh && expires && !Number.isNaN(expires.getTime()) && (
            <Hint>
              {t("delete.expires", {
                time: format.dateTime(expires, { timeStyle: "short" }),
              })}
            </Hint>
          )}
          {error !== undefined && (
            <PluginDataError error={error} onReload={reload} />
          )}
        </Stack>
      )}
    </Pane>
  );
}
