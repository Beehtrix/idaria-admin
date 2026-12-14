"use client";

import { ReactFlowProvider } from "@xyflow/react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { type ConductorTemplate, resolveConductorText } from "@/lib/core/api";

import {
  type CanvasNode,
  EDGE_DEFAULTS,
  type StepNode,
  WorkflowCanvas,
} from "./designer-canvas";
import { hydrateGraph } from "./graph";
import { phaseBandNodes } from "./phase-bands";
import { phaseLayout } from "./phase-layout";
import { readPhases, readStepDisplay } from "./run-model";

const TOKEN = {
  agents: "agent",
  actions: "action",
  groups: "group",
} as const;

function slotLabel(
  template: ConductorTemplate,
  kind: keyof typeof TOKEN,
  value: string,
  locale: string,
): string {
  const prefix = `slot:${TOKEN[kind]}:`;
  if (!value.startsWith(prefix)) return value;
  const key = value.slice(prefix.length);
  const slot = template.slots[kind]?.find((item) => item.key === key);
  return slot ? resolveConductorText(slot.label, locale) : key;
}

/** Read-only graph of a template, with slot labels instead of placeholders. */
export function TemplatePreview({
  template,
  heightClass = "h-300",
}: {
  template: ConductorTemplate;
  heightClass?: string;
}) {
  const locale = useLocale();
  const t = useTranslations("workflows");
  const flow = useMemo(() => {
    const graph = hydrateGraph(template.graph);
    const phases = readPhases(template.graph, locale);
    const phaseOf = (raw: Record<string, unknown>) =>
      readStepDisplay(raw, locale).phase;
    // ADR 0417 — a template with phases shows them as rows and bands.
    const layout =
      phases.length > 0
        ? phaseLayout(
            (graph?.steps ?? []).map((step) => ({
              id: step.id,
              phase: phaseOf(step.data.raw),
            })),
            phases,
            graph?.edges ?? [],
          )
        : null;
    const nodes = (graph?.steps ?? []).map((step): StepNode => ({
      id: step.id,
      type: "step",
      position: layout?.steps.get(step.id) ?? step.position,
      draggable: false,
      data: {
        ...step.data,
        agentId: slotLabel(template, "agents", step.data.agentId, locale),
        actionId: slotLabel(template, "actions", step.data.actionId, locale),
        human: {
          ...step.data.human,
          principalRef: slotLabel(
            template,
            "groups",
            step.data.human.principalRef,
            locale,
          ),
        },
      },
    }));
    const edges = (graph?.edges ?? []).map((edge) => ({
      ...EDGE_DEFAULTS,
      id: edge.id,
      source: edge.source,
      target: edge.target,
      data: { guard: edge.guard, extra: edge.extra },
    }));
    const bands = phaseBandNodes({
      steps: nodes.map((node) => ({
        id: node.id,
        phase: phaseOf(node.data.raw),
        position: node.position,
      })),
      trigger: null,
      phases,
      labels: {
        trigger: { label: t("canvas.band_trigger") },
        unphased: t("canvas.band_unphased"),
      },
    });
    return { nodes: [...bands, ...nodes] as CanvasNode[], edges };
  }, [locale, t, template]);

  return (
    <ReactFlowProvider>
      <WorkflowCanvas
        readOnly
        heightClass={heightClass}
        defaultNodes={flow.nodes}
        defaultEdges={flow.edges}
        fitView
        zoomOnDoubleClick={false}
      />
    </ReactFlowProvider>
  );
}
