"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  AgentDot,
  Button,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Page,
  PageHeader,
  Pane,
  Row,
  Stack,
  Status,
  TextArea,
  TextInput,
  TextLink,
} from "@/components/ui";
import { CatalogWizard } from "@/features/mcp/catalog/catalog-wizard";
import {
  type ConductorBuilderMessage,
  type ConductorGraphPatch,
  type ConductorMissingCapability,
  type ConductorPersonCandidate,
  type ConductorTemplateSlotMapping,
  type ConductorValidationResult,
  fetchConductorTemplates,
  publishConductorWorkflow,
} from "@/lib/core/api";
import { FLOWS_CHAT_DRAFT_KEY } from "@/lib/core/chat-cache-key";
import { useResource } from "@/lib/use-resource";

import { apiCode, codedErrors, type CodedMessage, safeJson } from "./api";
import {
  type BuilderPersonSuggestion,
  type BuilderTemplateProposal,
  builderTurn,
  hasQuestion,
  hasTargets,
  type PersonQuestion,
  questionChoices,
  questionTargets,
  sameName,
  type SlotPick,
  slotPickKey,
  type TemplatePersonSuggestion,
} from "./builder-people";
import { PersonCard, PersonQuestionCard } from "./builder-person-cards";
import { useCodedText } from "./coded-text";
import { ConnectMcpModal } from "./connect-mcp-modal";
import { EMPTY_GRAPH, slugifyLive, storeHandoff, storeProposal } from "./graph";
import {
  resetStepPrincipal,
  setStepActionId,
  setStepPrincipal,
  stepChannel,
} from "./graph-edits";
import {
  type CatalogChoice,
  MissingCapabilities,
  MissingSummary,
} from "./missing-capabilities";
import { type PublishedWorkflow, PublishState } from "./publish-state";
import { TemplateProposalCard } from "./template-proposal-card";
import { useCatalogs } from "./use-catalogs";
import { useClickGuard } from "./use-click-guard";

type ChatItem = {
  role: "user" | "assistant";
  text: string;
  patches?: ConductorGraphPatch[];
  validation?: ConductorValidationResult;
  applyErrors?: string[];
  templateProposals?: BuilderTemplateProposal[];
  missingCapabilities?: ConductorMissingCapability[];
  personSuggestions?: BuilderPersonSuggestion[];
  templatePersonSuggestions?: TemplatePersonSuggestion[];
  personQuestions?: PersonQuestion[];
  /** Local note after a click; no model turn behind it. */
  system?: boolean;
};

type PickedPerson = {
  candidate: ConductorPersonCandidate;
  previousChannel: string | null;
};

type Draft = {
  items: ChatItem[];
  graph: unknown;
  slug: string;
  name: string;
  connected: Record<string, string>;
  picked: Record<string, PickedPerson>;
  /** People picked for template slots, by `templateId:slotKey`. */
  slotPicks: Record<string, SlotPick>;
};

const STORE_KEY = FLOWS_CHAT_DRAFT_KEY;

const EMPTY_DRAFT: Draft = {
  items: [],
  graph: EMPTY_GRAPH,
  slug: "",
  name: "",
  connected: {},
  picked: {},
  slotPicks: {},
};

function loadDraft(): Draft | null {
  const stored = window.localStorage.getItem(STORE_KEY);
  if (!stored) return null;
  const parsed = safeJson(stored) as Partial<Draft> | undefined;
  return parsed && Array.isArray(parsed.items)
    ? { ...EMPTY_DRAFT, ...parsed }
    : null;
}

