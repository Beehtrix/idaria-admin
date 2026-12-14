"use client";

import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import { Card, Monogram, Status } from "@/components/ui";
import { cn } from "@/lib/cn";
import { pickLocalized } from "@/lib/core/localized";
import type { Plugin } from "@/lib/core/store-types";

import { usePluginKindLabel } from "./kind-label";
import { usePluginStatus } from "./plugin-text";
import { pluginHref } from "./plugins-api";

export function PluginCard({
  plugin,
  initials,
  highlighted,
}: {
  plugin: Plugin;
  initials: string;
  highlighted: boolean;
}) {
  const t = useTranslations("plugins");
  const kindLabel = usePluginKindLabel();
  const locale = useLocale();
  const format = useFormatter();
  const statusOf = usePluginStatus();
  const status = statusOf(plugin);
  const action = plugin.action_status;
  const categories = plugin.categories
    .filter((entry) => entry !== "legacy" || plugin.categories.length === 1)
    .slice(0, 3);
  const targets = plugin.integrations_summary;
  const description =
    pickLocalized(plugin.description_localized, locale) ?? plugin.description;
  const setup = plugin.setup_profile;
  const requirement = pickLocalized(setup?.requirement, locale);
  const effort = [
    setup?.audience ? t(`card.audience_${setup.audience}`) : null,
    setup?.estimated_minutes
      ? t("card.minutes", { minutes: setup.estimated_minutes })
      : null,
    requirement,
  ].filter(Boolean);

  return (
    <Link
      href={pluginHref(plugin.id)}
      id={highlighted ? "highlighted-plugin" : undefined}
      className="flex min-w-0 no-underline"
    >
      <Card className={cn("flex-1", highlighted && "bg-lit shadow-lit")}>
        <div className="flex items-start gap-12">
          <Monogram size={40}>{initials}</Monogram>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-15 font-medium text-ink">{plugin.name}</span>
            <span className="flex flex-wrap items-baseline gap-10">
              {plugin.install_state === "update-available" &&
              plugin.available_version ? (
                <span className="text-12 text-ink">
                  {t("card.update", {
                    from: plugin.version,
                    to: plugin.available_version,
                  })}
                </span>
              ) : (
                <span className="font-mono text-12 text-meta">
                  {plugin.version}
                </span>
              )}
              <span className="text-12 text-meta">
                {plugin.signed
                  ? plugin.signed_by
                    ? t("card.signed_by", { name: plugin.signed_by })
                    : t("meta.signed")
                  : t("meta.unsigned")}
              </span>
              {plugin.source && (
                <span className="text-12 text-meta">
                  {t("card.source", { source: plugin.source.name })}
                </span>
              )}
            </span>
          </div>
        </div>
        <p className="m-0 line-clamp-3 text-13 leading-[1.5] text-text">
          {description || t("detail.no_description")}
        </p>
        <div className="mt-auto flex flex-col gap-6 border-t border-t-line pt-10">
          <Status tone={status.tone}>{status.label}</Status>
          {status.detail && (
            <span className="text-13 leading-[1.45] text-meta">
              {status.detail}
            </span>
          )}
          {action &&
            action.state !== "ok" &&
            action.detail !== status.detail && (
              <span className="text-13 leading-[1.45] text-meta">
                {action.title ?? t("action.needs_action")}
                {action.detail ? ` · ${action.detail}` : ""}
              </span>
            )}
          {action?.state === "ok" && action.title && (
            <Status tone="ok" size={12}>
              {action.checked_at
                ? t("card.checked", {
                    title: action.title,
                    time: format.dateTime(new Date(action.checked_at), {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                  })
                : action.title}
            </Status>
          )}
          <span className="flex flex-wrap gap-10">
            {categories.map((category) => (
              <span key={category} className="text-12 text-meta">
                {category}
              </span>
            ))}
            <span className="text-12 text-meta">{kindLabel(plugin.kind)}</span>
            {targets.slice(0, 2).map((target) => (
              <span key={target} className="text-12 text-meta">
                {target}
              </span>
            ))}
            {targets.length > 2 && (
              <span className="text-12 text-meta tabular-nums">
                +{targets.length - 2}
              </span>
            )}
          </span>
          <span className="text-12 text-meta">
            {effort.length > 0 ? effort.join(" · ") : "–"}
          </span>
        </div>
      </Card>
    </Link>
  );
}
