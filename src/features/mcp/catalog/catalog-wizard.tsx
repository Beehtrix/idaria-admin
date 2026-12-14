"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import {
  Button,
  Code,
  ConfirmDialog,
  Hint,
  Modal,
  Skeleton,
  Stack,
  type StepItem,
  WizardSteps,
} from "@/components/ui";
import { createMcpServer, listMcpServers } from "@/lib/core/agent-builder";
import { getStorePlugin } from "@/lib/core/api";
import { type Resource, useResource } from "@/lib/use-resource";

import { McpError } from "../mcp-error";
import { AuthStep } from "./auth-step";
import {
  type CatalogEntry,
  type CatalogServer,
  connectFromCatalog,
  getPluginMcpGrants,
  isCatalogVerified,
  manualEntry,
  type ManualHint,
  manualHint,
  offersManualFallback,
  type PluginMcpGrants,
  readingTestTools,
  requestedTools,
  verifyCatalogEntry,
} from "./catalog-api";
import { GrantReceipt } from "./grant-receipt";
import {
  alreadyGranted,
  canGrant,
  currentWritingTools,
  doneHintKey,
  grantAction,
  GrantStep,
  type GrantWrite,
  onlyReservationFailed,
} from "./grant-step";
import {
  isManualEndpoint,
  type ManualServer,
  ManualServiceStep,
} from "./manual-service-step";
import { ServiceStep } from "./service-step";
import { testPassed, TestStep, useCatalogTest } from "./test-step";
import { type SettingQuestion, useGrantFlow } from "./use-grant-flow";
import { WizardFooter } from "./wizard-footer";

export const WIZARD_STEPS = [
  "service",
  "auth",
  "test",
  "grant",
  "next",
] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

type Props = {
  catalogId: string;
  /** Exactly this server (incident jump `?server=X&step=auth`), not the
   *  first one with the same catalog id. */
  serverId?: string;
  /** `auth` opens at „Anmelden“ when the server exists (incident jump). */
  startAt?: WizardStep;
  /** Where „Weiter zum Workflow“ leads; without it the button just closes. */
  continueHref?: string;
  onDone?: (server: CatalogServer) => void;
  onClose: () => void;
};

/** Each done step says what came of it, not just a tick. */
function Steps({
  current,
  results,
}: {
  current: number;
  results: readonly (string | undefined)[];
}) {
  const t = useTranslations("mcp");
  const steps: StepItem[] = WIZARD_STEPS.map((step, index) => ({
    label: t(`catalog.step.${step}`),
    meta: index < current ? results[index] : undefined,
    state: index < current ? "done" : index === current ? "current" : "pending",
  }));
  return <WizardSteps steps={steps} />;
}

/**
 * ADR 0418 — connect a service from the curated catalog in five steps:
 * Dienst → Anmelden → Testen → Freigeben → Weiter zum Workflow.
 */
