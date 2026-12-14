"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Checkbox,
  Code,
  ErrorBlock,
  Fact,
  FactGrid,
  Field,
  Hint,
  Pane,
  Row,
  SectionHeader,
  Segmented,
  Stack,
  Status,
  TextInput,
} from "@/components/ui";
import {
  ApiError,
  type MemoryPurgeAxis,
  type MemoryPurgeWarning,
  previewMemoryPurge,
  purgeMemory,
} from "@/lib/core/api";

import {
  isEmptyPreview,
  type LayerCount,
  previewLayers,
  type PurgePreview,
  type PurgeReport,
  reportLayers,
  unsupportedLayers,
} from "./purge-counts";
import { PLUGIN_WARNING_CODES } from "./purge-plugin-data";
import { PluginTables } from "./purge-plugin-tables";

const AXES: readonly MemoryPurgeAxis[] = [
  "all",
  "agent",
  "user",
  "team",
  "channel",
];

/** Compared with the input and sent to the server. Never translated. */
const CONFIRM_ALL = "DELETE ALL MEMORY";

const WARNING_CODES = new Set([
  "kg_not_modelled",
  "kg_history_unsupported",
  "user_axis_kg_only",
  "user_axis_scratch_only",
  "audit_unavailable",
  "audit_update_failed",
  "reseed_failed",
  "user_selector_resolved",
  "user_unknown",
  "user_layers_unsupported",
  "generated_files_pending",
  "sessions_not_revoked",
  "workflow_results_skipped",
  ...PLUGIN_WARNING_CODES,
]);

const ERROR_CODES = new Set([
  "invalid_selector",
  "selector_required",
  "preview_required",
  "confirmation_mismatch",
  "audit_write_failed",
  "plugin_data_busy",
  "plugin_data_purge_failed",
]);

/** Codes after which repeating the purge may help; nothing was deleted. */
const RETRY_CODES = new Set(["plugin_data_busy", "plugin_data_purge_failed"]);

/** Params a warning sentence reads; layer names are translated here. */
function useWarningParams(): (
  warning: MemoryPurgeWarning,
) => Record<string, string> {
  const t = useTranslations("system_purge");
  return (warning) => {
    const params = warning.params ?? {};
    if (warning.code !== "user_layers_unsupported") return params;
    const { known, unknown } = unsupportedLayers(params.layers);
    return {
      ...params,
      layers: [...known.map((layer) => t(`layer.${layer}`)), ...unknown].join(
        ", ",
      ),
    };
  };
}

export function Warning({ warning }: { warning: MemoryPurgeWarning }) {
  const t = useTranslations("system_purge");
  const paramsOf = useWarningParams();
  return (
    <Status tone="warn" className="whitespace-normal!">
      <Code color="text">{warning.code}</Code>
      {WARNING_CODES.has(warning.code) && (
        <>
          {" · "}
          {t.rich(`warning.${warning.code}`, {
            ...paramsOf(warning),
            code: (chunks) => <Code color="text">{chunks}</Code>,
          })}
        </>
      )}
    </Status>
  );
}

/** Person-related layers beyond memory and history; nothing when absent. */
export function LayerFacts({ layers }: { layers: LayerCount[] }) {
  const t = useTranslations("system_purge");
  const format = useFormatter();
  if (layers.length === 0) return null;
  return (
    <FactGrid columns={4}>
      {layers.map(({ layer, count }) => (
        <Fact key={layer} label={t(`layer.${layer}`)}>
          {format.number(count)}
        </Fact>
      ))}
    </FactGrid>
  );
}

export function MemoryPurgeError({ error }: { error: unknown }) {
  const t = useTranslations("system_purge");
  const code = error instanceof ApiError ? error.code : null;
  const known = code !== null && ERROR_CODES.has(code);
  const forbidden = error instanceof ApiError && error.status === 403;
  const message = error instanceof ApiError ? error.serverMessage : null;
  return (
    <ErrorBlock
      error={error}
      what={
        forbidden
          ? t("error.forbidden")
          : known
            ? t(`error.${code}`)
            : (message ?? undefined)
      }
      todo={
        code !== null && RETRY_CODES.has(code)
          ? t(`error_todo.${code}`)
          : undefined
      }
    />
  );
}

