"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  ErrorBlock,
  Hint,
  InlineNotice,
  Pane,
  Row,
  Skeleton,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import {
  ApiError,
  getPluginGrants,
  listConductorGroups,
  type PluginGrantsView,
  setPluginGrants,
} from "@/lib/core/api";
import { serverErrorMessage } from "@/lib/core/api-error-message";
import { useResource } from "@/lib/use-resource";

import { type GroupList, GROUPS_HREF } from "./access-scope-principals";
import { OrphanTable, ScopeTable } from "./access-scope-tables";
import {
  type AccessSaveGate,
  accessSaveGate,
  type AccessScopeConsent,
  accessScopesOf,
  accessScopesRequest,
  type BindingDraft,
  bindingsChanged,
  draftOf,
  showsAccessScopes,
} from "./access-scopes";
import { accessHalf, refreshDecision } from "./consent-refresh";
import { isGrantsRevisionConflict } from "./grants-selection";

/** Kernel refusals whose message names the exact problem (ADR 0424). */
const DETAILED_CODES = new Set([
  "runtime.invalid_access_scopes",
  "runtime.invalid_access_scope_principal",
  "runtime.access_scope_not_declared",
  "runtime.access_scopes_unavailable",
]);

function refusalDetail(error: unknown): string | null {
  if (!(error instanceof ApiError) || !DETAILED_CODES.has(error.code ?? "")) {
    return null;
  }
  return serverErrorMessage(error);
}

type Loaded = { view: PluginGrantsView; consent: AccessScopeConsent };

function loadedOf(view: PluginGrantsView): Loaded | null {
  const consent = accessScopesOf(view);
  return consent ? { view, consent } : null;
}