export function CatalogWizard({
  catalogId,
  serverId,
  startAt = "service",
  continueHref,
  onDone,
  onClose,
}: Props) {
  const t = useTranslations("mcp");
  const verify = useResource(() => verifyCatalogEntry(catalogId), [catalogId]);
  const servers = useResource(() => listMcpServers(), []);
  const list = servers.data?.servers as CatalogServer[] | undefined;
  const [created, setCreated] = useState<CatalogServer | null>(null);
  const [reused, setReused] = useState(false);
  // B2 — the catalog cannot help: the administrator enters the address and the
  // wizard goes on with a stand-in entry that vouches for nothing.
  const [manual, setManual] = useState<{
    hint: ManualHint;
    server: ManualServer;
  } | null>(null);
  const known = manual
    ? undefined
    : list?.find((item) =>
        serverId ? item.id === serverId : item.catalogId === catalogId,
      );
  // The listed copy wins: it carries what the grant step just changed.
  const server = created
    ? (list?.find((item) => item.id === created.id) ?? created)
    : (known ?? null);
  const [chosen, setStep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // The open-without-plugin question; `tools` is null while the server list
  // is read again (the confirm button waits for it).
  const [confirmOpen, setConfirmOpen] = useState<{
    tools: string[] | null;
  } | null>(null);
  const [error, setError] = useState<unknown>();
  const [auth, setAuth] = useState<{ ready: boolean; summary?: string }>({
    ready: false,
  });
  const [test, setTest] = useState<{ passed: boolean; summary?: string }>({
    passed: false,
  });
  // Stable reporters: the panes call them from effects.
  const reports = useMemo<Reports>(
    () => ({
      onAuthReady: (ready, summary) =>
        setAuth((prev) =>
          prev.ready === ready && prev.summary === summary
            ? prev
            : { ready, summary },
        ),
      onTested: (passed, summary) =>
        setTest((prev) =>
          prev.passed === passed && prev.summary === summary
            ? prev
            : { passed, summary },
        ),
    }),
    [],
  );
  // The incident jump lands on „Anmelden“ once the server is known.
  const initial =
    startAt !== "service" && known ? WIZARD_STEPS.indexOf(startAt) : 0;
  const step = chosen ?? initial;

  const catalogEntry = verify.data?.entry;
  const entry = useMemo(
    () =>
      manual
        ? manualEntry(catalogId, manual.hint, manual.server, catalogEntry)
        : catalogEntry,
    [manual, catalogId, catalogEntry],
  );
  const grants = useResource<PluginMcpGrants | undefined>(
    () =>
      entry?.plugin
        ? getPluginMcpGrants(entry.plugin)
        : Promise.resolve(undefined),
    [entry?.plugin],
  );
  const flow = useGrantFlow({
    entry,
    server,
    grants,
    reloadServers: servers.reload,
    onSucceeded: () => setStep(4),
  });
  /** A server that already has the entered address is reused, not doubled. */
  const existing =
    manual && list
      ? list.find((item) => item.endpoint === manual.server.endpoint.trim())
      : undefined;

  const startManual = async () => {
    setBusy(true);
    const hint = await manualHint(catalogId);
    setManual({
      hint,
      server: {
        name: catalogEntry?.name ?? hint.name,
        endpoint: catalogEntry?.endpoint ?? hint.endpoint,
      },
    });
    setError(undefined);
    setStep(0);
    setBusy(false);
  };
  const adopt = (next: CatalogServer, wasThere: boolean) => {
    setCreated(next);
    setReused(wasThere);
  };
  const connectManual = async (input: ManualServer) => {
    const endpoint = input.endpoint.trim();
    const current = ((await listMcpServers()).servers as CatalogServer[]).find(
      (item) => item.endpoint === endpoint,
    );
    if (current) {
      adopt(current, true);
    } else {
      adopt(
        (await createMcpServer({
          name: input.name.trim(),
          transport: "http",
          endpoint,
        })) as CatalogServer,
        false,
      );
    }
    await servers.reload();
  };
  const go = (next: number) => {
    setError(undefined);
    setStep(next);
  };
  const act = async (job: () => Promise<unknown>, next: number) => {
    setBusy(true);
    setError(undefined);
    await job()
      .then(() => setStep(next))
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };
  const askOpen = async (current: CatalogEntry, target: CatalogServer) => {
    setError(undefined);
    setConfirmOpen({ tools: null });
    const [tools] = await Promise.all([
      currentWritingTools(current, target).catch((cause: unknown) => {
        setError(cause);
        return null;
      }),
      servers.reload(),
    ]);
    setConfirmOpen(tools ? { tools } : null);
  };
  const working = busy || flow.busy;
  const verified =
    entry !== undefined && isCatalogVerified(entry, verify.data?.verdict);
  const manualFallback = !manual && offersManualFallback(verify.error);
  const granted =
    entry !== undefined && server !== null
      ? alreadyGranted(entry, server, grants.data)
      : false;

  return (
    <Modal
      open
      onClose={working ? undefined : onClose}
      width={1120}
      title={
        entry
          ? t("catalog.wizard_title", { name: entry.name })
          : t("catalog.wizard_title_generic")
      }
      footer={
        !entry ? (
          manualFallback && (
            <Button
              variant="primary"
              loading={busy}
              onClick={() => void startManual()}
            >
              {t("catalog.manual")}
            </Button>
          )
        ) : (
          <WizardFooter
            step={step}
            busy={working}
            name={entry.name}
            gate={{
              serversLoaded: list !== undefined,
              hasServer: server !== null,
              verified,
              manual: manual
                ? {
                    ready:
                      manual.server.name.trim() !== "" &&
                      isManualEndpoint(manual.server.endpoint),
                  }
                : null,
              authReady: auth.ready,
              tested: test.passed,
              grantable:
                granted || (server !== null && canGrant(entry, grants.data)),
            }}
            granted={granted}
            existingName={existing?.name}
            manualFallback={manualFallback}
            continueHref={continueHref}
            onBack={() => go(Math.max(0, step - 1))}
            onConnect={() =>
              server
                ? go(1)
                : manual
                  ? void act(() => connectManual(manual.server), 1)
                  : void act(async () => {
                      const result = await connectFromCatalog(catalogId);
                      adopt(result.server, false);
                      await servers.reload();
                    }, 1)
            }
            onNext={() => {
              // The test's tools/list discovery changed `discoveredTools`.
              if (step === 2) void servers.reload();
              go(step + 1);
            }}
            onGrant={() => {
              if (!server) return;
              // Without a plugin there is nothing to write: no empty grant
              // run; a server the catalog wants reserved needs a yes first.
              const action = grantAction(entry, server);
              if (action === "run") void flow.run();
              else if (action === "confirm_open") void askOpen(entry, server);
              else go(4);
            }}
            onSkipReservation={
              onlyReservationFailed(flow.writes) ? () => go(4) : undefined
            }
            onFinish={() => {
              if (server) onDone?.(server);
              onClose();
            }}
            onManual={() => void startManual()}
          />
        )
      }
    >
      <Stack gap={20}>
        <Steps
          current={step}
          results={[
            manual
              ? t("catalog.meta_manual")
              : verify.data &&
                  isCatalogVerified(verify.data.entry, verify.data.verdict)
                ? t("catalog.verified")
                : undefined,
            auth.summary,
            test.summary,
            grants.data && entry && server
              ? t(manual ? "catalog.meta_grant_manual" : "catalog.meta_grant", {
                  count: requestedTools(grants.data, entry.catalogId).length,
                })
              : undefined,
          ]}
        />
        {servers.error !== undefined && !list && (
          <McpError
            error={servers.error}
            onRetry={() => void servers.reload()}
          />
        )}
        {step === 0 &&
          (manual ? (
            <ManualServiceStep
              value={manual.server}
              onChange={(next) =>
                setManual((current) =>
                  current ? { ...current, server: next } : current,
                )
              }
              pluginName={manual.hint.plugin ? manual.hint.name : undefined}
              lookupError={manual.hint.lookupError}
              existingName={existing?.name}
            />
          ) : (
            <ServiceStep
              verify={verify}
              manualFallback={manualFallback}
              connected={server !== null}
            />
          ))}
        {step > 0 && reused && server && (
          <Hint>{t("catalog.reused", { name: server.name })}</Hint>
        )}
        {step > 0 && entry && server && (
          <WizardBody
            step={step}
            entry={entry}
            server={server}
            grants={grants}
            writes={flow.writes}
            reports={reports}
          />
        )}
        {Boolean(error) && <McpError error={error} />}
        {Boolean(flow.error) && <McpError error={flow.error} />}
      </Stack>
      {confirmOpen && entry && server && (
        <OpenServerDialog
          name={entry.name}
          tools={confirmOpen.tools}
          onConfirm={() => {
            setConfirmOpen(null);
            go(4);
          }}
          onCancel={() => setConfirmOpen(null)}
        />
      )}
      {flow.question && server && (
        <ReplaceSettingDialog
          question={flow.question}
          serverName={server.name}
          servers={list ?? []}
          busy={flow.busy}
          onAnswer={(replace) => void flow.answer(replace)}
        />
      )}
    </Modal>
  );
}

/**
 * Level 2: without a plugin the server stays open to every agent and
 * workflow, writing tools included. Step 4 only after an explicit yes.
 */
function OpenServerDialog({
  name,
  tools,
  onConfirm,
  onCancel,
}: {
  name: string;
  /** null while the server list is read again. */
  tools: readonly string[] | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("mcp");
  return (
    <ConfirmDialog
      open
      level={2}
      tone="warn"
      title={t("catalog.open_confirm_title", { name })}
      confirmLabel={t("catalog.open_confirm")}
      confirmVariant="primary"
      acknowledgeLabel={t("catalog.open_confirm_acknowledgement")}
      busy={tools === null}
      onConfirm={onConfirm}
      onCancel={onCancel}
      onClose={onCancel}
    >
      <Stack gap={8}>
        <Hint>
          {t(
            tools === null || tools.length > 0
              ? "catalog.open_confirm_text"
              : "catalog.open_confirm_text_unknown",
          )}
        </Hint>
        {tools === null && <Skeleton height={20} />}
        {tools?.map((tool) => (
          <Code key={tool} size={12} color="text">
            {tool}
          </Code>
        ))}
      </Stack>
    </ConfirmDialog>
  );
}

/** Asks before the plugin's setting stops naming another server. */
function ReplaceSettingDialog({
  question,
  serverName,
  servers,
  busy,
  onAnswer,
}: {
  question: SettingQuestion;
  serverName: string;
  servers: readonly CatalogServer[];
  busy: boolean;
  onAnswer: (replace: boolean) => void;
}) {
  const t = useTranslations("mcp");
  const current = question.plan.replace
    .map(
      (item) =>
        servers.find((server) => server.id === item.current)?.name ??
        item.current,
    )
    .join(", ");
  return (
    <ConfirmDialog
      open
      level={1}
      tone="warn"
      title={t("catalog.setting_replace_title")}
      confirmLabel={t("catalog.setting_replace_confirm", { name: serverName })}
      cancelLabel={t("catalog.setting_replace_keep")}
      busy={busy}
      onConfirm={() => onAnswer(true)}
      onCancel={() => onAnswer(false)}
      onClose={() => onAnswer(false)}
    >
      <Hint>
        {t("catalog.setting_replace_text", {
          current,
          name: serverName,
          keys: question.plan.replace.map((item) => item.key).join(", "),
        })}
      </Hint>
    </ConfirmDialog>
  );
}

type Reports = {
  onAuthReady: (ready: boolean, summary?: string) => void;
  onTested: (passed: boolean, summary?: string) => void;
};

function WizardBody({
  step,
  entry,
  server,
  grants,
  writes,
  reports,
}: {
  step: number;
  entry: CatalogEntry;
  server: CatalogServer;
  grants: Resource<PluginMcpGrants | undefined>;
  writes: readonly GrantWrite[];
  reports: Reports;
}) {
  if (step === 1) {
    return (
      <AuthStep server={server} entry={entry} onReady={reports.onAuthReady} />
    );
  }
  if (step === 2) {
    return (
      <TestPane entry={entry} server={server} onTested={reports.onTested} />
    );
  }
  return (
    <GrantPane
      entry={entry}
      server={server}
      grants={grants}
      writes={writes}
      done={step === 4}
    />
  );
}

function TestPane({
  entry,
  server,
  onTested,
}: {
  entry: CatalogEntry;
  server: CatalogServer;
  onTested: (passed: boolean, summary?: string) => void;
}) {
  const t = useTranslations("mcp");
  const test = useCatalogTest(server.id, entry);
  const passed = testPassed(entry, test.state);
  const listed = test.state.list.kind === "ok" ? test.state.list.count : 0;
  const summary = passed
    ? t("catalog.meta_test", {
        tools: listed ?? 0,
        calls: readingTestTools(entry).length,
      })
    : undefined;
  useEffect(() => onTested(passed, summary), [onTested, passed, summary]);
  return <TestStep entry={entry} test={test} />;
}

function GrantPane({
  entry,
  server,
  grants,
  writes,
  done,
}: {
  entry: CatalogEntry;
  server: CatalogServer;
  grants: Resource<PluginMcpGrants | undefined>;
  writes: readonly GrantWrite[];
  done: boolean;
}) {
  const t = useTranslations("mcp");
  const plugin = useResource(
    () =>
      entry.plugin
        ? getStorePlugin(entry.plugin).then((detail) => detail.plugin.name)
        : Promise.resolve(undefined),
    [entry.plugin],
  );
  return (
    <Stack gap={12}>
      <GrantStep
        entry={entry}
        server={server}
        grants={entry.plugin ? grants : null}
        writes={writes}
        pluginName={plugin.data ?? undefined}
      />
      <GrantReceipt writes={writes} />
      {done && (
        <Hint>
          {t(doneHintKey(entry, server, writes), { name: entry.name })}
        </Hint>
      )}
    </Stack>
  );
}
