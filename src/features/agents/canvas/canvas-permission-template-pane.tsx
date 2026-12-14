"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ErrorBlock,
  Hint,
  InlineNotice,
  Segmented,
  Skeleton,
  Stack,
} from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";
import {
  getAgentConsultation,
  setConsultationSwitches,
} from "@/lib/core/consultation";
import { useResource } from "@/lib/use-resource";

import {
  getConfigRevisions,
  saveAvailability,
} from "../detail/availability-logic";
import { useBroadReachConfirm } from "../shared/broad-reach";
import { channelTypeLabel } from "./canvas-nodes";
import {
  matchingTemplate,
  type PermissionState,
  planTemplate,
  TEMPLATE_IDS,
  type TemplateChange,
  type TemplateId,
  writesOf,
} from "./canvas-permission-templates";

function useChangeText(): (change: TemplateChange) => string {
  const t = useTranslations("agent_org");
  const channels = (value: string[] | null) =>
    value === null
      ? t("access.all_channels")
      : value.length === 0
        ? t("template.no_channel")
        : value.map(channelTypeLabel).join(", ");
  const yesNo = (value: boolean) => t(value ? "template.yes" : "template.no");
  return (change) => {
    switch (change.field) {
      case "everyone":
        return t("template.change.everyone", {
          from: yesNo(change.from),
          to: yesNo(change.to),
        });
      case "channels":
        return t("template.change.channels", {
          from: channels(change.from),
          to: channels(change.to),
        });
      case "consultable":
        return t("template.change.consultable", {
          from: yesNo(change.from),
          to: yesNo(change.to),
        });
      case "mayConsult":
        return t("template.change.may_consult", {
          from: yesNo(change.from),
          to: yesNo(change.to),
        });
    }
  };
}

/**
 * Applies a permission template: pick one, see every single change it would
 * make, then apply. Only availability and the consultation switches are
 * written, each with its own call; the template itself is stored nowhere.
 */
export function CanvasPermissionTemplatePane({
  agent,
  errorText,
  onApplied,
}: {
  agent: AdminAgentDto;
  errorText: (cause: unknown) => string;
  onApplied: () => Promise<void>;
}) {
  const t = useTranslations("agent_org");
  const changeText = useChangeText();
  const consultation = useResource(
    () => getAgentConsultation(agent.slug),
    [agent.slug],
  );
  // ADR 0277: the availability write carries the revision it was read at.
  const revisions = useResource(
    () => getConfigRevisions(agent.slug),
    [agent.slug],
  );
  const [template, setTemplate] = useState<TemplateId | null>(null);
  const [busy, setBusy] = useState(false);
  const broadReach = useBroadReachConfirm();
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<TemplateId | null>(null);

  if (!agent.availability) return null;
  if (consultation.data === undefined) {
    return consultation.error === undefined ? (
      <Skeleton height={64} />
    ) : (
      <Hint>{t("template.unavailable")}</Hint>
    );
  }

  const current: PermissionState = {
    availability: agent.availability,
    consultable: consultation.data.consultable,
    mayConsult: consultation.data.mayConsult,
  };
  const matching = matchingTemplate(current);
  const chosen = template ?? matching;
  const plan = chosen ? planTemplate(chosen, current) : null;

  async function apply() {
    if (!plan) return;
    setBusy(true);
    setError(null);
    const writes = writesOf(plan);
    const revision =
      revisions.data?.["availability"] ?? (revisions.data ? 0 : undefined);
    const outcome = await (async () => {
      if (writes.availability) {
        // A lead for everyone opens what its team delivers: the kernel asks
        // first, and declining writes none of the template.
        const saved = await broadReach.guard(agent.name, (confirm) =>
          saveAvailability(
            agent.slug,
            plan.next.availability,
            revision,
            confirm,
          ).then(() => true),
        );
        if (!saved) return "declined" as const;
      }
      if (writes.switches) {
        await setConsultationSwitches(agent.slug, {
          consultable: plan.next.consultable,
          mayConsult: plan.next.mayConsult,
        });
      }
      return "saved" as const;
    })().catch((cause: unknown) => {
      setError(errorText(cause));
      return "failed" as const;
    });
    if (outcome === "declined") {
      setBusy(false);
      return;
    }
    const failed = outcome === "failed";
    await Promise.all([onApplied(), consultation.reload(), revisions.reload()]);
    if (!failed) {
      setApplied(chosen);
      setTemplate(null);
    }
    setBusy(false);
  }

  return (
    <Stack gap={12}>
      {broadReach.dialog}
      <div className="flex flex-wrap items-center gap-12">
        <span className="text-13 font-medium text-ink">
          {t("template.title")}
        </span>
        <Segmented<TemplateId>
          aria-label={t("template.title")}
          value={chosen ?? ("" as TemplateId)}
          onChange={(value) => {
            setTemplate(value);
            setApplied(null);
          }}
          options={TEMPLATE_IDS.map((value) => ({
            value,
            label: t(`template.name.${value}`),
          }))}
        />
        {matching && (
          <span className="text-12 text-meta">
            {t("template.matches", { name: t(`template.name.${matching}`) })}
          </span>
        )}
      </div>
      {chosen && <Hint>{t(`template.about.${chosen}`)}</Hint>}
      {plan && plan.changes.length > 0 && (
        <Stack gap={8}>
          <span className="text-13 text-text">{t("template.preview")}</span>
          <ul className="flex flex-col gap-4 text-13 text-text">
            {plan.changes.map((change) => (
              <li key={change.field}>{changeText(change)}</li>
            ))}
          </ul>
          {plan.reachesNobody && (
            <InlineNotice tone="warn" title={t("template.nobody_title")}>
              {t("template.nobody_body")}
            </InlineNotice>
          )}
          <div>
            <Button
              variant="primary"
              loading={busy}
              onClick={() => void apply()}
            >
              {t("template.apply", { name: t(`template.name.${chosen}`) })}
            </Button>
          </div>
        </Stack>
      )}
      {plan && plan.changes.length === 0 && template !== null && (
        <Hint>{t("template.nothing")}</Hint>
      )}
      {applied && (
        <InlineNotice
          tone="info"
          title={t("template.applied", { name: t(`template.name.${applied}`) })}
        />
      )}
      {error && <ErrorBlock what={error} />}
    </Stack>
  );
}