function SaveRow({
  gate,
  dirty,
  saving,
  saved,
  onSave,
  onDiscard,
}: {
  gate: AccessSaveGate;
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations("plugins");
  return (
    <Row gap={12}>
      <Button
        variant="primary"
        size={32}
        loading={saving}
        disabled={gate.kind === "blocked"}
        onClick={onSave}
      >
        {t("access_scope.save")}
      </Button>
      {dirty && (
        <Button variant="ghost" size={32} disabled={saving} onClick={onDiscard}>
          {t("access_scope.discard")}
        </Button>
      )}
      {dirty ? (
        <Status tone="warn">{t("access_scope.unsaved")}</Status>
      ) : (
        <Hint>{saved ? t("grant.saved") : t("access_scope.save_hint")}</Hint>
      )}
      <TextLink href={GROUPS_HREF} icon="arrow-right">
        {t("access_scope.groups_manage")}
      </TextLink>
    </Row>
  );
}

/**
 * ADR 0424 — who may see what the plugin protects. One row per declared
 * scope with the people and groups bound to it; the save writes the complete
 * set with the revision of the view it was made on. Shown only when the
 * plugin declares scopes or orphaned bindings remain.
 *
 * `refresh` changes when the grants pane saved: the shared revision moved, so
 * the view is read again (see consent-refresh.ts for what happens to edits).
 */
export function AccessScopesPane({
  pluginId,
  expected,
  refresh,
  onSaved,
}: {
  pluginId: string;
  /** The manifest declares scopes: a skeleton while loading. */
  expected: boolean;
  refresh: number;
  onSaved: () => void;
}) {
  const t = useTranslations("plugins");
  const groupList = useResource(() => listConductorGroups(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<BindingDraft>(new Map());
  const [loadError, setLoadError] = useState<unknown>(undefined);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [conflict, setConflict] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // The view as last applied, set with the state rather than after the
  // next render, so a refresh right after a save decides on the right one.
  const loadedRef = useRef<Loaded | null>(null);
  const dirtyRef = useRef(false);
  // Every read and every applied write takes a number; a read that is no
  // longer the latest when it answers is dropped.
  const seqRef = useRef(0);

  const consent = loaded?.consent ?? null;
  const dirty = consent !== null && bindingsChanged(consent, draft);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const show = useCallback((next: Loaded | null, resetDraft: boolean) => {
    loadedRef.current = next;
    setLoaded(next);
    if (next && resetDraft) {
      dirtyRef.current = false;
      setDraft(draftOf(next.consent));
    }
  }, []);

  /** `refreshed`: the grants pane saved; edits stay where that is safe. */
  const load = useCallback(
    async (refreshed = false): Promise<boolean> => {
      const seq = ++seqRef.current;
      return getPluginGrants(pluginId)
        .then((view) => {
          if (seq !== seqRef.current) return false;
          const next = loadedOf(view);
          const decision = refreshed
            ? refreshDecision(
                loadedRef.current?.view ?? null,
                view,
                dirtyRef.current,
                accessHalf,
              )
            : "reset";
          show(next, decision !== "keep");
          if (decision === "conflict") {
            setSaved(false);
            setConflict(true);
          }
          setLoadError(undefined);
          setLoading(false);
          return true;
        })
        .catch((cause: unknown) => {
          if (seq !== seqRef.current) return false;
          setLoadError(cause);
          setLoading(false);
          return false;
        });
    },
    [pluginId, show],
  );

  useEffect(() => {
    void load(refresh > 0);
  }, [load, refresh]);

  const groups: GroupList = groupList.data
    ? groupList.data.groups
    : groupList.error !== undefined
      ? "failed"
      : null;

  if (!loaded && loading) {
    return expected ? <Skeleton height={120} /> : null;
  }
  if (!loaded) {
    if (loadError === undefined || !expected) return null;
    return (
      <Pane title={t("access_scope.title")} pad={16}>
        <ErrorBlock
          error={loadError}
          what={t("access_scope.load_failed")}
          onRetry={() => void load()}
        />
      </Pane>
    );
  }
  if (!showsAccessScopes(loaded.consent)) return null;

  const { view } = loaded;
  const scopes = loaded.consent;
  const gate = accessSaveGate(view, scopes, draft);

  const change = (next: BindingDraft) => {
    setSaved(false);
    setDraft(next);
  };

  const save = async () => {
    if (gate.kind !== "save") return;
    setSaving(true);
    setSaved(false);
    setError(undefined);
    setConflict(false);
    await setPluginGrants(pluginId, accessScopesRequest(view, scopes, draft))
      .then((next) => {
        // Newer than any read still on its way.
        seqRef.current += 1;
        show(loadedOf(next), true);
        setSaved(true);
        setOpen(null);
        onSaved();
        return next;
      })
      .catch(async (cause: unknown) => {
        if (!isGrantsRevisionConflict(cause)) return setError(cause);
        // Changed elsewhere: show what is stored; the administrator makes the
        // change again on it. A failed reload shows its own error.
        if (await load()) {
          setConflict(true);
          onSaved();
        }
      });
    setSaving(false);
  };

  return (
    <div id="access" className="scroll-mt-24">
      <Pane
        title={t("access_scope.title")}
        description={t("access_scope.intro")}
        pad={16}
        gap={16}
      >
        <Stack>
          {scopes.unreadable && (
            <InlineNotice
              tone="warn"
              title={t("access_scope.unreadable_title")}
              actions={
                <Button size={32} onClick={() => void load()}>
                  {t("grant.reload")}
                </Button>
              }
            >
              {t("access_scope.unreadable_body")}
            </InlineNotice>
          )}
          {scopes.unavailable && (
            <InlineNotice
              tone="warn"
              title={t("access_scope.unavailable_title")}
            >
              {t("access_scope.unavailable_body")}
            </InlineNotice>
          )}
          {scopes.declared.length > 0 && (
            <ScopeTable
              consent={scopes}
              draft={draft}
              groups={groups}
              open={open}
              saving={saving}
              onOpen={setOpen}
              onChange={change}
            />
          )}
          {scopes.orphaned.length > 0 && (
            <OrphanTable orphaned={scopes.orphaned} groups={groups} />
          )}
          <Hint>{t("access_scope.admins_hint")}</Hint>
          <SaveRow
            gate={gate}
            dirty={dirty}
            saving={saving}
            saved={saved}
            onSave={() => void save()}
            onDiscard={() => change(draftOf(scopes))}
          />
          {gate.kind === "blocked" && gate.reason === "revision_unreadable" && (
            <InlineNotice
              tone="warn"
              title={t("access_scope.revision_unreadable_title")}
              actions={
                <Button size={32} onClick={() => void load()}>
                  {t("grant.reload")}
                </Button>
              }
            >
              {t("access_scope.revision_unreadable_body")}
            </InlineNotice>
          )}
          {conflict && (
            <InlineNotice tone="warn" title={t("grant.conflict_title")}>
              {t("access_scope.conflict_body")}
            </InlineNotice>
          )}
          {loadError !== undefined && (
            <ErrorBlock
              error={loadError}
              what={t("access_scope.reload_failed")}
              onRetry={() => void load()}
            />
          )}
          {error !== undefined && (
            <Stack gap={6}>
              <ErrorBlock error={error} what={t("access_scope.save_failed")} />
              {refusalDetail(error) && (
                <Hint>
                  {t("grant.server_message", {
                    message: refusalDetail(error) ?? "",
                  })}
                </Hint>
              )}
            </Stack>
          )}
        </Stack>
      </Pane>
    </div>
  );
}
