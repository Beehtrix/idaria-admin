"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  InlineNotice,
  Pane,
  Prose,
  Row,
  Skeleton,
  Stack,
  Status,
  Switch,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import {
  ApiError,
  getPluginGrants,
  type PluginGrantsView,
  setPluginGrants,
} from "@/lib/core/api";
import { serverErrorMessage } from "@/lib/core/api-error-message";

import { grantsHalf, refreshDecision } from "./consent-refresh";
import { ReachConfirmDialog } from "./direct-messages-confirm";
import {
  directMessagesOf,
  type PolicyDraft,
  type ReachConfirmation,
  showsDirectMessages,
} from "./direct-messages-policy";
import { DirectMessagesSection } from "./direct-messages-section";
import { DirectSendsList } from "./direct-sends-list";
import { GrantState, OptionalRequires } from "./grant-step";
import {
  grantsPayload,
  type GrantsSelection,
  grantsSelectionOf,
  isEmptyGrantsPayload,
  isGrantsRevisionConflict,
  isRevisionReadable,
  saveGate,
  toggled,
  withExpectedRevision,
} from "./grants-selection";
import { kernelCapabilityGrants } from "./kernel-capability-grants";
import { useKernelCapabilityText } from "./kernel-capability-text";
import { mcpDependencyRows } from "./mcp-dependencies";
import { McpGrantsSection } from "./mcp-dependencies-view";
import {
  existingDataOf,
  type ExistingDataSummary,
  withAdoption,
} from "./plugin-data/existing-data";
import {
  ExistingDataNotice,
  GrantSaveError,
} from "./plugin-data/existing-data-notice";
import {
  networkHostsOf,
  showsTlsTrust,
  storedTlsTrustOf,
  type TlsTrustEntry,
} from "./tls-trust";
import { TlsTrustSection } from "./tls-trust-section";

/** Kernel refusals whose message names the exact problem (ADR-0395,
 *  ADR-0420). */
const DETAILED_CODES = new Set([
  "runtime.invalid_tls_trust",
  "runtime.tls_trust_host_not_allowed",
  "runtime.invalid_direct_messages",
  "runtime.direct_messages_unknown_agent",
  "runtime.direct_messages_unknown_person",
  "runtime.direct_messages_channel_not_declared",
  "runtime.direct_messages_not_declared",
  "runtime.direct_messages_unavailable",
]);

function refusalDetail(error: unknown): string | null {
  if (!(error instanceof ApiError) || !DETAILED_CODES.has(error.code ?? "")) {
    return null;
  }
  return serverErrorMessage(error);
}

/** ADR-0407: a kernel capability row, named by the kernel, id in mono. */
function CapabilityLabel({ view, id }: { view: PluginGrantsView; id: string }) {
  const t = useTranslations("plugins");
  const detail = useKernelCapabilityText()(view, id);
  return (
    <>
      {t("grant.kernel_capability_row", { name: detail.name })}{" "}
      <Code>{id}</Code>
      {detail.tools.length > 0 && (
        <span className="block font-mono text-12 font-normal text-meta">
          {detail.tools.join(", ")}
        </span>
      )}
      <span className="block max-w-[72ch] text-12 font-normal text-meta">
        {detail.body}
      </span>
    </>
  );
}

