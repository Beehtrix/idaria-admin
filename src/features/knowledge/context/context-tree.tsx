"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Hint, Icon, Stack } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  listMemoryMemberGroups,
  type MemoryContextAxis,
  type MemoryMemberOwner,
} from "@/lib/core/api";

import { listContextDirectory } from "../knowledge-api";
import {
  axisRoot,
  basename,
  CONTEXT_AXES,
  type ContextRef,
} from "./context-paths";

type AxisKeys = Partial<Record<MemoryContextAxis, string[]>>;

type AgentDetail = {
  axes: AxisKeys;
  members: Record<string, MemoryMemberOwner[]>;
};

function directories(
  entries: { virtualPath: string; isDirectory: boolean }[],
  parent: string,
) {
  return entries
    .filter((entry) => entry.isDirectory && entry.virtualPath !== parent)
    .map((entry) => basename(entry.virtualPath))
    .sort((a, b) => a.localeCompare(b));
}

async function loadAgentDetail(slug: string): Promise<AgentDetail> {
  const perAxis = await Promise.all(
    CONTEXT_AXES.map(async (axis) => {
      const root = axisRoot(slug, axis);
      const names = await listContextDirectory(root)
        .then((res) => directories(res.entries, root))
        .catch(() => [] as string[]);
      return [axis, names] as const;
    }),
  );
  // Team, channel and chat trees are named by their key: the kernel has no
  // display-name route for them (`listMemoryContextLabels` targets
  // `/v1/admin/agents/:slug/memory/contexts`, which no kernel version
  // mounts). Only a members tier is named, after its people.
  const members = await listMemoryMemberGroups(slug)
    .then((res) =>
      Object.fromEntries(res.groups.map((group) => [group.key, group.owners])),
    )
    .catch(() => ({}) as Record<string, MemoryMemberOwner[]>);
  return { axes: Object.fromEntries(perAxis), members };
}

const ROW =
  "flex w-full cursor-pointer items-center gap-8 rounded-menu border-0 bg-transparent py-6 pr-10 text-left text-13 text-text hover:bg-surface";

function ownersLabel(
  owners: MemoryMemberOwner[] | undefined,
  unknown: string,
): string | null {
  if (!owners || owners.length === 0) return null;
  return owners
    .map((owner) => owner.displayName ?? owner.email ?? unknown)
    .join(", ");
}

export type ContextTreeProps = {
  agents: readonly string[];
  active: ContextRef | null;
  onSelect: (ref: ContextRef) => void;
};

export function ContextTree({ agents, active, onSelect }: ContextTreeProps) {
  const t = useTranslations("memory_context");
  const [expanded, setExpanded] = useState<string | null>(agents[0] ?? null);
  const [openAxis, setOpenAxis] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, AgentDetail>>({});

  useEffect(() => {
    if (!expanded || details[expanded]) return;
    let current = true;
    void loadAgentDetail(expanded)
      .then((detail) => {
        if (current) {
          setDetails((previous) => ({ ...previous, [expanded]: detail }));
        }
        return detail;
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [expanded, details]);

  return (
    <Stack gap={2}>
      {agents.map((slug) => {
        const open = expanded === slug;
        const detail = details[slug];
        return (
          <div key={slug} className="flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={open}
              className={cn(ROW, "pl-8 font-medium text-ink")}
              onClick={() => setExpanded(open ? null : slug)}
            >
              <Icon
                name={open ? "chevron-down" : "chevron-right"}
                size={12}
                className="text-dim"
              />
              <span className="min-w-0 flex-1 truncate font-mono">{slug}</span>
            </button>
            {open && !detail && (
              <div className="pl-28">
                <Hint>{t("tree.loading")}</Hint>
              </div>
            )}
            {open &&
              detail &&
              CONTEXT_AXES.map((axis) => {
                const keys = detail.axes[axis] ?? [];
                const axisId = `${slug}/${axis}`;
                const axisOpen =
                  openAxis === axisId ||
                  (active?.agentSlug === slug && active.axis === axis);
                return (
                  <div key={axis} className="flex flex-col gap-2">
                    <button
                      type="button"
                      aria-expanded={axisOpen}
                      disabled={keys.length === 0}
                      className={cn(
                        ROW,
                        "pl-24 disabled:cursor-default disabled:text-dim disabled:hover:bg-transparent",
                      )}
                      onClick={() => setOpenAxis(axisOpen ? null : axisId)}
                    >
                      <Icon
                        name={axisOpen ? "chevron-down" : "chevron-right"}
                        size={12}
                        className="text-dim"
                      />
                      <span className="flex-1">{t(`axis.${axis}`)}</span>
                      <span className="text-12 text-meta tabular-nums">
                        {keys.length}
                      </span>
                    </button>
                    {axisOpen &&
                      keys.map((ctxKey) => {
                        const selected =
                          active?.agentSlug === slug &&
                          active.axis === axis &&
                          active.ctxKey === ctxKey;
                        const label =
                          axis === "members"
                            ? ownersLabel(
                                detail.members[ctxKey],
                                t("tree.unknown_person"),
                              )
                            : null;
                        return (
                          <button
                            key={ctxKey}
                            type="button"
                            aria-current={selected ? "true" : undefined}
                            title={ctxKey}
                            className={cn(
                              ROW,
                              "pl-44",
                              selected && "bg-surface text-ink",
                            )}
                            onClick={() =>
                              onSelect({ agentSlug: slug, axis, ctxKey })
                            }
                          >
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate",
                                !label && "font-mono text-12",
                              )}
                            >
                              {label ?? ctxKey}
                            </span>
                          </button>
                        );
                      })}
                    {axisOpen && axis === "members" && (
                      <div className="pl-44">
                        <Hint>{t("tree.members_hint")}</Hint>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        );
      })}
    </Stack>
  );
}
