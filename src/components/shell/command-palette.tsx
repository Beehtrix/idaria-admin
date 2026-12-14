"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { Icon, type IconName, Keycap, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { listAdminAgents } from "@/lib/core/agents";
import {
  listConductorWorkflows,
  listRoutines,
  listStorePlugins,
} from "@/lib/core/api";
import { type Resource, useResource } from "@/lib/use-resource";

import { DASHBOARD, HELP_HREF, type NavGroup } from "./nav-model";
import { TopDialog } from "./top-dialog";

type Command = {
  id: string;
  icon: IconName;
  label: string;
  note?: string;
  kind: string;
  href: string;
  /** Extra search terms that are not shown. */
  terms?: string;
};

type Section = {
  key: string;
  title: string;
  commands: Command[];
  loading?: boolean;
  failed?: boolean;
};

function matches(command: Command, needle: string) {
  return `${command.label} ${command.note ?? ""} ${command.terms ?? ""}`
    .toLowerCase()
    .includes(needle);
}

function sourceState<T>(resource: Resource<T>) {
  return {
    loading: resource.loading && resource.data === undefined,
    failed: resource.error !== undefined && resource.data === undefined,
  };
}

function useSections(groups: readonly NavGroup[]): Section[] {
  const t = useTranslations("command");
  const tShell = useTranslations("shell");
  const agents = useResource(() => listAdminAgents(), []);
  const plugins = useResource(() => listStorePlugins(), []);
  const workflows = useResource(() => listConductorWorkflows(), []);
  const routines = useResource(() => listRoutines(), []);
  const kind = t("kind.destination");

  const destinations: Command[] = [
    {
      id: "nav:/",
      icon: DASHBOARD.icon,
      label: tShell("nav.dashboard"),
      kind,
      href: DASHBOARD.href,
    },
    ...groups.flatMap((group) => {
      const groupLabel = tShell(`group.${group.key}`);
      return group.items.map((item) => ({
        id: `nav:${item.href}`,
        icon: group.icon,
        label: item.labelKey
          ? tShell(`nav.${item.labelKey}`)
          : (item.label ?? item.href),
        note: groupLabel,
        kind,
        href: item.href,
      }));
    }),
    {
      id: "nav:/workbench/chat",
      icon: "chat",
      label: tShell("nav.chat"),
      kind,
      href: "/workbench/chat",
    },
    {
      id: `nav:${HELP_HREF}`,
      icon: "help",
      label: tShell("nav.help"),
      kind,
      href: HELP_HREF,
    },
  ];

  const agentCommands: Command[] = (agents.data?.agents ?? []).map((agent) => ({
    id: `agent:${agent.id}`,
    icon: "target",
    label: agent.slug,
    note:
      agent.status === "disabled"
        ? t("note.disabled")
        : (agent.name ?? undefined),
    kind: t("kind.agent"),
    href: `/agents/all/${encodeURIComponent(agent.slug)}`,
    terms: `${agent.name} ${agent.description ?? ""}`,
  }));

  const installed: Command[] = (plugins.data?.items ?? []).map((plugin) => ({
    id: `plugin:${plugin.id}`,
    icon: "puzzle",
    label: plugin.name,
    note:
      plugin.install_state === "available" ? undefined : t("note.installed"),
    kind: t("kind.plugin"),
    href: `/capabilities/plugins/${encodeURIComponent(plugin.id)}`,
    terms: plugin.id,
  }));

  const flows: Command[] = [
    ...(workflows.data?.workflows ?? []).map((workflow): Command => ({
      id: `workflow:${workflow.id}`,
      icon: "branch",
      label: workflow.slug,
      note: workflow.status === "disabled" ? t("note.disabled") : undefined,
      kind: t("kind.workflow"),
      href: `/flows/workflows/${encodeURIComponent(workflow.id)}`,
      terms: workflow.name,
    })),
    ...(routines.data?.routines ?? []).map((routine): Command => ({
      id: `routine:${routine.id}`,
      icon: "clock",
      label: routine.name,
      note: routine.status === "paused" ? t("note.paused") : undefined,
      kind: t("kind.routine"),
      href: "/flows/routines",
    })),
  ];

  const actions: Command[] = [
    {
      id: "action:create-agent",
      icon: "plus",
      label: t("action.create_agent"),
      kind: t("kind.action"),
      href: "/agents/all",
    },
    {
      id: "action:test-routing",
      icon: "route",
      label: t("action.test_routing"),
      kind: t("kind.action"),
      href: "/agents/channels",
    },
  ];

  const workflowState = sourceState(workflows);
  const routineState = sourceState(routines);

  return [
    {
      key: "destinations",
      title: t("section.destinations"),
      commands: destinations,
    },
    {
      key: "agents",
      title: t("section.agents"),
      commands: agentCommands,
      ...sourceState(agents),
    },
    {
      key: "plugins",
      title: t("section.plugins"),
      commands: installed,
      ...sourceState(plugins),
    },
    {
      key: "flows",
      title: t("section.flows"),
      commands: flows,
      loading: workflowState.loading || routineState.loading,
      failed: workflowState.failed || routineState.failed,
    },
    { key: "actions", title: t("section.actions"), commands: actions },
  ];
}

