"use client";

import { useTranslations } from "next-intl";
import {
  type DragEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Button,
  Checkbox,
  ErrorBlock,
  Hint,
  Icon,
  Mono,
  Pane,
  Row,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  type AdminAgentPluginDto,
  type PluginCatalogEntryDto,
  replaceAgentPlugins,
} from "@/lib/core/agents";
import { listStorePlugins } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { ConnectSystemModal } from "../connect-system/connect-system-modal";
import { useBroadReachConfirm } from "../shared/broad-reach";
import { useErrorText } from "../shared/use-error-text";
import { countOverrides, PluginConfigModal } from "./plugin-config-modal";
import { pluginDependencies, type PluginDependency } from "./plugin-dependency";
import { PluginDependencyLines } from "./plugin-dependency-lines";
import { UploadIngestOffer } from "./upload-ingest-offer";

type Selected = { enabled: boolean; config: Record<string, unknown> };
type Ordered = { id: string; depth: 0 | 1 };
type Side = "available" | "assigned";

const MOVE_MS = 320;

/**
 * Glides rows to their new place after a move. React remounts a row that
 * changes columns, so rows are matched by `data-plugin-row`, not by element.
 */
function useRowMotion() {
  const rootRef = useRef<HTMLDivElement>(null);
  const before = useRef<Map<string, DOMRect> | null>(null);

  const rows = () =>
    rootRef.current?.querySelectorAll<HTMLElement>("[data-plugin-row]") ?? [];

  const capture = () => {
    before.current = new Map(
      Array.from(rows(), (row) => [
        row.dataset.pluginRow ?? "",
        row.getBoundingClientRect(),
      ]),
    );
  };

  useLayoutEffect(() => {
    const previous = before.current;
    if (!previous) return;
    before.current = null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    rows().forEach((row) => {
      const from = previous.get(row.dataset.pluginRow ?? "");
      if (!from) return;
      const to = row.getBoundingClientRect();
      const x = from.left - to.left;
      const y = from.top - to.top;
      if (x === 0 && y === 0) return;
      row.animate(
        [
          { transform: `translate(${x}px, ${y}px)`, zIndex: 1 },
          { transform: "translate(0, 0)", zIndex: 1 },
        ],
        { duration: MOVE_MS, easing: "cubic-bezier(.22,1,.36,1)" },
      );
    });
  });

  return { rootRef, capture };
}

/** Children below their first parent in the same column, two levels only. */
function groupByDependency(
  ids: readonly string[],
  catalog: ReadonlyMap<string, PluginCatalogEntryDto>,
): Ordered[] {
  const column = new Set(ids);
  const children = new Map<string, string[]>();
  const roots: string[] = [];

  for (const id of ids) {
    const deps = catalog.get(id)?.depends_on ?? [];
    const parent = deps.find((dep) => column.has(dep));
    if (parent && parent !== id) {
      children.set(parent, [...(children.get(parent) ?? []), id]);
    } else {
      roots.push(id);
    }
  }

  return roots.flatMap((root) => [
    { id: root, depth: 0 as const },
    ...(children.get(root) ?? []).map((id) => ({ id, depth: 1 as const })),
  ]);
}

