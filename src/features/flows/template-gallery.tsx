"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  Card,
  ConfirmAction,
  DegradedSection,
  ErrorBlock,
  Hint,
  Row,
  SearchInput,
  Segmented,
  Skeleton,
  Spacer,
  Stack,
  Status,
} from "@/components/ui";
import {
  approveConductorTemplate,
  type ConductorTemplate,
  type ConductorTemplateSlots,
  deleteConductorTemplate,
  rejectConductorTemplate,
  resolveConductorText,
  submitConductorTemplate,
} from "@/lib/core/api";
import type { Resource } from "@/lib/use-resource";

import { apiCode } from "./api";

const SLOT_KINDS: readonly (keyof ConductorTemplateSlots)[] = [
  "groups",
  "agents",
  "actions",
  "events",
  "channels",
];

type Facet = "all" | "bundled" | "mine" | "shared" | "plugins" | "pending";

const FACETS: readonly Facet[] = [
  "all",
  "bundled",
  "mine",
  "shared",
  "plugins",
  "pending",
];

const sourceOf = (template: ConductorTemplate) => template.source ?? "bundled";

export function isOwnTemplate(
  template: ConductorTemplate,
  viewer: string | null,
): boolean {
  if (sourceOf(template) !== "user") return false;
  if (viewer !== null && template.createdBy !== undefined) {
    return template.createdBy === viewer;
  }
  return template.status === "private";
}

function matchesFacet(
  template: ConductorTemplate,
  facet: Facet,
  viewer: string | null,
): boolean {
  const source = sourceOf(template);
  if (facet === "all") return true;
  if (facet === "bundled") return source === "bundled";
  if (facet === "mine") return isOwnTemplate(template, viewer);
  if (facet === "plugins") return source === "plugin";
  if (facet === "shared")
    return source === "user" && template.status === "shared";
  return source === "user" && template.status === "pending";
}

function provenance(template: ConductorTemplate): string {
  const source = sourceOf(template);
  if (source !== "user") return `source_${source}`;
  return `source_user_${template.status ?? "private"}`;
}

export type TemplateGalleryProps = {
  templates: Resource<{ templates: ConductorTemplate[] }>;
  viewer: string | null;
  onUse: (template: ConductorTemplate) => void;
};