function BeamMark() {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      width="36"
      height="10"
      viewBox="0 0 36 10"
      className="block shrink-0"
    >
      <defs>
        <linearGradient
          id={id}
          x1="0"
          y1="0"
          x2="32"
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="var(--ink)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--ink)" />
        </linearGradient>
      </defs>
      <rect x="0" y="4.4" width="32" height="1.2" fill={`url(#${id})`} />
      <circle cx="32" cy="5" r="2.6" fill="var(--ink)" />
    </svg>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <p className="mx-12 mt-10 mb-4 text-12 font-medium text-meta">{children}</p>
  );
}

function PaletteBody({
  groups,
  onClose,
}: {
  groups: readonly NavGroup[];
  onClose: () => void;
}) {
  const t = useTranslations("command");
  const router = useRouter();
  const sections = useSections(groups);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          commands: section.commands.filter((command) =>
            matches(command, needle),
          ),
        }))
        .filter(
          (section) =>
            section.commands.length > 0 || section.loading || section.failed,
        ),
    [sections, needle],
  );
  const flat = useMemo(
    () => visible.flatMap((section) => section.commands),
    [visible],
  );
  const index = Math.min(selected, Math.max(flat.length - 1, 0));
  const current = flat[index];

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [index, flat]);

  const open = (command: Command, newTab: boolean) => {
    if (newTab) {
      window.open(command.href, "_blank", "noopener");
    } else {
      router.push(command.href);
    }
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelected((index + step + flat.length) % flat.length);
    }
    if (event.key === "Enter" && current) {
      event.preventDefault();
      open(current, event.metaKey || event.ctrlKey);
    }
  };

  return (
    <div className="box-content h-fit w-620 max-w-full overflow-hidden rounded-panel border border-line-strong bg-lit shadow-lit">
      <div className="box-content flex h-56 items-center gap-10 border-b border-b-line px-16 py-0">
        <BeamMark />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={
            current ? `${listId}-${current.id}` : undefined
          }
          aria-label={t("label.search")}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
          className="h-52 min-w-0 flex-1 border-0 bg-transparent text-17 text-ink outline-none"
        />
        <Keycap>esc</Keycap>
      </div>
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={t("label.results")}
        className="max-h-[56dvh] overflow-y-auto p-6"
      >
        {visible.map((section) => (
          <div key={section.key} role="presentation">
            <SectionTitle>{section.title}</SectionTitle>
            {section.commands.map((command) => {
              const active = command === current;
              return (
                <div
                  key={command.id}
                  id={`${listId}-${command.id}`}
                  role="option"
                  aria-selected={active}
                  onMouseMove={() => setSelected(flat.indexOf(command))}
                  onClick={(event) =>
                    open(command, event.metaKey || event.ctrlKey)
                  }
                  className={cn(
                    "box-content flex h-44 cursor-pointer items-center gap-12 rounded-menu px-12 py-0",
                    active ? "bg-surface" : "bg-transparent",
                  )}
                >
                  <Icon
                    name={command.icon}
                    size={15}
                    className={active ? "text-ink" : "text-meta"}
                  />
                  <div className="flex min-w-0 flex-1 items-baseline gap-10">
                    <span
                      className={cn(
                        "overflow-hidden text-14 text-ellipsis whitespace-nowrap",
                        active ? "text-ink" : "text-text",
                      )}
                    >
                      {command.label}
                    </span>
                    {command.note && (
                      <span className="overflow-hidden text-12 text-ellipsis whitespace-nowrap text-meta">
                        {command.note}
                      </span>
                    )}
                  </div>
                  <span className="text-12 text-meta">{command.kind}</span>
                </div>
              );
            })}
            {section.loading && (
              <div className="px-12 py-8">
                <Skeleton width="60%" />
              </div>
            )}
            {section.failed && (
              <p className="mx-12 my-6 text-12 text-meta">
                {t("source_unavailable")}
              </p>
            )}
          </div>
        ))}
        {flat.length === 0 && !visible.some((section) => section.loading) && (
          <p className="mx-12 my-14 text-14 text-text">
            {t("empty", { query: query.trim() })}
          </p>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {t("result_count", { count: flat.length })}
      </p>
      <div className="flex flex-wrap gap-16 border-t border-t-line px-16 py-10 text-12 text-meta">
        <span>{t("hint.open")}</span>
        <span>{t("hint.select")}</span>
        <span>{t("hint.new_tab")}</span>
      </div>
    </div>
  );
}

/** ⌘K: jumps to every destination, and to objects by name. */
export function CommandPalette({
  open,
  onClose,
  groups,
}: {
  open: boolean;
  onClose: () => void;
  groups: readonly NavGroup[];
}) {
  const t = useTranslations("command");
  return (
    <TopDialog
      open={open}
      onClose={onClose}
      label={t("title")}
      exitMs={130}
      className="items-start justify-center px-24 py-96"
    >
      <PaletteBody groups={groups} onClose={onClose} />
    </TopDialog>
  );
}
