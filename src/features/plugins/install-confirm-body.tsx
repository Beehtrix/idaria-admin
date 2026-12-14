"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";

import { Code, Hint, Prose, Row, Stack } from "@/components/ui";
import {
  blueprintText,
  isKnownCode,
  KNOWN_BLUEPRINT_ADDITIONS,
  KNOWN_BLUEPRINT_OMISSIONS,
  KNOWN_BLUEPRINT_REQUIREMENTS,
  type PluginBlueprint,
} from "@/lib/core/blueprints";

import { channelName } from "./channel-names";
import { DescriptorList } from "./descriptor-list";
import {
  type InstallRefusal,
  NO_UPDATE_EXTRAS,
  type TurnUploadsDeclaration,
  type UpdateReason,
  type UpdateRefusalExtras,
} from "./install-confirm";
import { KeptDataConfirmBody } from "./kept-data-confirm-body";
import { uploadTypesText } from "./turn-uploads";

/** What an blueprint plugin adds and what its agents never get (#2088). */
export function BlueprintConfirmBody({
  pluginName,
  blueprint,
}: {
  pluginName: string;
  blueprint: PluginBlueprint;
}) {
  const t = useTranslations("plugins");
  const locale = useLocale();
  const name = blueprintText(blueprint.label, locale) ?? blueprint.id;
  const description = blueprintText(blueprint.description, locale);
  const line = (
    group: "omission" | "addition" | "requirement",
    known: readonly string[],
    code: string,
  ) =>
    isKnownCode(known, code)
      ? t(`blueprint_confirm.${group}.${code}`)
      : t("blueprint_confirm.unknown_entry", { code });

  return (
    <Stack gap={16}>
      <Prose>{t("blueprint_confirm.lead", { plugin: pluginName, name })}</Prose>
      {description && <Prose>{description}</Prose>}
      <DescriptorList
        heading={t("blueprint_confirm.adds_heading")}
        empty={t("blueprint_confirm.adds_empty")}
        items={blueprint.adds.map((code) =>
          line("addition", KNOWN_BLUEPRINT_ADDITIONS, code),
        )}
      />
      <DescriptorList
        heading={t("blueprint_confirm.omits_heading")}
        empty={t("blueprint_confirm.omits_empty")}
        items={blueprint.omits.map((code) =>
          line("omission", KNOWN_BLUEPRINT_OMISSIONS, code),
        )}
      />
      {blueprint.requires.length > 0 && (
        <DescriptorList
          heading={t("blueprint_confirm.requires_heading")}
          empty=""
          items={blueprint.requires.map((code) =>
            line("requirement", KNOWN_BLUEPRINT_REQUIREMENTS, code),
          )}
        />
      )}
      <Hint>{t("blueprint_confirm.note")}</Hint>
    </Stack>
  );
}

/** Spec 2042 §5.10: infrastructure of idaria itself, installed on request. */
export function SystemFunctionConfirmBody({
  pluginName,
}: {
  pluginName: string;
}) {
  const t = useTranslations("plugins");
  return (
    <Prose>{t("system_function_confirm.lead", { plugin: pluginName })}</Prose>
  );
}

/** The body of an install refusal, whichever kind it is. */
export function InstallRefusalBody({
  refusal,
  pluginName,
}: {
  refusal: InstallRefusal;
  pluginName: string;
}) {
  return refusal.kind === "blueprint" ? (
    <BlueprintConfirmBody
      pluginName={pluginName}
      blueprint={refusal.blueprint}
    />
  ) : refusal.kind === "kept_data" ? (
    <KeptDataConfirmBody pluginName={pluginName} summary={refusal.summary} />
  ) : (
    <SystemFunctionConfirmBody pluginName={pluginName} />
  );
}

export function useRefusalTitle(): (
  refusal: InstallRefusal,
  pluginName: string,
) => string {
  const t = useTranslations("plugins");
  const locale = useLocale();
  return (refusal, pluginName) =>
    refusal.kind === "blueprint"
      ? t("blueprint_confirm.title", {
          name:
            blueprintText(refusal.blueprint.label, locale) ??
            refusal.blueprint.id,
        })
      : refusal.kind === "kept_data"
        ? t("kept_data_confirm.title", { plugin: pluginName })
        : t("system_function_confirm.title", { plugin: pluginName });
}

export function useRefusalConfirmLabel(): (refusal: InstallRefusal) => string {
  const t = useTranslations("plugins");
  const locale = useLocale();
  return (refusal) =>
    refusal.kind === "blueprint"
      ? t("blueprint_confirm.confirm", {
          name:
            blueprintText(refusal.blueprint.label, locale) ??
            refusal.blueprint.id,
        })
      : refusal.kind === "kept_data"
        ? t("kept_data_confirm.confirm")
        : t("system_function_confirm.confirm");
}