/** Declared versus granted. Starts from what is actually granted. */
export function GrantsPane({
  pluginId,
  refresh = 0,
  onChanged,
}: {
  pluginId: string;
  /** Changes when the access-scope bindings were saved (ADR 0424). */
  refresh?: number;
  onChanged: () => void;
}) {
  const t = useTranslations("plugins");
  const [view, setView] = useState<PluginGrantsView | null>(null);
  const [selection, setSelection] = useState<GrantsSelection>({
    paths: [],
    tls: [],
    capabilities: [],
    capabilitiesTouched: false,
    directMessages: null,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  /** idaria-admin#51 — the save was refused because the view was stale. */
  const [conflict, setConflict] = useState(false);
  /** #2574 — the kernel's summary after a 409 `runtime.sql_existing_data`. */
  const [existing, setExisting] = useState<ExistingDataSummary | null>(null);
  const [adopt, setAdopt] = useState(false);
  /** ADR-0420 — the save lets the plugin reach more of the directory. */
  const [confirmReach, setConfirmReach] = useState<ReachConfirmation | null>(
    null,
  );

  /** ADR 0424 — the access section saved and the re-read failed. */
  const [refreshFailed, setRefreshFailed] = useState(false);
  // The view as last applied, for the refresh decision; set with the state,
  // not after the next render.
  const viewRef = useRef<PluginGrantsView | null>(null);
  const dirtyRef = useRef(false);
  // Every read and every applied write takes a number; a read whose number
  // is no longer the latest when it answers is dropped, so an older read
  // never replaces a newer state.
  const seqRef = useRef(0);

  const showView = useCallback((next: PluginGrantsView) => {
    viewRef.current = next;
    dirtyRef.current = false;
    setView(next);
    setSelection(grantsSelectionOf(next));
    setRefreshFailed(false);
  }, []);

  /** `true` when the stored state was read. */
  const load = useCallback(async (): Promise<boolean> => {
    const seq = ++seqRef.current;
    return getPluginGrants(pluginId)
      .then((next) => {
        if (seq !== seqRef.current) return false;
        showView(next);
        setError(undefined);
        setLoading(false);
        return true;
      })
      .catch((cause: unknown) => {
        if (seq !== seqRef.current) return false;
        setError(cause);
        setLoading(false);
        return false;
      });
  }, [pluginId, showView]);

  useEffect(() => {
    void load();
  }, [load]);

  // ADR 0424 — the access section shares this view's revision. After it
  // saved, the view is read again; local edits stay only when nothing this
  // pane writes changed meanwhile (consent-refresh.ts). A failed read says
  // so; a save on the old revision would be refused anyway.
  const dirty =
    view !== null &&
    JSON.stringify(selection) !== JSON.stringify(grantsSelectionOf(view));
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    if (refresh === 0) return;
    const seq = ++seqRef.current;
    void getPluginGrants(pluginId)
      .then((next) => {
        if (seq !== seqRef.current) return next;
        const decision = refreshDecision(
          viewRef.current,
          next,
          dirtyRef.current,
          grantsHalf,
        );
        // This read may have replaced a first load still on its way.
        setLoading(false);
        if (decision === "keep") {
          viewRef.current = next;
          setView(next);
          setRefreshFailed(false);
          return next;
        }
        showView(next);
        if (decision === "conflict") {
          setSaved(false);
          setConflict(true);
        }
        return next;
      })
      .catch((cause: unknown) => {
        if (seq !== seqRef.current) return;
        // Without a first view there is nothing to keep: show the load
        // error with its retry instead of a skeleton that never ends.
        if (viewRef.current === null) {
          setError(cause);
          setLoading(false);
          return;
        }
        setRefreshFailed(true);
      });
  }, [pluginId, refresh, showView]);

  /** Asks first when the save lets the plugin reach more of the directory. */
  const requestSave = () => {
    if (!view) return;
    const gate = saveGate(view, selection);
    if (gate.kind === "confirm") return setConfirmReach(gate.reach);
    if (gate.kind === "save") void save();
  };

  const setDirectMessages = (directMessages: PolicyDraft) => {
    setSaved(false);
    setSelection((current) => ({ ...current, directMessages }));
  };

  const save = async () => {
    setConfirmReach(null);
    if (!view || !isRevisionReadable(view)) return;
    const payload = grantsPayload(view, selection);
    if (isEmptyGrantsPayload(payload)) return;
    setSaving(true);
    setSaved(false);
    setError(undefined);
    setConflict(false);
    await setPluginGrants(
      pluginId,
      withExpectedRevision(
        view,
        withAdoption(payload, existing !== null && adopt),
      ),
    )
      .then((next) => {
        // Newer than any read still on its way.
        seqRef.current += 1;
        showView(next);
        setSaved(true);
        setExisting(null);
        setAdopt(false);
        onChanged();
        return next;
      })
      .catch(async (cause: unknown) => {
        const summary = existingDataOf(cause);
        if (summary) return setExisting(summary);
        if (!isGrantsRevisionConflict(cause)) return setError(cause);
        // Changed elsewhere since this view loaded: show the stored state;
        // the administrator makes the change again on it. Should the reload
        // fail, the error says so instead of claiming a fresh view.
        if (await load()) {
          setConflict(true);
          onChanged();
        }
      });
    setSaving(false);
  };

  const togglePath = (path: string, on: boolean) => {
    setSaved(false);
    setSelection((current) => ({
      ...current,
      paths: toggled(current.paths, path, on),
    }));
  };

  const toggleCapability = (id: string, on: boolean) => {
    setSaved(false);
    setSelection((current) => ({
      ...current,
      capabilities: toggled(current.capabilities, id, on),
      capabilitiesTouched: true,
    }));
  };

  const setTls = (tls: TlsTrustEntry[]) => {
    setSaved(false);
    setSelection((current) => ({ ...current, tls }));
  };

  const body = () => {
    if (loading && !view) {
      return (
        <Stack>
          <Skeleton height={44} />
          <Skeleton height={44} />
        </Stack>
      );
    }
    if (!view) {
      return (
        <ErrorBlock
          error={error}
          what={t("grant.load_failed")}
          onRetry={() => {
            setLoading(true);
            void load();
          }}
        />
      );
    }
    const { declared, granted } = view;
    const capabilities = kernelCapabilityGrants(view);
    const drift =
      granted.sql_ledger !== null &&
      granted.sql_ledger !== (declared.sql?.ledger ?? null);
    const hasTable =
      declared.sql !== null ||
      declared.public_paths.length > 0 ||
      view.orphaned_public_paths.length > 0 ||
      capabilities.declared.length > 0 ||
      capabilities.orphaned.length > 0 ||
      drift;
    const hasTls = showsTlsTrust(view);
    const dm = directMessagesOf(view);
    const hasDirectMessages = showsDirectMessages(view);
    const gate = saveGate(view, selection);
    if (!hasTable && !hasTls && !hasDirectMessages) {
      // MCP tools are granted at the server, not saved here; a plugin that
      // needs only those still shows what is missing and where to grant it.
      return (
        <Stack>
          {mcpDependencyRows(view).length > 0 ? (
            <McpGrantsSection view={view} />
          ) : (
            <Prose>{t("grant.nothing_declared")}</Prose>
          )}
          <OptionalRequires view={view} />
        </Stack>
      );
    }
    const current = (on: boolean) => (
      <Hint>{t(on ? "grant.granted" : "grant.not_granted")}</Hint>
    );
    return (
      <Stack>
        <GrantState view={view} />
        {hasTable && (
          <TableScroll>
            <Table>
              <thead>
                <tr>
                  <Th>{t("grant.column_permission")}</Th>
                  <Th>{t("grant.column_declared")}</Th>
                  <Th>{t("grant.column_granted")}</Th>
                </tr>
              </thead>
              <tbody>
                {declared.sql && (
                  <tr>
                    <Td strong>
                      {t("grant.sql_ledger_row")}{" "}
                      <Code>{declared.sql.ledger}</Code>
                    </Td>
                    <Td>{t("grant.yes")}</Td>
                    <Td>
                      <Row gap={8}>
                        <Switch
                          aria-label={declared.sql.ledger}
                          checked={selection.sql === true}
                          disabled={saving}
                          onChange={(sql) => {
                            setSaved(false);
                            setSelection((value) => ({ ...value, sql }));
                          }}
                        />
                        {current(granted.sql)}
                      </Row>
                    </Td>
                  </tr>
                )}
                {declared.public_paths.map((path) => (
                  <tr key={path}>
                    <Td strong>
                      {t("grant.public_path_row")} <Code>{path}</Code>
                    </Td>
                    <Td>{t("grant.yes")}</Td>
                    <Td>
                      <Row gap={8}>
                        <Switch
                          aria-label={path}
                          checked={selection.paths.includes(path)}
                          disabled={saving}
                          onChange={(on) => togglePath(path, on)}
                        />
                        {current(granted.public_paths.includes(path))}
                      </Row>
                    </Td>
                  </tr>
                ))}
                {capabilities.declared.map((id) => (
                  <tr key={id}>
                    <Td strong>
                      <CapabilityLabel view={view} id={id} />
                    </Td>
                    <Td>{t("grant.yes")}</Td>
                    <Td>
                      <Row gap={8}>
                        <Switch
                          aria-label={id}
                          checked={selection.capabilities.includes(id)}
                          disabled={saving}
                          onChange={(on) => toggleCapability(id, on)}
                        />
                        {current(capabilities.granted.includes(id))}
                      </Row>
                    </Td>
                  </tr>
                ))}
                {drift && (
                  <tr>
                    <Td strong>
                      {t("grant.sql_ledger_row")}{" "}
                      <Code>{granted.sql_ledger}</Code>
                    </Td>
                    <Td>
                      <Status tone="warn">
                        {t("grant.no_longer_requested")}
                      </Status>
                    </Td>
                    <Td>{t("grant.drift_cleared_by_apply")}</Td>
                  </tr>
                )}
                {view.orphaned_public_paths.map((path) => (
                  <tr key={path}>
                    <Td strong>
                      {t("grant.public_path_row")} <Code>{path}</Code>
                    </Td>
                    <Td>
                      <Status tone="warn">
                        {t("grant.no_longer_requested")}
                      </Status>
                    </Td>
                    <Td>{t("grant.orphan_removed_by_apply")}</Td>
                  </tr>
                ))}
                {capabilities.orphaned.map((id) => (
                  <tr key={id}>
                    <Td strong>
                      <CapabilityLabel view={view} id={id} />
                    </Td>
                    <Td>
                      <Status tone="warn">
                        {t("grant.no_longer_requested")}
                      </Status>
                    </Td>
                    <Td>{t("grant.orphan_removed_by_apply")}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
        {existing && selection.sql === true && (
          <ExistingDataNotice
            summary={existing}
            adopt={adopt}
            disabled={saving}
            onAdopt={setAdopt}
          />
        )}
        {declared.public_paths.length > 0 && (
          <Hint>{t("grant.public_paths_intro")}</Hint>
        )}
        {capabilities.declared.length > 0 && (
          <Hint>{t("grant.kernel_capabilities_intro")}</Hint>
        )}
        <McpGrantsSection view={view} />
        {hasTls && (
          <TlsTrustSection
            networkHosts={networkHostsOf(view)}
            stored={storedTlsTrustOf(view)}
            selection={selection.tls}
            disabled={saving}
            onChange={setTls}
          />
        )}
        {hasDirectMessages && dm && selection.directMessages && (
          <DirectMessagesSection
            dm={dm}
            draft={selection.directMessages}
            disabled={saving}
            onChange={setDirectMessages}
          />
        )}
        <OptionalRequires view={view} />
        <Row gap={12}>
          <Button
            variant="primary"
            size={32}
            loading={saving}
            disabled={gate.kind === "blocked"}
            onClick={requestSave}
          >
            {t("grant.apply")}
          </Button>
          <Hint>{saved ? t("grant.saved") : t("grant.apply_hint")}</Hint>
        </Row>
        {!isRevisionReadable(view) && (
          <InlineNotice
            tone="warn"
            title={t("grant.unreadable_title")}
            actions={
              <Button size={32} onClick={() => void load()}>
                {t("grant.reload")}
              </Button>
            }
          >
            {t("grant.unreadable_body")}
          </InlineNotice>
        )}
        {refreshFailed && (
          <InlineNotice
            tone="warn"
            title={t("grant.refresh_failed_title")}
            actions={
              <Button size={32} onClick={() => void load()}>
                {t("grant.reload")}
              </Button>
            }
          >
            {t("grant.refresh_failed_body")}
          </InlineNotice>
        )}
        {conflict && (
          <InlineNotice tone="warn" title={t("grant.conflict_title")}>
            {t("grant.conflict_body")}
          </InlineNotice>
        )}
        <ReachConfirmDialog
          reach={confirmReach}
          draft={selection.directMessages}
          busy={saving}
          onConfirm={() => void save()}
          onCancel={() => setConfirmReach(null)}
        />
        {error !== undefined && (
          <Stack gap={6}>
            <GrantSaveError error={error} />
            {refusalDetail(error) && (
              <Hint>
                {t("grant.server_message", {
                  message: refusalDetail(error) ?? "",
                })}
              </Hint>
            )}
          </Stack>
        )}
        {hasDirectMessages && <DirectSendsList pluginId={pluginId} />}
      </Stack>
    );
  };

  return (
    <div id="grants" className="scroll-mt-24">
      <Pane title={t("grant.title")} pad={16} gap={16}>
        {body()}
      </Pane>
    </div>
  );
}