export function ChatScreen() {
  const t = useTranslations("workflows");
  const codedText = useCodedText();
  const locale = useLocale();
  const router = useRouter();
  const guard = useClickGuard();
  const catalogs = useCatalogs();
  const templates = useResource(() => fetchConductorTemplates(), []);

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [hydrated, setHydrated] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(undefined);
  const [connectFor, setConnectFor] = useState<{
    item: ConductorMissingCapability;
    serverId?: string;
  } | null>(null);
  // ADR 0418 — catalog wizard and per-query card state (connected / skipped).
  const [catalogWizard, setCatalogWizard] = useState<{
    catalogId: string;
    query: string;
  } | null>(null);
  const [catalogState, setCatalogState] = useState<
    Record<string, CatalogChoice>
  >({});
  const [catalogServers, setCatalogServers] = useState<Record<string, string>>(
    {},
  );
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<PublishedWorkflow | null>(null);
  const [publishFailure, setPublishFailure] = useState<unknown>(undefined);
  const [publishErrors, setPublishErrors] = useState<CodedMessage[]>([]);

  useEffect(() => {
    const stored = loadDraft();
    // One-shot hydration; the server cannot read browser storage.

    if (stored) setDraft(stored);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (draft.items.length === 0 && !draft.slug && !draft.name) {
      window.localStorage.removeItem(STORE_KEY);
      return;
    }
    window.localStorage.setItem(STORE_KEY, JSON.stringify(draft));
  }, [draft, hydrated]);

  const update = useCallback(
    (patch: Partial<Draft> | ((current: Draft) => Partial<Draft>)) =>
      setDraft((current) => ({
        ...current,
        ...(typeof patch === "function" ? patch(current) : patch),
      })),
    [],
  );

  const { items, graph, slug, name, connected, picked, slotPicks } = draft;

  const summary = useMemo(() => {
    const shape = (graph ?? {}) as {
      steps?: unknown[];
      triggers?: { kind?: string }[];
    };
    return {
      steps: Array.isArray(shape.steps) ? shape.steps.length : 0,
      trigger: shape.triggers?.[0]?.kind ?? "manual",
    };
  }, [graph]);

  const lastValidation = useMemo(
    () => [...items].reverse().find((item) => item.validation)?.validation,
    [items],
  );

  const lastAssistant = useMemo(() => {
    const reversed = [...items].reverse();
    return reversed.find((item) => item.role === "assistant" && !item.system);
  }, [items]);

  const missing = lastAssistant?.missingCapabilities ?? [];
  const unresolved = missing.filter(
    (item) => item.kind === "agent" || !connected[item.stepId],
  );

  const send = async () => {
    const message = input.trim();
    if (!message || busy || !guard()) return;
    const history: ConductorBuilderMessage[] = items
      .filter((item) => !item.system)
      .map(({ role, text }) => ({ role, text }));
    setBusy(true);
    setFailure(undefined);
    update((current) => ({
      items: [...current.items, { role: "user", text: message }],
    }));
    await builderTurn({ graph, message, history, locale })
      .then((turn) => {
        setInput("");
        update((current) => ({
          graph: turn.graph,
          items: [
            ...current.items,
            {
              role: "assistant",
              text: turn.reply,
              patches: turn.patches,
              validation: turn.validation,
              applyErrors: turn.applyErrors,
              templateProposals: turn.templateProposals?.slice(0, 3),
              missingCapabilities: turn.missingCapabilities,
              personSuggestions: turn.personSuggestions,
              templatePersonSuggestions: turn.templatePersonSuggestions,
              personQuestions: turn.personQuestions,
            },
          ],
        }));
        return turn;
      })
      .catch((error: unknown) => {
        setFailure(error);
        update((current) => ({ items: current.items.slice(0, -1) }));
      });
    setBusy(false);
  };

  const note = (text: string) => ({
    role: "assistant" as const,
    text,
    system: true,
  });

  const pickTool = (item: ConductorMissingCapability, actionId: string) =>
    update((current) => ({
      graph: setStepActionId(current.graph, item.stepId, actionId),
      connected: { ...current.connected, [item.stepId]: actionId },
      items: [
        ...current.items,
        note(t("chat.connected_note", { action: actionId, step: item.stepId })),
      ],
    }));

  const resetTool = (item: ConductorMissingCapability) =>
    update((current) => {
      const { [item.stepId]: _removed, ...rest } = current.connected;
      return {
        graph: setStepActionId(current.graph, item.stepId, item.ref),
        connected: rest,
      };
    });

  const pickPerson = (
    suggestion: BuilderPersonSuggestion,
    candidate: ConductorPersonCandidate,
  ) =>
    update((current) => ({
      graph: setStepPrincipal(current.graph, suggestion.stepId, candidate),
      picked: {
        ...current.picked,
        [suggestion.stepId]: {
          candidate,
          previousChannel:
            current.picked[suggestion.stepId]?.previousChannel ??
            stepChannel(current.graph, suggestion.stepId),
        },
      },
    }));

  const resetPerson = (suggestion: BuilderPersonSuggestion) =>
    update((current) => {
      const { [suggestion.stepId]: entry, ...rest } = current.picked;
      return {
        graph: resetStepPrincipal(
          current.graph,
          suggestion.stepId,
          suggestion.query,
          entry?.previousChannel ?? null,
        ),
        picked: rest,
      };
    });

  const publish = async () => {
    setPublishing(true);
    setPublished(null);
    setPublishFailure(undefined);
    setPublishErrors([]);
    // A new workflow stays off until the administrator enables it (PublishState).
    await publishConductorWorkflow({ slug, name, graph, enable: false })
      .then((result) => {
        setPublished({
          slug: result.workflow.slug,
          status: result.workflow.status,
        });
        return result;
      })
      .catch((error: unknown) => {
        const list = codedErrors(error);
        if (list.length > 0) setPublishErrors(list);
        else setPublishFailure(error);
      });
    setPublishing(false);
  };

  const pickSlot = (
    templateId: string,
    slotKey: string,
    query: string,
    candidate: ConductorPersonCandidate,
  ) =>
    update((current) => ({
      slotPicks: {
        ...current.slotPicks,
        [slotPickKey(templateId, slotKey)]: { candidate, query },
      },
    }));

  const resetSlot = (templateId: string, slotKey: string) =>
    update((current) => {
      const { [slotPickKey(templateId, slotKey)]: _removed, ...rest } =
        current.slotPicks;
      return { slotPicks: rest };
    });

  const targetsOf = (item: ChatItem, question: PersonQuestion) =>
    questionTargets(
      question.query,
      item.personSuggestions ?? [],
      item.templatePersonSuggestions ?? [],
    );

  /** The administrator's answer applies to every step and slot with that name. */
  const answerQuestion = (
    item: ChatItem,
    question: PersonQuestion,
    candidate: ConductorPersonCandidate,
  ) => {
    const targets = targetsOf(item, question);
    targets.steps.forEach((suggestion) => pickPerson(suggestion, candidate));
    targets.slots.forEach((entry) =>
      pickSlot(entry.templateId, entry.slotKey, entry.query, candidate),
    );
  };

  const resetQuestion = (item: ChatItem, question: PersonQuestion) => {
    const targets = targetsOf(item, question);
    targets.steps.forEach((suggestion) => resetPerson(suggestion));
    targets.slots.forEach((entry) =>
      resetSlot(entry.templateId, entry.slotKey),
    );
  };

  /** Names applied to every target of the question; empty while one is open. */
  const appliedNames = (item: ChatItem, question: PersonQuestion) => {
    const targets = targetsOf(item, question);
    const names = [
      ...targets.steps.map((entry) => picked[entry.stepId]?.candidate),
      ...targets.slots.map((entry) => {
        const pick = slotPicks[slotPickKey(entry.templateId, entry.slotKey)];
        return pick &&
          typeof pick.query === "string" &&
          sameName(pick.query, entry.query)
          ? pick.candidate
          : undefined;
      }),
    ];
    if (names.length === 0 || names.some((entry) => !entry)) return [];
    return [...new Set(names.map((entry) => entry?.displayName ?? ""))];
  };

  const applyProposal = (
    proposal: BuilderTemplateProposal,
    prefill: ConductorTemplateSlotMapping,
  ) => {
    storeProposal({
      templateId: proposal.templateId,
      version: proposal.version,
      prefill,
    });
    router.push("/flows/workflows?tab=templates");
  };

  const catalog = templates.data?.templates ?? [];

  return (
    <Page>
      <PageHeader
        title={t("chat.title")}
        breadcrumbs={[
          { label: t("breadcrumb.flows") },
          { label: t("title"), href: "/flows/workflows" },
          { label: t("chat.title") },
        ]}
        description={t("chat.description")}
      />
      <div className="grid items-start gap-20 min-[1000px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Pane title={t("chat.chat")}>
          <Stack gap={16}>
            {items.length === 0 && <Hint>{t("chat.empty")}</Hint>}
            {items.map((item, index) => (
              <Stack key={`${item.role}-${index}`} gap={6}>
                <span className="text-13 font-medium text-meta">
                  {item.role === "user" ? t("chat.you") : t("chat.builder")}
                </span>
                <p className="m-0 text-14 leading-[1.5] whitespace-pre-wrap text-text">
                  {item.text}
                </p>
                {item.patches && item.patches.length > 0 && (
                  <Hint>
                    {t("chat.operations", {
                      list: item.patches.map((patch) => patch.op).join(", "),
                    })}
                  </Hint>
                )}
                {item.applyErrors && item.applyErrors.length > 0 && (
                  <InlineNotice tone="warn" title={t("chat.apply_issues")}>
                    <ul className="m-0 list-disc pl-20">
                      {item.applyErrors.map((text) => (
                        <li key={text}>{text}</li>
                      ))}
                    </ul>
                  </InlineNotice>
                )}
                {item.validation &&
                  (item.validation.ok ? (
                    <Status tone="ok">{t("chat.valid")}</Status>
                  ) : (
                    <InlineNotice tone="warn" title={t("chat.invalid")}>
                      <ul className="m-0 list-disc pl-20">
                        {item.validation.errors.map((error) => (
                          <li key={`${error.code}-${error.message}`}>
                            <code className="font-mono">{error.code}</code>:{" "}
                            {error.message}
                          </li>
                        ))}
                      </ul>
                    </InlineNotice>
                  ))}
                {item === lastAssistant && (
                  <>
                    {(item.personQuestions ?? []).map((question) => (
                      <PersonQuestionCard
                        key={question.query}
                        question={question}
                        offered={questionChoices(
                          question,
                          targetsOf(item, question),
                        )}
                        answerable={hasTargets(targetsOf(item, question))}
                        appliedNames={appliedNames(item, question)}
                        frozen={busy}
                        onApply={(candidate) =>
                          answerQuestion(item, question, candidate)
                        }
                        onReset={() => resetQuestion(item, question)}
                      />
                    ))}
                    <MissingCapabilities
                      items={item.missingCapabilities ?? []}
                      connected={connected}
                      frozen={busy}
                      actions={catalogs.actions}
                      onPick={pickTool}
                      onConnect={(capability, serverId) =>
                        setConnectFor({ item: capability, serverId })
                      }
                      onReset={resetTool}
                      choices={catalogState}
                      catalogServers={catalogServers}
                      onCatalogStart={(entry, query) =>
                        setCatalogWizard({ catalogId: entry.catalogId, query })
                      }
                      onCatalogSkip={(query) =>
                        setCatalogState((current) => ({
                          ...current,
                          [query]: "skipped",
                        }))
                      }
                    />
                    {(item.personSuggestions ?? []).map((suggestion) => (
                      <PersonCard
                        key={suggestion.stepId}
                        suggestion={suggestion}
                        pickedName={
                          picked[suggestion.stepId]?.candidate.displayName
                        }
                        questioned={hasQuestion(
                          suggestion.query,
                          item.personQuestions ?? [],
                        )}
                        frozen={busy}
                        onPick={(candidate) =>
                          pickPerson(suggestion, candidate)
                        }
                        onReset={() => resetPerson(suggestion)}
                      />
                    ))}
                    {(item.templateProposals ?? []).map((proposal) => {
                      const template = catalog.find(
                        (entry) => entry.id === proposal.templateId,
                      );
                      if (!template) return null;
                      return (
                        <TemplateProposalCard
                          key={proposal.templateId}
                          proposal={proposal}
                          template={template}
                          locale={locale}
                          suggestions={(
                            item.templatePersonSuggestions ?? []
                          ).filter(
                            (entry) => entry.templateId === proposal.templateId,
                          )}
                          questions={item.personQuestions ?? []}
                          picks={slotPicks}
                          frozen={busy}
                          onPick={(slotKey, candidate) =>
                            pickSlot(
                              proposal.templateId,
                              slotKey,
                              proposal.personNames?.[slotKey] ?? "",
                              candidate,
                            )
                          }
                          onReset={(slotKey) =>
                            resetSlot(proposal.templateId, slotKey)
                          }
                          onApply={(prefill) =>
                            applyProposal(proposal, prefill)
                          }
                        />
                      );
                    })}
                  </>
                )}
              </Stack>
            ))}
            {busy && <AgentDot thinking size={18} label={t("chat.thinking")} />}
            {failure !== undefined && (
              <ErrorBlock
                error={failure}
                what={
                  apiCode(failure) === "conductor.builder_unavailable"
                    ? t("chat.unavailable")
                    : undefined
                }
              />
            )}
            <Field label={t("chat.message")}>
              <TextArea
                rows={3}
                placeholder={t("chat.placeholder")}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.metaKey || event.ctrlKey)
                  ) {
                    void send();
                  }
                }}
              />
            </Field>
            <div>
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || !input.trim()}
                onClick={() => void send()}
              >
                {t("chat.send")}
              </Button>
            </div>
          </Stack>
        </Pane>
        <Pane title={t("chat.draft")}>
          <Stack>
            <Hint>
              {t("chat.summary", {
                steps: summary.steps,
                trigger: t.has(`trigger.${summary.trigger}`)
                  ? t(`trigger.${summary.trigger}`)
                  : summary.trigger,
              })}
            </Hint>
            {lastValidation &&
              (lastValidation.ok ? (
                <Status tone="ok">{t("chat.valid")}</Status>
              ) : (
                <Status tone="warn">{t("chat.invalid_short")}</Status>
              ))}
            <MissingSummary items={unresolved} choices={catalogState} />
            <Field label={t("designer.name")}>
              <TextInput
                value={name}
                onChange={(event) => update({ name: event.target.value })}
              />
            </Field>
            <Field label={t("designer.slug")} hint={t("designer.slug_hint")}>
              <TextInput
                mono
                value={slug}
                onChange={(event) =>
                  update({ slug: slugifyLive(event.target.value) })
                }
              />
            </Field>
            <Row gap={8}>
              <Button
                variant="primary"
                loading={publishing}
                disabled={!slug || !name.trim() || publishing}
                onClick={() => void publish()}
              >
                {t("chat.publish")}
              </Button>
              <Button
                disabled={summary.steps === 0}
                onClick={() => {
                  storeHandoff({ graph, slug, name });
                  router.push("/flows/workflows/new");
                }}
              >
                {t("chat.show_in_designer")}
              </Button>
              <Button variant="ghost" onClick={() => setDraft(EMPTY_DRAFT)}>
                {t("chat.new_draft")}
              </Button>
            </Row>
            <Hint>{t("chat.persistence")}</Hint>
            {published && (
              <Stack gap={8}>
                <PublishState
                  workflow={published}
                  onEnabled={() =>
                    setPublished({ ...published, status: "enabled" })
                  }
                />
                <TextLink
                  icon="arrow-right"
                  href={`/flows/workflows/${published.slug}`}
                >
                  {t("chat.open_published")}
                </TextLink>
              </Stack>
            )}
            {publishErrors.length > 0 && (
              <InlineNotice tone="down" title={t("chat.publish_invalid")}>
                <ul className="m-0 list-disc pl-20">
                  {publishErrors.map((error) => (
                    <li key={`${error.code}-${error.message}`}>
                      <code className="font-mono">{error.code}</code>:{" "}
                      {codedText(error)}
                    </li>
                  ))}
                </ul>
              </InlineNotice>
            )}
            {publishFailure !== undefined && (
              <ErrorBlock
                error={publishFailure}
                what={
                  apiCode(publishFailure) === "conductor.slug_exists"
                    ? t("designer.slug_exists")
                    : undefined
                }
              />
            )}
          </Stack>
        </Pane>
      </div>
      {catalogWizard && (
        <CatalogWizard
          catalogId={catalogWizard.catalogId}
          onClose={() => setCatalogWizard(null)}
          onDone={(server) => {
            setCatalogState((current) => ({
              ...current,
              [catalogWizard.query]: "connected",
            }));
            setCatalogServers((current) => ({
              ...current,
              [catalogWizard.query]: server.id,
            }));
            // The new server's tools join the per-step choice.
            catalogs.reload();
          }}
        />
      )}
      {connectFor && (
        <ConnectMcpModal
          missingRef={connectFor.item.ref}
          initialServerId={connectFor.serverId}
          onClose={() => setConnectFor(null)}
          onResolve={(resolution) => {
            pickTool(connectFor.item, resolution.actionId);
            setConnectFor(null);
          }}
        />
      )}
    </Page>
  );
}