/** ADR-0407: the capabilities an update newly requests, granted later. */
function KernelCapabilitiesReason({
  capabilities,
}: {
  capabilities: readonly string[];
}) {
  const t = useTranslations("plugins");
  return (
    <Stack gap={4}>
      <span>{t("update_confirm.reason_adds_kernel_capabilities")}</span>
      {capabilities.length > 0 && (
        <Row gap={6}>
          {capabilities.map((id) => (
            <Code key={id}>{id}</Code>
          ))}
        </Row>
      )}
      <Hint>{t("update_confirm.kernel_capabilities_not_granted")}</Hint>
    </Stack>
  );
}

/** ADR-0420: the update newly asks to write to people directly. */
function DirectMessagesReason({ channels }: { channels: readonly string[] }) {
  const t = useTranslations("plugins");
  return (
    <Stack gap={4}>
      <span>
        {channels.length > 0
          ? t("update_confirm.reason_adds_direct_messages_on", {
              channels: channels.map(channelName).join(", "),
            })
          : t("update_confirm.reason_adds_direct_messages")}
      </span>
      <Hint>{t("update_confirm.direct_messages_not_granted")}</Hint>
    </Stack>
  );
}

/**
 * ADR-0415/0433: the update reads uploads newly or more widely, or no longer
 * requires the agent's model to keep away from them.
 */
function TurnUploadsReason({
  declaration,
  installedRequiresIngestOff,
}: {
  declaration: TurnUploadsDeclaration | null;
  installedRequiresIngestOff?: boolean;
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const dropsIngestOff =
    installedRequiresIngestOff === true &&
    declaration !== null &&
    !declaration.requiresIngestOff;
  return (
    <Stack gap={4}>
      <span>{t("update_confirm.reason_adds_turn_uploads")}</span>
      {declaration && (
        <Hint>
          {t("update_confirm.turn_uploads_declared", {
            types: uploadTypesText(declaration.mediaTypes),
            size: format.number(declaration.maxBytes / 1_048_576, {
              maximumFractionDigits: 1,
            }),
          })}
        </Hint>
      )}
      {dropsIngestOff ? (
        <span>{t("update_confirm.turn_uploads_drops_ingest_off")}</span>
      ) : (
        declaration?.requiresIngestOff && (
          <Hint>
            {t(
              installedRequiresIngestOff === true
                ? "update_confirm.turn_uploads_keeps_ingest_off"
                : "update_confirm.turn_uploads_requires_ingest_off",
            )}
          </Hint>
        )
      )}
    </Stack>
  );
}

/** ADR-0423: capabilities stop being workflow-only and reach agents. */
function ConductorOnlyRemovedReason({
  tools,
  agents,
}: {
  tools: readonly string[];
  agents: readonly string[] | null;
}) {
  const t = useTranslations("plugins");
  return (
    <Stack gap={4}>
      <span>{t("update_confirm.reason_removes_conductor_only")}</span>
      {tools.length > 0 && (
        <Row gap={6}>
          {tools.map((id) => (
            <Code key={id}>{id}</Code>
          ))}
        </Row>
      )}
      {agents !== null &&
        (agents.length === 0 ? (
          <Hint>{t("update_confirm.conductor_only_no_agents")}</Hint>
        ) : (
          <Stack gap={4}>
            <span>
              {t("update_confirm.conductor_only_agents", {
                count: agents.length,
              })}
            </span>
            <Row gap={6}>
              {agents.map((slug) => (
                <Code key={slug}>{slug}</Code>
              ))}
            </Row>
          </Stack>
        ))}
    </Stack>
  );
}

/** The reasons an update needs a confirmation. */
export function UpdateReasonList({
  reasons,
  extras = NO_UPDATE_EXTRAS,
  installedRequiresIngestOff,
}: {
  reasons: readonly UpdateReason[];
  extras?: UpdateRefusalExtras;
  /** ADR-0433: the installed version requires upload ingest off; unknown
   *  when absent (an upload of a package names no installed version). */
  installedRequiresIngestOff?: boolean;
}) {
  const t = useTranslations("plugins");
  return (
    <Stack gap={8}>
      <Prose>{t("update_confirm.intro")}</Prose>
      {reasons.length > 0 && (
        <ul className="m-0 flex list-disc flex-col gap-4 pl-20 text-14 leading-[1.5] text-text">
          {reasons.map((reason) => (
            <li key={reason}>
              {reason === "adds_kernel_capabilities" ? (
                <KernelCapabilitiesReason
                  capabilities={extras.kernelCapabilities}
                />
              ) : reason === "adds_direct_messages" ? (
                <DirectMessagesReason channels={extras.directMessageChannels} />
              ) : reason === "adds_turn_uploads" ? (
                <TurnUploadsReason
                  declaration={extras.turnUploads}
                  installedRequiresIngestOff={installedRequiresIngestOff}
                />
              ) : reason === "removes_conductor_only" ? (
                <ConductorOnlyRemovedReason
                  tools={extras.conductorOnlyRemoved}
                  agents={extras.agentsGainingTools}
                />
              ) : (
                t(`update_confirm.reason_${reason}`)
              )}
            </li>
          ))}
        </ul>
      )}
    </Stack>
  );
}
