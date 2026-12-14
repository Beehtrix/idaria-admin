"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  Divider,
  ErrorBlock,
  Fact,
  FactGrid,
  InlineNotice,
  Page,
  PageHeader,
  Pane,
  Radio,
  RadioGroup,
  Row,
  Skeleton,
  Stack,
  Status,
} from "@/components/ui";
import {
  ApiError,
  getMemoryBackend,
  type MemoryBackend,
  setMemoryBackend,
} from "@/lib/core/api";
import { useHashScroll } from "@/lib/use-hash-scroll";
import { useResource } from "@/lib/use-resource";

import { MemoryPurgeSection } from "./memory-purge-section";
import { OwnerlessMemoriesSection } from "./ownerless-memories-section";

const BACKENDS: readonly MemoryBackend[] = ["postgres", "inmemory"];

function saveErrorKey(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  if (error.status === 400 && error.code === "database_url_required") {
    return "error.database_url";
  }
  if (error.status === 409) return "error.no_provider";
  return undefined;
}

export function StorageScreen() {
  const t = useTranslations("system_storage");
  const tSystem = useTranslations("system");
  const resource = useResource(() => getMemoryBackend());
  const [choice, setChoice] = useState<MemoryBackend | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(undefined);
  const [saved, setSaved] = useState<MemoryBackend | null>(null);

  const state = resource.data;
  useHashScroll(state !== undefined);
  // MEM-25 — while a restart is pending the saved choice is preselected, the
  // running backend stays shown apart.
  const pendingChoice = state?.restartRequiredToApply
    ? state.desired
    : undefined;
  const selected = choice ?? pendingChoice ?? state?.current ?? "inmemory";
  const databaseMissing = state !== undefined && !state.databaseUrlPresent;
  const canSave =
    state !== undefined &&
    !saving &&
    selected !== (pendingChoice ?? state.current) &&
    !(selected === "postgres" && databaseMissing);

  const save = async () => {
    setSaving(true);
    setSaveError(undefined);
    setSaved(null);
    await setMemoryBackend(selected)
      .then(async (result) => {
        setSaved(result.backend);
        setChoice(null);
        await resource.reload();
        return result;
      })
      .catch((cause: unknown) => setSaveError(cause));
    setSaving(false);
  };

  const errorKey = saveErrorKey(saveError);

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        description={t("page.description")}
        breadcrumbs={[
          { label: tSystem("crumb.system"), href: "/system/platform" },
          { label: tSystem("crumb.storage"), href: "/system/storage" },
        ]}
      />

      {state === undefined && resource.loading && (
        <Pane title={t("state.pane")}>
          <FactGrid columns={4}>
            <Skeleton height={36} />
            <Skeleton height={36} />
            <Skeleton height={36} />
            <Skeleton height={36} />
          </FactGrid>
        </Pane>
      )}
      {state === undefined && !resource.loading && (
        <ErrorBlock
          title={t("state.pane")}
          error={resource.error}
          onRetry={() => void resource.reload()}
        />
      )}

      {state && (
        <>
          <Pane title={t("state.pane")}>
            <FactGrid columns={4}>
              <Fact label={t("state.backend")}>
                <Code>{state.current}</Code>
              </Fact>
              <Fact label={t("state.env_default")}>
                <Code>{state.envDefault}</Code>
              </Fact>
              <Fact label={t("state.provider")}>
                {state.activeProviderId ? (
                  <Code>{state.activeProviderId}</Code>
                ) : (
                  "—"
                )}
              </Fact>
              <Fact label="DATABASE_URL">
                <Status tone={state.databaseUrlPresent ? "ok" : "rest"}>
                  {t(state.databaseUrlPresent ? "state.set" : "state.not_set")}
                </Status>
              </Fact>
            </FactGrid>
          </Pane>

          {state.restartRequiredToApply && (
            <InlineNotice tone="warn" title={t("state.restart_title")}>
              {state.desired && state.desired !== state.current
                ? t("state.restart_body_named", {
                    desired: t(`choice.${state.desired}`),
                    current: t(`choice.${state.current}`),
                  })
                : t("state.restart_body")}
            </InlineNotice>
          )}

          <Pane title={t("choice.pane")}>
            <Stack>
              <RadioGroup
                aria-label={t("choice.pane")}
                value={selected}
                disabled={saving}
                onChange={(value) => {
                  setChoice(value as MemoryBackend);
                  setSaved(null);
                  setSaveError(undefined);
                }}
              >
                {BACKENDS.map((backend) => (
                  <Radio
                    key={backend}
                    value={backend}
                    label={t(`choice.${backend}`)}
                    description={
                      backend === "postgres" && databaseMissing
                        ? t("choice.needs_database")
                        : undefined
                    }
                    disabled={backend === "postgres" && databaseMissing}
                  />
                ))}
              </RadioGroup>
              <Row>
                <Button
                  variant="primary"
                  loading={saving}
                  disabled={!canSave}
                  onClick={() => void save()}
                >
                  {t("choice.save")}
                </Button>
              </Row>
              {saved && (
                <InlineNotice
                  tone="warn"
                  title={t("choice.saved", { backend: saved })}
                />
              )}
              {Boolean(saveError) && (
                <ErrorBlock
                  error={saveError}
                  what={errorKey ? t(errorKey) : undefined}
                />
              )}
            </Stack>
          </Pane>
        </>
      )}
      <Divider />
      <MemoryPurgeSection />
      <OwnerlessMemoriesSection />
    </Page>
  );
}