function PluginRow({
  row,
  entry,
  dependencies,
  assigned,
  selected,
  disabled,
  dragging,
  onDragChange,
  onMove,
  onToggle,
  onConfigure,
  onConnect,
}: {
  row: Ordered;
  dependencies: readonly PluginDependency[];
  onConnect: (id: string) => void;
  entry: PluginCatalogEntryDto;
  assigned: boolean;
  selected?: Selected;
  disabled: boolean;
  dragging: boolean;
  onDragChange: (dragging: boolean) => void;
  onMove: () => void;
  onToggle: (enabled: boolean) => void;
  onConfigure: () => void;
}) {
  const t = useTranslations("agents");
  const overrides = selected
    ? countOverrides(entry.setup_fields, selected.config)
    : 0;

  return (
    <li
      data-plugin-row={entry.id}
      draggable={!disabled}
      onDragStart={(event: DragEvent<HTMLLIElement>) => {
        event.dataTransfer.setData("text/plain", entry.id);
        event.dataTransfer.effectAllowed = "move";
        onDragChange(true);
      }}
      onDragEnd={() => onDragChange(false)}
      className={cn(
        "relative flex flex-col gap-4 rounded-control border border-line bg-surface px-12 py-10 transition-opacity duration-150 ease-light",
        !disabled && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-[.4]",
        row.depth === 1 && "ml-20",
      )}
    >
      <div className="flex min-w-0 items-center gap-10">
        {!disabled && (
          <Icon name="dots" size={14} className="shrink-0 rotate-90 text-dim" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-14 font-medium text-ink">{entry.name}</span>
          <Mono size={12} color="meta">
            {entry.id}
          </Mono>
        </div>
        {assigned && selected && (
          <Checkbox
            checked={selected.enabled}
            disabled={disabled}
            label={t("overview.enabled_short")}
            onChange={(event) => onToggle(event.target.checked)}
          />
        )}
        <Button size={32} disabled={disabled} onClick={onMove}>
          {assigned ? t("overview.detach") : t("plugin.attach")}
        </Button>
      </div>
      <span className="flex flex-wrap items-center gap-x-10 gap-y-2 text-12 text-meta">
        <span>{entry.kind}</span>
        {!entry.multi_instance && (
          <span title={entry.multi_instance_justification}>
            {t("plugin.single_instance")}
          </span>
        )}
        {entry.privacy_class === "strict" && (
          <span>{t("overview.privacy_strict_badge")}</span>
        )}
        {entry.memory_reads.length > 0 && (
          <span title={t("overview.memory_read_tooltip")}>
            {t("plugin.memory_reads", {
              scopes: entry.memory_reads.join(", "),
            })}
          </span>
        )}
        {entry.memory_writes.length > 0 && (
          <span title={t("overview.memory_write_tooltip")}>
            {t("plugin.memory_writes", {
              scopes: entry.memory_writes.join(", "),
            })}
          </span>
        )}
        {entry.network_outbound.length > 0 && (
          <span>
            {t("overview.network_label")} {entry.network_outbound.join(", ")}
          </span>
        )}
        <PluginDependencyLines
          dependencies={dependencies}
          disabled={disabled}
          onConnect={onConnect}
        />
        {assigned && entry.setup_fields.length > 0 && (
          <TextLink onClick={onConfigure} disabled={disabled}>
            {overrides > 0
              ? t("plugin.config_overrides", { count: overrides })
              : t("plugin.config")}
          </TextLink>
        )}
      </span>
    </li>
  );
}

function Column({
  title,
  empty,
  rows,
  target,
  dropHint,
  onDrop,
  children,
}: {
  title: string;
  empty: string;
  rows: number;
  /** A row from the other column is being dragged. */
  target: boolean;
  dropHint: string;
  onDrop: (id: string) => void;
  children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cn(
        "-m-8 flex min-w-0 flex-col gap-8 rounded-control border border-dashed border-transparent p-8 transition-colors duration-150 ease-light",
        target && "border-line-strong",
        target && over && "border-ink bg-lit",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        if (target) setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const id = event.dataTransfer.getData("text/plain");
        if (id) onDrop(id);
      }}
    >
      <span className="flex items-baseline justify-between gap-8 text-13 font-medium text-meta">
        {title}
        {target && <span className="font-normal text-text">{dropHint}</span>}
      </span>
      {rows === 0 ? (
        <div className="rounded-control border border-line px-12 py-14">
          <Hint>{empty}</Hint>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-8 p-0">{children}</ul>
      )}
    </div>
  );
}

/** Local until saved; saving replaces the whole set. Order is not stored. */
export function PluginAssignment({
  slug,
  agentName,
  plugins,
  catalog,
  locked,
  onSaved,
}: {
  slug: string;
  /** Names the agent in the broad-reach confirmation; the slug otherwise. */
  agentName?: string;
  plugins: readonly AdminAgentPluginDto[];
  catalog: readonly PluginCatalogEntryDto[];
  locked: boolean;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  const errorText = useErrorText();
  const broadReach = useBroadReachConfirm();
  const initial = useMemo(
    () =>
      new Map<string, Selected>(
        plugins.map((plugin) => [
          plugin.id,
          { enabled: plugin.enabled, config: plugin.config },
        ]),
      ),
    [plugins],
  );
  const [selected, setSelected] = useState(initial);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [drag, setDrag] = useState<{ id: string; from: Side } | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const { rootRef, capture } = useRowMotion();
  // Readiness comes from the store; without it a parent the instance has is
  // shown as installed, without a connection state.
  const store = useResource(() => listStorePlugins(), []);
  const storeById = useMemo(
    () =>
      store.data
        ? new Map(store.data.items.map((item) => [item.id, item]))
        : null,
    [store.data],
  );

  const byId = useMemo(
    () => new Map(catalog.map((entry) => [entry.id, entry])),
    [catalog],
  );
  const sorted = useMemo(
    () => [...catalog].sort((a, b) => a.name.localeCompare(b.name)),
    [catalog],
  );
  const available = groupByDependency(
    sorted.filter((entry) => !selected.has(entry.id)).map((entry) => entry.id),
    byId,
  );
  const assigned = groupByDependency(
    sorted.filter((entry) => selected.has(entry.id)).map((entry) => entry.id),
    byId,
  );
  const dependenciesOf = (entry: PluginCatalogEntryDto) =>
    pluginDependencies(entry.depends_on, byId, storeById);
  const orphans = [...selected.keys()].filter((id) => !byId.has(id));
  // ADR-0433 — assigned, enabled plugins that read files only while the
  // agent's model does not.
  const needIngestOff = [...selected]
    .filter(
      ([id, entry]) =>
        entry.enabled &&
        storeById?.get(id)?.permissions_summary.turn_uploads
          ?.requires_upload_ingest_off === true,
    )
    .map(([id]) => byId.get(id)?.name ?? id);
  const disabled = busy || locked;

  const payload = useMemo(() => {
    const out: Array<{
      id: string;
      enabled: boolean;
      config: Record<string, unknown>;
    }> = [];
    for (const [id, entry] of selected) {
      if (!byId.has(id) && !kept.has(id)) continue;
      out.push({
        id,
        enabled: entry.enabled,
        config: entry.config,
      });
    }
    return out;
  }, [selected, byId, kept]);

  const dirty = useMemo(() => {
    const key = (rows: readonly AdminAgentPluginDto[]) =>
      JSON.stringify(
        [...rows]
          .sort((x, y) => x.id.localeCompare(y.id))
          .map((row) => [row.id, row.enabled, row.config]),
      );
    return key(payload) !== key(plugins);
  }, [payload, plugins]);

  // Only the plugin itself: what it depends on works for the instance, and
  // an agent gets no more tools than it was given (ADR-0016).
  function attach(id: string) {
    capture();
    setSelected((current) =>
      current.has(id) || !byId.has(id)
        ? current
        : new Map(current).set(id, { enabled: true, config: {} }),
    );
  }

  function update(id: string, change: (entry: Selected) => Selected) {
    setSelected((current) => {
      const entry = current.get(id);
      if (!entry) return current;
      return new Map(current).set(id, change(entry));
    });
  }

  function detach(id: string) {
    capture();
    setSelected((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError(undefined);
    // #2054: a set that gives the agent every connected system is confirmed.
    await broadReach
      .guard(agentName ?? slug, (confirm) =>
        replaceAgentPlugins(slug, payload, { confirmBroadReach: confirm }),
      )
      .then((saved) => (saved === undefined ? undefined : onSaved()))
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  const openEntry = open ? byId.get(open) : undefined;
  const openSelected = open ? selected.get(open) : undefined;

  return (
    <Pane
      title={t("plugin.assignment_title")}
      description={t("plugin.counts", {
        assigned: assigned.length + orphans.length,
        available: available.length,
      })}
      pad={20}
      gap={16}
    >
      {broadReach.dialog}
      {connecting && (
        <ConnectSystemModal
          pluginId={connecting}
          onChanged={() => void store.reload()}
          onClose={() => setConnecting(null)}
        />
      )}
      <Stack gap={16}>
        {catalog.length === 0 && orphans.length === 0 ? (
          <Hint>{t("overview.catalog_empty")}</Hint>
        ) : (
          <div
            ref={rootRef}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-20"
          >
            <Column
              title={t("plugin.available")}
              empty={t("plugin.available_empty")}
              rows={available.length}
              target={drag?.from === "assigned"}
              dropHint={t("plugin.drop_detach")}
              onDrop={(id) => {
                if (selected.has(id) && !disabled) detach(id);
              }}
            >
              {available.map((row) => {
                const entry = byId.get(row.id);
                return entry ? (
                  <PluginRow
                    key={row.id}
                    row={row}
                    entry={entry}
                    dependencies={dependenciesOf(entry)}
                    onConnect={setConnecting}
                    assigned={false}
                    disabled={disabled}
                    dragging={drag?.id === row.id}
                    onDragChange={(active) =>
                      setDrag(active ? { id: row.id, from: "available" } : null)
                    }
                    onMove={() => attach(row.id)}
                    onToggle={() => undefined}
                    onConfigure={() => undefined}
                  />
                ) : null;
              })}
            </Column>
            <Column
              title={t("plugin.assigned")}
              empty={t("plugin.assigned_empty")}
              rows={assigned.length}
              target={drag?.from === "available"}
              dropHint={t("plugin.drop_attach")}
              onDrop={(id) => {
                if (!disabled) attach(id);
              }}
            >
              {assigned.map((row) => {
                const entry = byId.get(row.id);
                const current = selected.get(row.id);
                return entry ? (
                  <PluginRow
                    key={row.id}
                    row={row}
                    entry={entry}
                    dependencies={dependenciesOf(entry)}
                    onConnect={setConnecting}
                    assigned
                    selected={current}
                    disabled={disabled}
                    dragging={drag?.id === row.id}
                    onDragChange={(active) =>
                      setDrag(active ? { id: row.id, from: "assigned" } : null)
                    }
                    onMove={() => detach(row.id)}
                    onToggle={(enabled) =>
                      update(row.id, (item) => ({ ...item, enabled }))
                    }
                    onConfigure={() => setOpen(row.id)}
                  />
                ) : null;
              })}
            </Column>
          </div>
        )}
        <UploadIngestOffer slug={slug} plugins={needIngestOff} />
        {orphans.length > 0 && (
          <Stack gap={8}>
            <Row justify="between">
              <span className="text-13 font-medium text-meta">
                {t("overview.orphan_plugins_heading")}
              </span>
              <TextLink
                disabled={disabled}
                onClick={() => {
                  orphans.forEach(detach);
                  setKept(new Set());
                }}
              >
                {t("overview.orphan_detach_all")}
              </TextLink>
            </Row>
            <Hint>{t("overview.orphan_explain")}</Hint>
            {orphans.map((id) => (
              <Row key={id}>
                <Mono size={13} color="text">
                  {id}
                </Mono>
                <Checkbox
                  checked={kept.has(id)}
                  disabled={disabled}
                  label={t("overview.orphan_keep")}
                  onChange={(event) =>
                    setKept((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(id);
                      else next.delete(id);
                      return next;
                    })
                  }
                />
                <TextLink disabled={disabled} onClick={() => detach(id)}>
                  {t("overview.detach")}
                </TextLink>
              </Row>
            ))}
          </Stack>
        )}
        {error !== undefined && (
          <ErrorBlock error={error} what={errorText(error)} />
        )}
        <Row>
          <Button
            size={32}
            variant="primary"
            disabled={!dirty || locked}
            loading={busy}
            onClick={() => void save()}
          >
            {t("plugin.save")}
          </Button>
          {dirty && <Status tone="warn">{t("plugin.unsaved")}</Status>}
          <Hint>{t("plugin.order_hint")}</Hint>
        </Row>
      </Stack>
      {openEntry && openSelected && (
        <PluginConfigModal
          entry={openEntry}
          values={openSelected.config}
          disabled={disabled}
          onChange={(key, value) =>
            update(openEntry.id, (item) => ({
              ...item,
              config: { ...item.config, [key]: value },
            }))
          }
          onReset={(key) =>
            update(openEntry.id, (item) => {
              const config = { ...item.config };
              delete config[key];
              return { ...item, config };
            })
          }
          onResetAll={() =>
            update(openEntry.id, (item) => ({ ...item, config: {} }))
          }
          onClose={() => setOpen(null)}
        />
      )}
    </Pane>
  );
}
