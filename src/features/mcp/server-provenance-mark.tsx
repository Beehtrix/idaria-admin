"use client";

import { useTranslations } from "next-intl";

import { Hint } from "@/components/ui";

import type { ServerProvenance } from "./server-provenance";

/** The source mark of a server or an entry, the same words wherever listed. */
export function ProvenanceMark({
  provenance,
  className,
}: {
  provenance: ServerProvenance;
  className?: string;
}) {
  const t = useTranslations("mcp");
  return <Hint className={className}>{t(`provenance.${provenance}`)}</Hint>;
}