export function MemoryPurgeSection() {
  const t = useTranslations("system_purge");
  const format = useFormatter();
  const [axis, setAxis] = useState<MemoryPurgeAxis>("all");
  const [selector, setSelector] = useState("");
  const [reseed, setReseed] = useState(false);
  const [typed, setTyped] = useState("");
  const [preview, setPreview] = useState<PurgePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<unknown>(undefined);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(undefined);
  const [result, setResult] = useState<PurgeReport | null>(null);

  const trimmed = selector.trim();
  const needsSelector = axis !== "all";
  const phrase = axis === "all" ? CONFIRM_ALL : trimmed;

  /** A stale preview must never gate a delete of another selection. */
  const resetStaging = () => {
    setPreview(null);
    setPreviewError(undefined);
    setDeleteError(undefined);
    setResult(null);
    setTyped("");
  };

  const changeAxis = (next: MemoryPurgeAxis) => {
    setAxis(next);
    if (next === "all") setSelector("");
    else setReseed(false);
    resetStaging();
  };

  const loadPreview = async () => {
    setPreviewing(true);
    setPreviewError(undefined);
    setResult(null);
    setTyped("");
    await previewMemoryPurge(
      needsSelector ? { axis, selector: trimmed } : { axis, reseed },
    )
      .then((value) => {
        setPreview(value);
        return value;
      })
      .catch((cause: unknown) => {
        setPreviewError(cause);
        setPreview(null);
      });
    setPreviewing(false);
  };

  const nothingToDelete = preview !== null && isEmptyPreview(preview);
  const matches = phrase.length > 0 && typed === phrase;
  const canDelete = preview !== null && !nothingToDelete && matches;

  const runDelete = async () => {
    if (!canDelete || preview === null) return;
    setDeleting(true);
    setDeleteError(undefined);
    await purgeMemory({
      axis,
      ...(needsSelector ? { selector: trimmed } : {}),
      confirm: phrase,
      previewToken: preview.previewToken,
      ...(axis === "all" ? { reseed } : {}),
    })
      .then((value) => {
        setResult(value);
        setPreview(null);
        setTyped("");
        return value;
      })
      .catch((cause: unknown) => setDeleteError(cause));
    setDeleting(false);
  };

  return (
    <section id="memory-purge" className="flex scroll-mt-24 flex-col gap-16">
      <SectionHeader
        title={t("page.title")}
        description={t("page.description")}
      />
      <Hint>
        {t.rich("page.never", {
          code: (chunks) => <Code color="text">{chunks}</Code>,
        })}
      </Hint>

      <Pane title={t("target.pane")} pad={16}>
        <Stack>
          <Segmented
            aria-label={t("target.axis")}
            value={axis}
            onChange={changeAxis}
            options={AXES.map((value) => ({
              value,
              label: t(`axis.${value}`),
            }))}
          />
          {needsSelector ? (
            <Field
              label={t("target.selector")}
              hint={t.rich(`hint.${axis}`, {
                code: (chunks) => <Code color="text">{chunks}</Code>,
              })}
            >
              <TextInput
                mono
                value={selector}
                placeholder={t(`placeholder.${axis}`)}
                disabled={deleting}
                onChange={(event) => {
                  setSelector(event.target.value);
                  resetStaging();
                }}
              />
            </Field>
          ) : (
            <Checkbox
              checked={reseed}
              disabled={deleting}
              label={t("target.reseed")}
              description={t("target.reseed_hint")}
              onChange={(event) => {
                setReseed(event.target.checked);
                resetStaging();
              }}
            />
          )}
          <Row>
            <Button
              loading={previewing}
              disabled={deleting || (needsSelector && trimmed.length === 0)}
              onClick={() => void loadPreview()}
            >
              {t("target.preview")}
            </Button>
          </Row>
        </Stack>
      </Pane>

      {Boolean(previewError) && <MemoryPurgeError error={previewError} />}

      <Pane title={t("preview.pane")} pad={16}>
        {preview === null ? (
          <Hint>{t("preview.empty")}</Hint>
        ) : (
          <Stack>
            <FactGrid columns={4}>
              <Fact label={t("preview.scratch")}>
                {t("preview.scratch_value", { count: preview.scratchCount })}
              </Fact>
              <Fact label={t("preview.facts")}>
                {format.number(preview.kgCount)}
              </Fact>
              <Fact label={t("preview.history")}>
                {t("preview.history_value", {
                  count: preview.chatHistoryCount,
                })}
              </Fact>
              <Fact label={t("preview.reseed")}>
                {preview.reseedEntries.length}
              </Fact>
            </FactGrid>
            <LayerFacts layers={previewLayers(preview)} />
            {preview.reseedEntries.length > 0 && (
              <Hint>
                {t("preview.reseed_entries", {
                  entries: preview.reseedEntries.join(", "),
                })}
              </Hint>
            )}
            {preview.warnings.map((warning) => (
              <Warning key={warning.code} warning={warning} />
            ))}
            <PluginTables data={preview.pluginData} />
            <Hint>{t("preview.scope")}</Hint>
          </Stack>
        )}
      </Pane>

      <Pane title={t("confirm.pane")} tone="down" pad={16}>
        {preview === null ? (
          <Hint>{t("confirm.preview_first")}</Hint>
        ) : nothingToDelete ? (
          <Hint>{t("confirm.nothing")}</Hint>
        ) : (
          <Stack>
            <Field
              label={t.rich(
                needsSelector ? "confirm.type_selector" : "confirm.type",
                {
                  phrase,
                  code: (chunks) => <Code>{chunks}</Code>,
                },
              )}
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
                disabled={!canDelete}
                onClick={() => void runDelete()}
              >
                {t("confirm.action")}
              </Button>
              <Hint>{t("confirm.after")}</Hint>
            </Row>
            {Boolean(deleteError) && <MemoryPurgeError error={deleteError} />}
          </Stack>
        )}
      </Pane>

      {result && (
        <Pane title={t("result.pane")} tone="ok" pad={16}>
          <Stack>
            <FactGrid columns={4}>
              <Fact label={t("preview.scratch")}>
                {format.number(result.scratchDeleted)}
              </Fact>
              <Fact label={t("preview.facts")}>
                {format.number(result.kgDeleted)}
              </Fact>
              <Fact label={t("preview.history")}>
                {format.number(result.chatHistoryDeleted)}
              </Fact>
              {result.reseededFiles !== undefined && (
                <Fact label={t("result.reseeded")}>{result.reseededFiles}</Fact>
              )}
            </FactGrid>
            <LayerFacts layers={reportLayers(result)} />
            {result.warnings.map((warning) => (
              <Warning key={warning.code} warning={warning} />
            ))}
            <PluginTables data={result.pluginData} />
          </Stack>
        </Pane>
      )}
    </section>
  );
}
