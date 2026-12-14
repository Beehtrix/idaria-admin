"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/cn";

import type { NodeFamily } from "./graph-style";

const SWATCH: Record<NodeFamily, string> = {
  chat: "border-meta bg-surface",
  knowledge: "border-meta bg-lit",
  entity: "border-dashed border-meta bg-transparent",
  plan: "border-ink bg-surface",
  issue: "border-2 border-status-danger bg-surface",
};

/** The families on the canvas right now; each card names its own kind. */
export function GraphLegend({ families }: { families: readonly NodeFamily[] }) {
  const t = useTranslations("graph");
  if (families.length === 0) return null;
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-x-14 gap-y-4 rounded-control border border-line bg-lit px-10 py-6">
      {families.map((family) => (
        <span
          key={family}
          className="flex items-center gap-6 text-12 text-meta"
        >
          <span
            aria-hidden="true"
            className={cn("h-10 w-16 rounded-small border", SWATCH[family])}
          />
          {t(`family.${family}`)}
        </span>
      ))}
    </div>
  );
}
