"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, Hint, Modal, Stack, Tabs, TextLink } from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";

import { AvailabilityTab } from "../detail/availability-tab";
import { ConsultationPane } from "../detail/consultation-pane";
import { AgentReachSummary } from "../shared/agent-reach";
import { CanvasPermissionTemplatePane } from "./canvas-permission-template-pane";

export type PermissionsTab = "availability" | "consultation" | "systems";

const TABS: readonly PermissionsTab[] = [
  "availability",
  "consultation",
  "systems",
];

/** The agent's own page; the full settings stay there. */
export const agentPage = (slug: string, tab?: string) =>
  `/agents/all/${encodeURIComponent(slug)}${tab ? `?tab=${tab}` : ""}`;

/**
 * What an agent may do and for whom, in one place: who may use it in which
 * channels (availability), whom it may ask and who may ask it (consultation,
 * with the disclosure per grant), and which systems it reads or writes. The
 * layers stay apart, as in the kernel; each edits with the same editor as on
 * the agent's page, so a rule there holds here too.
 */
export function CanvasPermissionsModal({
  agent,
  initialTab = "availability",
  errorText,
  onSaved,
  onClose,
}: {
  agent: AdminAgentDto;
  initialTab?: PermissionsTab;
  errorText: (cause: unknown) => string;
  /** After a write: the canvas reads everything again. */
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("agent_org");
  const [tab, setTab] = useState<PermissionsTab>(initialTab);
  // A template rewrites what the panes below read: they load afresh.
  const [generation, setGeneration] = useState(0);
  const systems = agent.reach?.systems ?? [];
  // #2423 — kernel capabilities next to the systems; absent on an older middleware.
  const capabilities = agent.reach?.kernel_capabilities ?? [];
  const baseOnly = agent.reach?.instance_default === true;

  return (
    <Modal
      open
      width={1120}
      onClose={onClose}
      title={t("permissions.title", { agent: agent.name })}
      description={t("permissions.description")}
      footer={
        <>
          <TextLink href={agentPage(agent.slug)} icon="arrow-right">
            {t("permissions.all_settings")}
          </TextLink>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            {t("permissions.close")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <CanvasPermissionTemplatePane
          agent={agent}
          errorText={errorText}
          onApplied={async () => {
            await onSaved();
            setGeneration((value) => value + 1);
          }}
        />
        <Tabs
          items={TABS.map((value) => ({
            value,
            label: t(`permissions.tab.${value}`),
          }))}
          value={tab}
          onChange={setTab}
        />
        {tab === "availability" && (
          <AvailabilityTab
            slug={agent.slug}
            availability={agent.availability}
            reloadAgent={onSaved}
          />
        )}
        {tab === "consultation" && (
          <ConsultationPane key={generation} slug={agent.slug} />
        )}
        {tab === "systems" && (
          <Stack gap={8}>
            {baseOnly ? (
              // ADR-0366 — base modules only; what it has stored is named as not in effect.
              <AgentReachSummary reach={agent.reach} />
            ) : systems.length === 0 && capabilities.length === 0 ? (
              <Hint>{t("permissions.systems_none")}</Hint>
            ) : (
              <ul className="flex flex-col">
                {systems.map((system) => (
                  <li
                    key={system.key}
                    className="flex h-36 items-center gap-12 border-b border-line text-13"
                  >
                    <span className="flex-1 text-text">{system.name}</span>
                    <span className="text-12 text-meta">
                      {t(
                        system.write
                          ? "permissions.writes"
                          : system.read
                            ? "permissions.reads"
                            : "permissions.no_access",
                      )}
                    </span>
                    <span className="font-mono text-11 text-meta">
                      {system.ref}
                    </span>
                  </li>
                ))}
                {capabilities.map((capability) => (
                  <li
                    key={capability.id}
                    className="flex h-36 items-center gap-12 border-b border-line text-13"
                  >
                    <span className="flex-1 text-text">{capability.name}</span>
                    <span className="text-12 text-meta">
                      {t("permissions.kernel_capability")}
                    </span>
                    <span className="font-mono text-11 text-meta">
                      {capability.id}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {!baseOnly && <Hint>{t("permissions.systems_hint")}</Hint>}
            <TextLink
              href={agentPage(agent.slug, "plugins")}
              icon="arrow-right"
            >
              {t("permissions.systems_open")}
            </TextLink>
          </Stack>
        )}
      </Stack>
    </Modal>
  );
}