export function TemplateGallery({
  templates,
  viewer,
  onUse,
}: TemplateGalleryProps) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const [facet, setFacet] = useState<Facet>("all");
  const [query, setQuery] = useState("");
  const [useCase, setUseCase] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(undefined);

  const all = useMemo(
    () => templates.data?.templates ?? [],
    [templates.data?.templates],
  );
  const text = (value: ConductorTemplate["name"]) =>
    resolveConductorText(value, locale);

  const pendingCount = all.filter((item) =>
    matchesFacet(item, "pending", viewer),
  ).length;

  const useCases = [
    ...new Set(all.map((item) => text(item.useCase).trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  const needle = query.trim().toLowerCase();
  const visible = all.filter((item) => {
    if (!matchesFacet(item, facet, viewer)) return false;
    const itemCase = text(item.useCase).trim();
    if (useCase && itemCase !== useCase) return false;
    if (!needle) return true;
    return [text(item.name), text(item.description), itemCase].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });

  const act = async (id: string, action: () => Promise<unknown>) => {
    if (pending !== null) return;
    setPending(id);
    setFailure(undefined);
    await action()
      .then(() => templates.reload())
      .catch((error: unknown) => {
        setFailure(error);
        void templates.reload();
      });
    setPending(null);
  };

  if (templates.error !== undefined && templates.data === undefined) {
    return (
      <DegradedSection
        title={t("template.title")}
        reason={t("template.load_error")}
        onRetry={() => void templates.reload()}
      />
    );
  }
  if (templates.data === undefined) return <Skeleton height={200} />;

  return (
    <Stack gap={16}>
      <Row gap={12}>
        <Segmented<Facet>
          aria-label={t("template.facet")}
          value={facet}
          onChange={setFacet}
          options={FACETS.map((value) => ({
            value,
            label: t(`template.facet_${value}`),
            count:
              value === "pending" && pendingCount > 0
                ? pendingCount
                : undefined,
          }))}
        />
        <Spacer />
        <SearchInput
          className="w-300"
          label={t("template.search")}
          placeholder={t("template.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </Row>
      {useCases.length > 1 && (
        <Segmented
          aria-label={t("template.use_case")}
          value={useCase}
          onChange={(value) => setUseCase(value === useCase ? "" : value)}
          options={useCases.map((value) => ({ value, label: value }))}
        />
      )}
      {failure !== undefined && (
        <ErrorBlock
          error={failure}
          what={
            apiCode(failure) === "conductor.template_status_conflict"
              ? t("template.status_conflict")
              : undefined
          }
          todo={
            apiCode(failure) === "conductor.template_status_conflict"
              ? t("template.status_conflict_todo")
              : undefined
          }
        />
      )}
      {visible.length === 0 ? (
        <Hint>
          {facet === "pending"
            ? t("template.pending_empty")
            : t("template.none")}
        </Hint>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-12">
          {visible.map((template) => {
            const own = isOwnTemplate(template, viewer);
            const isPending =
              sourceOf(template) === "user" && template.status === "pending";
            const scheduled = (template.graph.triggers ?? []).some(
              (trigger) => trigger.kind === "cron",
            );
            const mapping = SLOT_KINDS.map((kind) => {
              const count = template.slots[kind]?.length ?? 0;
              return count > 0 ? t(`template.slots_${kind}`, { count }) : null;
            }).filter(Boolean);
            const busy = pending === template.id;
            // CON-15: the review names the version on the card; one published
            // meanwhile is refused (409) instead of reviewed unseen.
            const shownVersion = template.latestVersion ?? template.version;
            return (
              <Card key={template.id}>
                <Stack gap={8}>
                  <span className="text-15 font-medium text-ink">
                    {text(template.name)}
                  </span>
                  <Hint>
                    {[
                      t(`template.${provenance(template)}`),
                      t("template.version", { version: shownVersion ?? 1 }),
                      text(template.useCase),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Hint>
                  {scheduled && (
                    <Status tone="neutral">{t("template.scheduled")}</Status>
                  )}
                  <p className="m-0 text-14 leading-[1.5] text-text">
                    {text(template.description)}
                  </p>
                  {isPending && (
                    <Hint>
                      {t("template.submitted_by", {
                        author: template.createdBy ?? "–",
                      })}
                    </Hint>
                  )}
                  <Hint>
                    {[
                      mapping.length > 0
                        ? t("template.you_map", { list: mapping.join(" · ") })
                        : null,
                      template.instantiationCount !== undefined
                        ? t("template.used", {
                            count: template.instantiationCount,
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Hint>
                  <Row gap={8}>
                    <Button
                      size={32}
                      variant="primary"
                      onClick={() => onUse(template)}
                    >
                      {t("template.use")}
                    </Button>
                    {isPending && (
                      <>
                        <Button
                          size={32}
                          loading={busy}
                          disabled={pending !== null}
                          onClick={() =>
                            void act(template.id, () =>
                              approveConductorTemplate(
                                template.id,
                                shownVersion,
                              ),
                            )
                          }
                        >
                          {t("template.approve")}
                        </Button>
                        <Button
                          size={32}
                          variant="ghost"
                          disabled={pending !== null}
                          onClick={() =>
                            void act(template.id, () =>
                              rejectConductorTemplate(
                                template.id,
                                shownVersion,
                              ),
                            )
                          }
                        >
                          {t("template.reject")}
                        </Button>
                      </>
                    )}
                    {own && template.status === "private" && (
                      <Button
                        size={32}
                        variant="ghost"
                        loading={busy}
                        disabled={pending !== null}
                        onClick={() =>
                          void act(template.id, () =>
                            submitConductorTemplate(template.id),
                          )
                        }
                      >
                        {t("template.submit")}
                      </Button>
                    )}
                    {own && (
                      <ConfirmAction
                        level={1}
                        tone="down"
                        title={t("template.delete_title", {
                          name: text(template.name),
                        })}
                        confirmLabel={t("template.delete")}
                        onConfirm={async () => {
                          await deleteConductorTemplate(template.id).then(() =>
                            templates.reload(),
                          );
                        }}
                        trigger={({ start }) => (
                          <Button
                            size={32}
                            variant="danger"
                            disabled={pending !== null}
                            onClick={start}
                          >
                            {t("template.delete")}
                          </Button>
                        )}
                      >
                        {t("template.delete_body")}
                      </ConfirmAction>
                    )}
                  </Row>
                </Stack>
              </Card>
            );
          })}
        </div>
      )}
    </Stack>
  );
}
