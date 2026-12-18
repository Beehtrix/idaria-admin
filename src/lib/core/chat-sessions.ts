"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AnswerVerbosityInfo } from "./agent-identity";
import {
  adoptLegacyChats,
  CHAT_CACHE_RELEASE_EVENT,
  CHAT_INSTANCE_HEADER,
  type ChatCacheIdentity,
  chatCacheKeys,
  identityFromList,
  LEGACY_ACTIVE_KEY,
  LEGACY_SCOPE_KEY,
  LEGACY_SESSIONS_KEY,
  localOnlyAction,
  mayReloadForIdentity,
  removeOtherChatCaches,
} from "./chat-cache-key";
import { foldIntoStored, reconcileNewerRemote } from "./chat-proactive-merge";
import { useProactiveRefresh } from "./chat-proactive-refresh";

/**
 * Persisted chat-tab sessions. Each tab is a self-contained session —
 * tab-id === session-id === orchestrator scope, so the knowledge graph
 * correlates every tab with exactly one Session node.
 *
 * Storage is hybrid:
 *   - localStorage: fast sync cache, available offline, source of truth
 *     while the app is running.
 *   - backend (`/bot-api/chat/sessions`): durable store. After each turn we
 *     PUT the active session; the server MERGES that PUT with the routine
 *     deliveries it appended meanwhile (#1071) and answers with the stored
 *     document, whose deliveries are folded in.
 *
 * Hydration (once per page load) compares local and remote per chat by
 * `updatedAt`:
 *   - server copy newer → `reconcileNewerRemote`: when the server differs
 *     only by routine deliveries (same turns), the local copy stays and the
 *     deliveries are folded in — a delivery bumps the server clock, but the
 *     server copy lacks every client-only field; when the server's turns are
 *     a prefix of the local ones (a turn's PUT failed), the local copy stays
 *     and is pushed back (catch-up); anything else (a turn from another
 *     device, a clear elsewhere, a partial local answer) — the server wins.
 *   - local copy newer → the local copy stays and is pushed back (catch-up).
 *   - only one side has the chat → that side's copy. A local-only chat is
 *     pushed only when the server never acknowledged it (its first PUT
 *     failed); one it acknowledged and no longer has is dropped (#2461).
 *
 * #2461 (core ADR-0397): the cache belongs to one installation and one
 * account (`chat-cache-key.ts`). It is read only after the server list named
 * both, and every PUT names the installation it is meant for, so a cache
 * from another installation at the same address is never pushed here.
 *
 * The fold rule (`mergeProactiveFromRemote`) is additive: server deliveries
 * missing locally are inserted before the first later user message; nothing
 * else of the server copy is taken, and the local clock is kept (a fold is
 * not a sync). While the app runs, `useProactiveRefresh` re-reads the active
 * chat (mount, chat switch, visibility, focus) with the same fold, and a fold
 * persists into its one stored chat only (`persistFoldLocally`).
 */

/**
 * One observable step inside a helper's inner tool loop, surfaced by the
 * orchestrator so the UI can render a nested trace under the parent tool
 * call. Kind discriminates which of the three shapes is valid.
 */
export interface HelperEvent {
  kind: "iteration" | "tool_use" | "tool_result";
  at: number;
  id?: string;
  name?: string;
  input?: unknown;
  output?: string;
  durationMs?: number;
  isError?: boolean;
  iteration?: number;
}

export interface ToolEvent {
  id: string;
  name: string;
  input?: unknown;
  output?: string;
  durationMs?: number;
  isError?: boolean;
  /** Set when the `tool_use` event arrives; enables live elapsed display. */
  startedAt?: number;
  /** Last heartbeat's elapsed — only used while the tool is in flight. */
  liveElapsedMs?: number;
  /** Ordered stream of inner helper events for nested rendering. */
  subEvents?: HelperEvent[];
  /** Server-resolved agent metadata for pill rendering. Set when `name`
   *  resolves to a built-in or Builder-uploaded agent; absent for helper
   *  tools (memory, ask_user_choice, render_diagram, …). */
  agent?: {
    id: string;
    label: string;
    tone: "cyan" | "navy" | "magenta" | "warning";
  };
  /** OM-81 / #1008 — the subscription-CLI agent made this call OUTSIDE
   *  idaria's loopback MCP server, i.e. it was one of the CLI's own built-in
   *  tools. Those are removed at spawn time, so this should never be set; the
   *  trace marks it so a call that slips through cannot pass for an idaria
   *  tool. Carried on the matching `tool_result` too. */
  foreign?: true;
}

/**
 * Image / media attachment emitted by an orchestrator tool. Currently only
 * `render_diagram` produces these; the shape mirrors the backend's
 * `DiagramAttachment` type one-to-one so the `done` event can be stored as-is.
 */
export interface DiagramAttachment {
  kind: "image";
  url: string;
  altText: string;
  diagramKind: string;
  cacheHit: boolean;
}

/**
 * Downloadable file emitted by an orchestrator tool (e.g.
 * `@idaria/plugin-office`'s `create_xlsx` / `create_docx`). Mirrors the
 * backend's `OutgoingFileAttachment` so the `done` event stores as-is. The UI
 * renders it as a download link rather than an inline image.
 */
export interface OutgoingFileAttachment {
  kind: "file";
  url: string;
  altText: string;
  mediaType: string;
  sizeBytes?: number;
  producer?: string;
}

/**
 * Smart-Card clarification request emitted by the orchestrator when the
 * `ask_user_choice` tool fires. The UI renders this as buttons under the
 * message; a click submits a fresh user turn with the chosen `value`.
 * Mirrors the backend's `PendingClarifyingQuestion` type.
 */
export interface PendingClarifyingQuestion {
  question: string;
  rationale?: string;
  options: Array<{ label: string; value: string }>;
}

/**
 * Strip every one-shot interactive affordance from older assistant messages.
 *
 * Called when a new user message is sent, so button rows and input forms
 * disappear from the history instead of inviting a second click. Extracted from
 * `chat/page.tsx` to be testable: a mutation run showed the inline version was
 * completely uncovered, and a stale MCP input form is worse than a stale button
 * row — its `correlationId` is single-use server-side, so re-submitting it can
 * only fail.
 *
 * Pure and non-mutating: messages with nothing to strip are returned by
 * identity, so React's reference equality still short-circuits their re-render.
 */
export function stripStaleInteractives(
  messages: readonly Message[],
): Message[] {
  return messages.map((m) => {
    if (
      !m.pendingClarifyingQuestion &&
      !m.followUpOptions &&
      !m.pendingMcpInput
    )
      return m;
    const {
      pendingClarifyingQuestion: _dropChoice,
      pendingMcpInput: _dropMcpInput,
      followUpOptions: _dropFollowUps,
      ...rest
    } = m;
    return rest;
  });
}

/** One free-text field an MCP server asked for (#544 W2-1). */
export interface McpInputCardField {
  name: string;
  label?: string;
  description?: string;
  /**
   * Render the input masked. ADVISORY: the value still travels to the
   * third-party MCP server verbatim, so the UI must not imply it is protected.
   */
  secret?: boolean;
  required?: boolean;
}

/**
 * Mid-call input request from an MCP tool (#544 W2-1, MRTR
 * `resultType: "input_required"`). The turn ended so the user can fill the
 * fields in; submitting sends a fresh turn carrying the reply envelope, and the
 * orchestrator replays the parked tool call.
 *
 * Mirrors the backend's `PendingMcpInputCard`. A SIBLING of
 * {@link PendingClarifyingQuestion}, not a variant of it: free-text fields, not buttons.
 *
 * `serverName` MUST be rendered — see `McpInputCard.tsx`.
 */
export interface PendingMcpInput {
  correlationId: string;
  serverName: string;
  serverId: string;
  toolName: string;
  /** Server-supplied prose. UNTRUSTED text — render as text, never as markup. */
  prompt?: string;
  fields: McpInputCardField[];
}

/**
 * Non-blocking 1-click refinement options attached below an answer. Each
 * click submits `prompt` as a fresh user message. Mirrors the backend's
 * `FollowUpOption[]`.
 */
export interface FollowUpOption {
  label: string;
  prompt: string;
}

/**
 * Palaia capture-disclosure (OB-81) — what the orchestrator persisted into
 * the knowledge graph for an assistant turn. Mirrors the backend's
 * `CaptureDisclosure` (plugin-api/knowledgeGraph.ts) one-to-one. Rendered as
 * a collapsible row under the answer so the user can audit what landed in
 * Palaia. Optional — pre-OB-71 turns and turns from a `capture_level=off`
 * workspace simply omit the field.
 */
export interface CaptureDisclosure {
  persisted: boolean;
  reasons: readonly string[];
  entryType: "memory" | "process" | "task" | null;
  visibility: string | null;
  significance: number | null;
  embedded: boolean;
  privacyBlocksStripped: number;
  hintTagsProcessed: number;
  graphRefs?: {
    sessionId: string;
    turnId: string;
    entityNodeIds: readonly string[];
  };
}

/**
 * Privacy Shield v4 receipt — the per-turn report from the `privacy.redact@1`
 * provider's Data-Plane Boundary. Mirrors the backend `PrivacyReceipt` from
 * `@idaria/plugin-api` one-to-one.
 *
 * Rendered as a collapsible row under the assistant answer by
 * `<PrivacyReceiptCard>`. PII-free by construction — counts and verb names
 * only, never a value. Optional — turns from a build without the
 * privacy-shield plugin, or turns that interned no tool result, omit it.
 */
export interface PrivacyReceipt {
  /** Tool results interned behind the data-plane boundary this turn. */
  datasetsInterned: number;
  /** Fields classified `sensitive-masked` across interned datasets. */
  fieldsMasked: number;
  /** Fields classified `safe-cleartext` across interned datasets. */
  fieldsCleartext: number;
  /** Verb names the LLM composed and the server executed this turn. */
  verbsExecuted: readonly string[];
  /** Whether the gated pseudonym-projection layer was released this turn. */
  pseudonymProjectionUsed: boolean;
  /**
   * Personal-identity values that reached the model because the requester
   * named them in their own message. A transparency notice, not a leak.
   * `0` / absent when the user named no one.
   */
  identityValuesOnWire?: number;
  /**
   * Slice 2.5 — tools whose raw results bypassed the data-plane boundary
   * this turn (admin set the originating plugin's `_privacy_mode` to
   * `bypass`). Surfaced as a dedicated "not masked" section in the card.
   * Absent / empty when no bypass fired. PII-free.
   */
  bypassedTools?: readonly BypassedToolEntry[];
  /**
   * #1556 — fields the model received in clear because the administrator listed
   * them as non-personal (`non_personal_fields`). PII-free: tool + field.
   */
  operatorClearedFields?: readonly AdminClearedFieldEntry[];
  /**
   * #361 — PII spans detected in the user's own text of this turn and
   * substituted with pseudonyms before it crossed the LLM wire, one per
   * distinct value. Absent when prompt masking is off (the default) or
   * nothing was detected. PII-free: entries carry the span TYPE + detector id
   * only, never the value.
   */
  maskedPromptSpans?: readonly PromptMaskedSpanInfo[];
  /**
   * #1541 — spans masked in text from earlier chats (recalled
   * context, replayed answers and user messages). Never part of "your
   * message". PII-free.
   */
  maskedContextSpans?: readonly PromptMaskedSpanInfo[];
  /**
   * #1562 — the C1 name detector during this turn's free-text masking.
   * `unconfigured`: person names are not detected; `failed`: it failed and
   * names reached the model unmasked. Absent when no free text was masked.
   */
  nameDetector?: "active" | "unconfigured" | "failed";
  /**
   * #1557 — a tool of this turn bypassed the shield (the turn's
   * `unprotected` flag): some tool data reached the model raw.
   */
  unprotected?: boolean;
  /**
   * #547 / #569 — external MCP tools that returned `structuredContent` this
   * turn. NOT a masking record: the payload is emitted out-of-band and never
   * crossed the model boundary (the browser is the trusted side), so nothing
   * was masked. This is the accounting entry — surfaced as a neutral "received
   * structured output" section so an administrator audit sees it. Absent / empty
   * when no connected tool emitted structured output. PII-free.
   */
  structuredPayloads?: readonly StructuredPayloadEntry[];
  /**
   * The answer fact check's model requests for this turn, sent under the turn's
   * privacy rules and booked apart from `maskedPromptSpans`. Absent when the
   * fact check sent nothing. PII-free: a request count plus span TYPE +
   * detector id.
   */
  verifierEgress?: FactCheckEgressSummary;
  /**
   * Tool errors a dispatch seam handled this turn: an exception's text
   * withheld, a returned error text redacted (or withheld), or an MCP connect
   * prompt passed. Absent / empty when no tool failed. PII-free: tool name,
   * carrier, outcome, byte count and masked span TYPES only.
   */
  toolErrors?: readonly ToolErrorEntry[];
}

/** Mirrors `FactCheckEgressSummary` from `@idaria/plugin-api`. PII-free. */
export interface FactCheckEgressSummary {
  /** Model requests the fact check sent under this turn's privacy view. */
  requests: number;
  /** Spans replaced with placeholders in fact-check-bound text. */
  maskedSpans: readonly PromptMaskedSpanInfo[];
}

/** How a tool error reached the dispatch seam. Mirrors `ToolErrorCarrier`. */
export type ToolErrorCarrier = "thrown" | "returned" | "mcp_auth_prompt";

/** What the seam let reach the model. Mirrors `ToolErrorOutcome`. */
export type ToolErrorOutcome = "withheld" | "redacted" | "passed";

/** One entry in `PrivacyReceipt.toolErrors`. Mirrors `ToolErrorEntry` from
 *  `@idaria/plugin-api`. PII-free. */
export interface ToolErrorEntry {
  toolName: string;
  carrier: ToolErrorCarrier;
  outcome: ToolErrorOutcome;
  /** Byte length of the ORIGINAL error text. */
  bytes: number;
  /** Span types masked in a `redacted` text. */
  redactedSpans?: readonly PromptMaskedSpanInfo[];
}

/**
 * Fact check summary for a turn — the `summary` of the stream's trailing
 * `factCheck` event. Mirrors `FactCheckResultSummary` from `@idaria/channel-sdk`.
 *
 * A summary is evidence only when a check settled a claim: a contradicted
 * claim for `blocked`, a confirmed one for `approved` /
 * `approved_with_disclaimer` (confirmed = `claimCount - contradictionCount -
 * unverifiedCount`). `skipped` (badge `unverified`: nothing checkable),
 * `unavailable` (the fact check could not run) and checks that confirmed nothing
 * carry none. `<FactCheckBadge>` renders green only for a `verified` summary
 * whose every claim was confirmed.
 */
export interface FactCheckSummary {
  badge:
    | "verified"
    | "partial"
    | "corrected"
    | "failed"
    | "unverified"
    | "unavailable";
  status:
    | "approved"
    | "approved_with_disclaimer"
    | "blocked"
    | "skipped"
    | "unavailable";
  /** Why a `skipped` / `unavailable` turn has no evidence. A closed code set;
   *  `system_data`: an answer Privacy Shield rendered from the source
   *  system's data with no model prose to check (`<SystemDataBadge>` marks
   *  it); `privacy_shield`: an answer withheld in `enforce` mode because
   *  the fact check had no privacy view of it. */
  reason?:
    | "no_trigger"
    | "no_claims"
    | "no_checkable_claims"
    | "incomplete_coverage"
    | "system_data"
    | "extractor_error"
    | "pipeline_error"
    | "privacy_shield";
  claimCount: number;
  contradictionCount: number;
  unverifiedCount: number;
  /** Of `unverifiedCount`, the claims no check ran on (no checker for them,
   *  or over the per-answer cap). */
  uncheckedCount?: number;
  /** Of `uncheckedCount`, entries for a part of the answer the fact check's
   *  claim extraction did not cover (text beyond its window, claims left out
   *  at its list limit, or claims it returned that are not in the answer or
   *  too long to check whole) — the answer was not checked in full. */
  uncoveredCount?: number;
  /** Why the answer is not confirmed — on a withheld answer, what the notice
   *  states; an answer released with the fact check's disclaimer carries it too.
   *  Only `contradicted` is a refutation by a source; `contradictionCount`
   *  counts nothing else. Absent on summaries from before the field. */
  withheldCause?:
    | "contradicted"
    | "tool_not_called"
    | "citation_missing"
    | "insufficient_evidence"
    | "check_failed"
    | "not_checked";
  retryCount: number;
  latencyMs: number;
  mode: "shadow" | "enforce";
}

/** #547 / #569 — one entry in `PrivacyReceipt.structuredPayloads`. Mirrors
 *  `StructuredPayloadEntry` from `@idaria/plugin-api`. PII-free. */
export interface StructuredPayloadEntry {
  toolName: string;
  serverName: string;
  bytes: number;
  hasOutputSchema: boolean;
}

/** #361 — PII-free record of one prompt span masked before the LLM wire.
 *  Mirrors `PromptMaskedSpanInfo` from `@idaria/plugin-api`. */
export interface PromptMaskedSpanInfo {
  /** Span type — open set, e.g. `person`, `email`, `address`, `iban`. */
  type: string;
  /** Detector that found the span, e.g. `c0-regex` or `c1-gliner`. */
  detector: string;
}

/**
 * #332 Layer 1 (gap-closure) — one curated, tamper-evident entry per
 * helper invocation this turn. Harness-built from the deterministic
 * run-trace, never from the orchestrator's own prose — a fabricated "I
 * consulted X" with no real invocation yields an empty array, not a fake
 * entry here. Mirrors `AgentConsultation` in
 * `harness-channel-sdk/src/outgoing.ts`.
 */
export interface AgentConsultation {
  /** Stable agent id when resolvable (e.g. `de.byte5.agent.strategist`). */
  agentId?: string;
  /** Human label for the footer (e.g. `Strategist`). Always present. */
  label: string;
  status: "success" | "error";
  durationMs?: number;
  /** Count of tool calls the helper made — never the orchestrator's prose. */
  toolCalls?: number;
}

/** #1556 — one entry in `PrivacyReceipt.operatorClearedFields`. */
export interface AdminClearedFieldEntry {
  toolName: string;
  field: string;
}

/** Slice 2.5 — one entry in `PrivacyReceipt.bypassedTools`. */
export interface BypassedToolEntry {
  toolName: string;
  pluginId: string;
  reason: "operator_setting";
  bytes: number;
}

/**
 * OB-77 (Palaia Phase 8) — Per-turn nudge collected from `'nudge'`
 * stream events. Rendered as a consolidated list under the tool trace
 * (NOT inside individual tool rows) so the administrator sees coaching
 * regardless of which tool collapses by default.
 */
export interface NudgeEvent {
  /** tool_use_id the nudge fired against. */
  id: string;
  /** Provider id, e.g. `palaia.process-promote`. */
  nudgeId: string;
  text: string;
  cta?: {
    label: string;
    toolName: string;
    arguments: Record<string, unknown>;
  };
}

/**
 * Slice 4a — Palaia-Excerpt suggestion. Mirrors `PalaiaExcerpt` in
 * `@idaria/plugin-api` 1:1; declared locally so the web-ui bundle
 * doesn't need to pull the backend type-graph in. Backend-side shape
 * lives in `middleware/packages/plugin-api/src/palaiaExcerpt.ts`.
 */
export interface PalaiaExcerpt {
  suggestedKind: "decision" | "insight" | "preference" | "reference";
  suggestedSummary: string;
  suggestedRationale?: string;
  excerpts: readonly string[];
  source: "llm" | "hint" | "fallback";
}

/** #133 (E9) — one PlanStep in the live plan snapshot streamed via a
 *  `turn_annotation` (channel `plan`) event. Mirrors the middleware's
 *  PlanSnapshot shape (the stream payload crosses the boundary as `unknown`). */
export interface PlanStepSnapshot {
  stepExternalId: string;
  order: number;
  goal: string;
  /** pending | in_progress | done | failed | skipped */
  status: string;
}

export interface PlanSnapshot {
  planExternalId: string;
  steps: PlanStepSnapshot[];
  /** Title of the stored process this plan was reused from (no LLM
   *  re-planning). Absent for freshly-materialised plans. */
  reusedProcessTitle?: string;
}

/** Cross-session recall probe — payload of the `kg_recall` turn_annotation.
 *  Mirrors the middleware's `RecalledContext` (crosses the boundary as
 *  `unknown`). Surfaces what the per-turn probe pulled from PRIOR sessions. */
export interface RecalledPlanSnapshot {
  planId: string;
  scope: string;
  strategy?: string;
  createdAt?: string;
  openStepGoals: string[];
  doneCount: number;
  totalCount: number;
}

export interface RecalledProcessSnapshot {
  id: string;
  title: string;
  scope: string;
  stepCount: number;
  score: number;
}

export interface RecalledInsightSnapshot {
  mkId: string;
  kind: string;
  summary: string;
  score: number;
}

export interface RecalledContextSnapshot {
  plans: RecalledPlanSnapshot[];
  processes: RecalledProcessSnapshot[];
  insights: RecalledInsightSnapshot[];
}

/**
 * KG-walk visualization payload — the knowledge-graph neighborhood a turn
 * surfaced, streamed in as a `turn_annotation` with `channel: 'kg_graph'`.
 * Local mirror of `@idaria/plugin-api`'s `KgWalkPayload`; the web-ui doesn't
 * import middleware types, so this is intentionally a structural copy.
 */
export interface KgWalkNode {
  id: string;
  label: string;
  /** e.g. `MemorableKnowledge`, `Turn`, `Entity`, `User`. */
  kind: string;
  score?: number;
  /** True when this turn WROTE the node (carried by the `kg_insert` merge). */
  inserted?: boolean;
}

export interface KgWalkEdge {
  from: string;
  to: string;
  type: string;
  /** BFS distance from a root (1..N). hop-0 are the roots themselves. */
  hop: number;
  /** True when this turn created the edge (see KgWalkNode.inserted). */
  inserted?: boolean;
}

export interface KgWalkPayload {
  rootIds: string[];
  nodes: KgWalkNode[];
  edges: KgWalkEdge[];
}

/**
 * #2045 — who a message is from: the agent the management layer routed the
 * turn to, or `system` for a notice. Stamped by the harness, never by a model.
 */
export type MessageSpeaker =
  | {
      kind: "agent";
      agentId: string;
      slug: string;
      displayName: string;
      avatarUrl?: string;
    }
  | { kind: "system" };

/**
 * ADR 0379 — what a consulted colleague answered in this turn. Its own
 * message under its own name, never part of the asking agent's answer.
 */
export interface MessageContribution {
  id: string;
  speaker: Extract<MessageSpeaker, { kind: "agent" }>;
  text: string;
  /** `failed`: `text` is the harness's line that the colleague could not answer. */
  status: "delivered" | "failed";
}

/** #2045 — a management-layer notice (agent disabled, not available, …). */
export interface MessageSystemNotice {
  code: string;
  text: string;
}

/** #2336 — a file a user message carried (display only; no storage key). */
export interface MessageUpload {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** #2336 (ADR-0310) — files the user attached to this message. */
  uploads?: MessageUpload[];
  /** #2045 — the speaker of an assistant message. */
  speaker?: MessageSpeaker;
  /** ADR 0379 — consulted colleagues' own messages of this turn. */
  contributions?: readonly MessageContribution[];
  /** #2045 — set when the message is (or ends with) a `system` notice. */
  systemNotice?: MessageSystemNotice;
  /** #133 (E9) — live plan DAG for this turn, streamed in as a `plan`
   *  annotation: present from the first event and re-emitted on every step
   *  change + replan. Persisted, so a reloaded session keeps the plan. */
  plan?: PlanSnapshot;
  /** Cross-session recall probe — plans/processes/insights the per-turn probe
   *  pulled from PRIOR sessions, streamed in as a `kg_recall` annotation
   *  before the answer. Persisted with the turn. */
  recalledContext?: RecalledContextSnapshot;
  /** KG-walk neighborhood this turn surfaced, streamed in as a `kg_graph`
   *  annotation. Drives the floating `<KgWalkPane>` animation. Persisted
   *  with the turn so a reloaded session keeps the walk. */
  kgWalk?: KgWalkPayload;
  /** KG-persisted Turn external_id (e.g. `turn:<sessionId>:<ts>`). Set
   *  from the orchestrator's `done` event when session-logging succeeded.
   *  Drives the save-as-memory affordance — without it there's no
   *  DERIVED_FROM anchor for a new MemorableKnowledge. */
  turnId?: string;
  /** Slice 4a — pre-classified suggestion from the Palaia-Excerpt-
   *  Extractor for this turn. Undefined when the extractor wasn't
   *  installed, the Haiku call failed, or the JSON couldn't be parsed
   *  — the save-as-memory modal then falls back to its 240-char
   *  prefill on the cleaned assistant answer. */
  palaiaExcerpt?: PalaiaExcerpt;
  /** Slice 4c — when this turn was auto-promoted (significance gate
   *  passed AND `KG_ACL_AUTO_PROMOTE=true`), carries the resulting MK
   *  external_id. The UI then renders an inline "Saved by Palaia"
   *  banner in place of the manual save-as-memory button. Cleared by
   *  the user's Discard action to allow re-saving. */
  autoPromotedMkId?: string;
  tools?: ToolEvent[];
  /** OB-77 — nudges emitted during this turn. Rendered after tools. */
  nudges?: NudgeEvent[];
  /** Mid-turn steering — user messages injected via `/chat/steer` while this
   *  turn was streaming, in arrival order. Rendered as inline "steered" chips
   *  so the trace shows where live input was folded in. Persisted with the
   *  turn. */
  steers?: string[];
  telemetry?: { tool_calls: number; iterations: number };
  /** Image URLs returned by orchestrator tools (e.g. render_diagram). */
  attachments?: DiagramAttachment[];
  /** Downloadable files returned by orchestrator tools (e.g. create_xlsx). */
  fileAttachments?: OutgoingFileAttachment[];
  /**
   * Set when the turn ended with an `ask_user_choice` Smart-Card request.
   * Cleared once the user clicks an option (or types a fresh message) so
   * the buttons disappear on re-renders of the chat history.
   */
  pendingClarifyingQuestion?: PendingClarifyingQuestion;
  /**
   * #544 W2-1 — set when the turn ended because an MCP tool needs mid-call user
   * input. Cleared once the user submits (or types a fresh message) so the form
   * disappears on re-renders of the chat history, exactly like
   * `pendingClarifyingQuestion`.
   */
  pendingMcpInput?: PendingMcpInput;
  /**
   * Refinement buttons attached below the answer (from `suggest_follow_ups`).
   * Cleared once the user commits to a follow-up or types a fresh message,
   * so old messages don't keep offering stale refinements.
   */
  followUpOptions?: FollowUpOption[];
  /**
   * Palaia capture-disclosure for this turn — what the orchestrator
   * persisted into the knowledge graph. Rendered as an expandable row by
   * `<CaptureDisclosure>`. Undefined when the capture-pipeline is inactive
   * or the turn was emitted by a pre-OB-71 build.
   */
  captureDisclosure?: CaptureDisclosure;
  /**
   * Privacy-Proxy receipt for this turn — what the `privacy.redact@1`
   * provider did to the outbound payload (detected, masked, routed).
   * Rendered as an expandable row by `<PrivacyReceiptCard>`. Undefined
   * when no privacy-shield plugin is installed.
   */
  privacyReceipt?: PrivacyReceipt;
  /**
   * #1573 — the key the receipt is stored under (`GET
   * /admin/receipts/:id`), from `done.receiptId`. Differs from `turnId`,
   * the session-log turn id. Absent when no receipt row was written.
   */
  receiptId?: string;
  /**
   * Fact check summary, folded in from `done.factCheck` (enforce mode)
   * or the `factCheck` event that follows `done` when the fact check is
   * enabled. Rendered by `<FactCheckBadge>`. Undefined when the fact check is
   * off or skipped the turn outright (a clarification card or a degraded
   * turn). Restored on a local reload — `coerceMessage` spreads unknown
   * fields through — and by the server-side mirror, whose `MessageSchema`
   * keeps a summary that fits its shape and drops one that does not.
   */
  factCheck?: FactCheckSummary;
  /**
   * `true` when the answer factCheck withheld this turn's answer in `enforce`
   * mode (`done.answerSource === 'fact-check-blocked'`): `content` is the
   * server's notice saying so, never the model's answer. The bubble renders
   * it under `<FactCheckBlockedNotice>`'s UI-localized heading. Kept by the
   * server-side mirror too.
   */
  factCheckBlocked?: true;
  /**
   * `true` when Privacy Shield v4 rendered this answer server-side from the
   * turn's tool results (`done.answerSource === 'privacy-render'`, not a
   * rendered failure): its rows are the source system's data, not text the
   * model wrote. `<SystemDataBadge>` marks it. Kept by the server-side
   * mirror too.
   */
  systemData?: true;
  /**
   * Privacy Shield v4 — real values in `content` that the LLM never saw,
   * resolved server-side behind the data-plane boundary. `<Markdown>`
   * highlights their occurrences in violet so the asker sees what was
   * protected. Undefined when the turn produced no server-materialized
   * answer or it exposed no masked field.
   */
  maskedValues?: readonly string[];
  /**
   * #332 Layer 1 (gap-closure) — which helper(s) were actually consulted
   * this turn, harness-sourced from the run-trace. Rendered as a compact
   * footer. Absent when no helper ran this turn.
   */
  agentsConsulted?: AgentConsultation[];
  /**
   * The answer-size level this answer was generated under (stream `done`).
   * Drives the "Kürzer" / "Mehr Details" re-ask buttons; absent on a
   * middleware that predates the field, which simply hides them.
   */
  answerVerbosity?: AnswerVerbosityInfo;
  error?: boolean;
  /** #1896 — the agent answered `NO_REPLY`: the turn ran, nothing to show.
   *  The chat renders no bubble for it. */
  silent?: true;
  /**
   * The person stopped this turn: `content` is the text written until then
   * (may be empty). The server keeps the mark and records the same text, with
   * a stop note, in the agent's memory.
   */
  stopped?: true;
  /**
   * #1094 — set when the turn ended DEGRADED: a tool call had already
   * committed a real side effect when a later step of the same turn threw, so
   * the side effect stands but no answer was ever generated. The turn is not
   * an `error` (that would make the next turn re-invoke the committed tool —
   * #506), and it must not render as an ordinary success either: the bubble
   * gets a warning heading over the server's notice (see
   * `TurnIncompleteNotice`). Restored on a local reload — `coerceMessage`
   * spreads unknown fields through. NOT carried by the server-side mirror:
   * its `MessageSchema` (middleware `routes/chatSessions.ts`) strips unknown
   * keys, and the mirror stores the expanded notice rather than the marker,
   * so `parseTurnIncomplete` cannot re-derive it — a mirror-restored degraded
   * turn shows the notice text without the warning heading.
   */
  degradedTurn?: {
    /** Distinct tool names that committed, in commit order. Not a call count. */
    committedTools: readonly string[];
    /** Token matching the `[orchestrator] turn failed (correlationId=…)` log
     *  line. Absent on middleware older than #1094. */
    correlationId?: string;
  };
  startedAt: number;
  finishedAt?: number;
  /**
   * #1071 — set by the SERVER on a scheduled routine's output it delivered
   * into this chat (no user turn produced it). Drives the "scheduled
   * routine" badge. The server keeps these across the client's whole-session
   * PUT and trusts the marker only from its own copy.
   */
  proactive?: {
    deliveredAt: number;
    routineId?: string;
    routineName?: string;
    /** Attachments the text-only web delivery had to drop. */
    droppedAttachments?: number;
    /** Kind of the interactive element the web delivery had to drop. */
    droppedInteractive?: string;
  };
  streaming?: boolean;
  /**
   * Theme E0+E1 liveness pulse — last `heartbeat` event from the route.
   * Drives the "Stream live · phase · iter · last activity" status row
   * shown under the assistant text while the turn is in flight.
   */
  liveness?: {
    sinceLastActivityMs: number;
    iteration: number;
    toolCallsThisIter: number;
    phase?: "thinking" | "streaming" | "tool_running" | "idle";
    tokensThisIter?: number;
  };
  /**
   * Theme E1 — last `tokensPerSec` from `stream_token_chunk`. Updates
   * sub-second so the rate display does not lag the 2s heartbeat.
   */
  tokensPerSec?: number;
  /**
   * Theme E1 — last `iteration_usage` snapshot. Drives the 🟢 cache-hit
   * indicator (when cacheReadInputTokens > 0).
   */
  lastUsage?: {
    inputTokens: number;
    cacheReadInputTokens: number;
  };
  /**
   * Turn-cumulative token usage, summed across every `iteration_usage`
   * snapshot of the turn (vs `lastUsage`, which is only the last iteration).
   * Drives the per-turn token-consumption readout in the message footer.
   */
  turnUsage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadInputTokens: number;
    cacheCreationInputTokens: number;
  };
  /**
   * The model this turn ran on, from the `done` event. Resolved by the
   * per-turn router (Haiku triage → Sonnet/Opus), or the agent default when
   * routing is off. Rendered as a small badge next to the token counts.
   */
  model?: string;
  /**
   * The decision model's verdict for this turn (e.g. TypeSafe Jev), from
   * the `done` event: decided BEFORE any model call whether a language model
   * is needed or one data source answers it. Untrusted shape — rendered
   * through `decisionBadgeView`. Rendered at the top of the assistant card.
   */
  fastLaneDecision?: unknown;
  /**
   * Per-turn Haiku-triage verdict, from the `turn_routing` event emitted at
   * turn start. Present only when model-routing is enabled. Rendered inline at
   * the top of the assistant card as soon as the classifier resolves.
   */
  routing?: {
    bucket: "simple" | "complex" | "fallback";
    classifierModel: string;
    model: string;
    /** #1033 — the turn hopped to the agent's fallback model/provider. */
    reason?: "provider_fallback";
    provider?: string;
  };
  /**
   * #2051 — per-turn working-mode verdict, from the `turn_working_mode` event
   * emitted at turn start. Present only when the Agent has one or more working
   * modes attached. `skillId: null` means the turn ran without a mode (the
   * agent's default behaviour). Shown in the answer's details row, never above
   * the message (§5.14), and never as a different name for the agent.
   */
  workingMode?: {
    bucket: "matched" | "none" | "fallback";
    classifierModel: string;
    skillId: string | null;
    modeName: string | null;
  };
}

/**
 * Phase A — pinned Agent for the session. Mirrors the server-side
 * `SessionConfigSnapshot` (US6) but only carries the routing key the
 * picker needs. Backend persists the full snapshot; we read just the
 * slug to drive the read-only label after pinning.
 */
export interface SessionAgentSnapshot {
  agentSlug: string;
  capturedAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  snapshot?: SessionAgentSnapshot;
  /**
   * #1071 — server clock of the chat's last explicit clear (`POST …/reset`).
   * Server-owned (a PUT cannot set it); read from the server copy, and
   * remembered locally for a clear this browser performed. Lets hydration
   * tell "cleared on another device, then a routine delivered" apart from
   * "this browser's turn never reached the server" (`reconcileNewerRemote`).
   */
  resetAt?: number;
  /**
   * #1071 — local-only (never sent): this browser renamed the chat and no PUT
   * carrying that title has succeeded yet. A routine delivery can make the
   * server copy newer while it still holds the OLD title; hydration keeps
   * (and re-pushes) the local title instead of silently reverting the rename.
   */
  titleUnsynced?: true;
  /**
   * #2461 — local-only (never sent): the installation that stored this chat.
   * Absent = no PUT of it succeeded yet, so hydration may catch it up.
   */
  ackedBy?: string;
}

interface SessionSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

const TITLE_MAX = 60;

export function newSessionId(): string {
  const rnd = globalThis.crypto?.randomUUID?.();
  if (rnd) return rnd;
  const ts = Date.now().toString(36);
  const suffix = Math.random().toString(36).slice(2, 10);
  return `id-${ts}-${suffix}`;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `newSessionId`'s shape when `crypto.randomUUID` is unavailable. */
const WEB_FALLBACK_ID_RE = /^id-[0-9a-z]+-[0-9a-z]+$/;
const SERVER_MESSAGE_ID_PREFIX = "srv-";

/**
 * A session the SERVER created by mirroring a non-web turn (a canvas, routine
 * or other channel chat whose scope passed the id regex) — never a
 * chat made in this UI. Mirrors the backend's `isServerMirroredSession`
 * (`@idaria/orchestrator`) rule for rule: the id is not one of ours (a UUID
 * or the `id-…` fallback) AND every message carries the mirror's `srv-` id —
 * every message written here has its own id, and an empty chat is one of
 * ours awaiting its first turn. Used by hydration to drop such a cached copy
 * instead of pushing it back to a server that has purged it.
 */
export function isServerMirroredSession(
  session: Pick<ChatSession, "id" | "messages">,
): boolean {
  if (UUID_RE.test(session.id) || WEB_FALLBACK_ID_RE.test(session.id))
    return false;
  if (session.messages.length === 0) return false;
  return session.messages.every((m) =>
    m.id.startsWith(SERVER_MESSAGE_ID_PREFIX),
  );
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * A chat's name from its first message, at most `TITLE_MAX` characters. It
 * counts and cuts by grapheme: a cut by UTF-16 unit can split an emoji and
 * leave a lone surrogate, which strict JSON parsers reject.
 */
export function deriveTitle(firstUserMessage: string | undefined): string {
  if (!firstUserMessage) return "Neuer Chat";
  const single = firstUserMessage.replace(/\s+/g, " ").trim();
  if (single.length === 0) return "Neuer Chat";
  const kept: string[] = [];
  for (const { segment } of graphemes.segment(single)) {
    kept.push(segment);
    if (kept.length > TITLE_MAX) {
      return `${kept.slice(0, TITLE_MAX - 1).join("")}…`;
    }
  }
  return single;
}

function emptySession(title = "Neuer Chat"): ChatSession {
  const now = Date.now();
  return {
    id: newSessionId(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

/**
 * Strip client-only flags before sending to the backend. `streaming` is UI
 * state, not persistent truth — if the tab closes mid-stream, the reloaded
 * view shouldn't re-animate dots forever.
 */
function sanitizeForPersist(session: ChatSession): ChatSession {
  return {
    ...session,
    messages: session.messages.map((m) => {
      const {
        streaming: _streaming,
        liveness: _liveness,
        tokensPerSec: _tokensPerSec,
        lastUsage: _lastUsage,
        ...rest
      } = m;
      return rest;
    }),
  };
}

function readLocalSessions(key: string): ChatSession[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    // Coerce rather than just filter: sessions persisted by an OLDER schema
    // (e.g. a message without `content`) used to pass the top-level guard yet
    // crash the render on `message.content.length`. Normalising on read keeps
    // stale localStorage from taking the whole app down with the browser's
    // cryptic "This page couldn't load" page (there's no SSR error to log).
    return parsed
      .map(coerceSession)
      .filter((s): s is ChatSession => s !== null);
  } catch {
    return [];
  }
}

/**
 * Coerce an untrusted value (old localStorage, a backend response from a
 * different build) into a render-safe ChatSession, or null when it lacks the
 * identity fields. Every field the UI reads with `.length` / `.map` / `for…of`
 * is guaranteed present with a safe default. The complement of the optimistic
 * `as ChatSession` casts that previously trusted these inputs blindly.
 */
export function coerceSession(v: unknown): ChatSession | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as Record<string, unknown>;
  if (typeof s["id"] !== "string") return null;
  const now = Date.now();
  const messages = Array.isArray(s["messages"])
    ? (s["messages"] as unknown[])
        .map(coerceMessage)
        .filter((m): m is Message => m !== null)
    : [];
  const session: ChatSession = {
    id: s["id"],
    title: typeof s["title"] === "string" ? s["title"] : "Neuer Chat",
    createdAt: typeof s["createdAt"] === "number" ? s["createdAt"] : now,
    updatedAt: typeof s["updatedAt"] === "number" ? s["updatedAt"] : now,
    messages,
  };
  const snapshot = s["snapshot"];
  if (
    typeof snapshot === "object" &&
    snapshot !== null &&
    typeof (snapshot as Record<string, unknown>)["agentSlug"] === "string"
  ) {
    session.snapshot = snapshot as SessionAgentSnapshot;
  }
  if (typeof s["resetAt"] === "number") session.resetAt = s["resetAt"];
  if (s["titleUnsynced"] === true) session.titleUnsynced = true;
  if (typeof s["ackedBy"] === "string" && s["ackedBy"].length > 0)
    session.ackedBy = s["ackedBy"];
  return session;
}

/**
 * Coerce an untrusted message into a render-safe shape. Drops entries without
 * an id; defaults `content` to '' and the array-typed fields the UI iterates
 * (`tools`, `nudges`, …) to [] when a stale/foreign payload carries a non-array
 * there. Unknown extra fields are preserved.
 */
function coerceMessage(v: unknown): Message | null {
  if (typeof v !== "object" || v === null) return null;
  const m = v as Record<string, unknown>;
  if (typeof m["id"] !== "string") return null;
  const arrayFields = [
    "tools",
    "nudges",
    "attachments",
    "fileAttachments",
    "followUpOptions",
    "maskedValues",
    "uploads",
  ] as const;
  const arrayDefaults: Record<string, unknown[]> = {};
  for (const key of arrayFields) {
    if (m[key] !== undefined && !Array.isArray(m[key])) arrayDefaults[key] = [];
  }
  return {
    ...(m as unknown as Message),
    id: m["id"],
    role: m["role"] === "assistant" ? "assistant" : "user",
    content: typeof m["content"] === "string" ? m["content"] : "",
    startedAt: typeof m["startedAt"] === "number" ? m["startedAt"] : Date.now(),
    ...arrayDefaults,
  };
}

function writeLocalSessions(key: string, sessions: ChatSession[]): void {
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify(sessions.map(sanitizeForPersist)),
    );
  } catch (err) {
    console.warn("[chat-sessions] localStorage write failed:", err);
  }
}

/**
 * #1071 — persist a routine-delivery fold into the ONE stored chat it
 * belongs to, re-reading localStorage first: another tab may have written
 * newer turns (or deleted chats) since this tab loaded. A chat that is not
 * stored (deleted in another tab) stays gone.
 */
function persistFoldLocally(
  key: string,
  id: string,
  remote: ChatSession,
): void {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    const stored: unknown[] = parsed;
    const at = stored.findIndex(
      (v) =>
        typeof v === "object" &&
        v !== null &&
        (v as { id?: unknown }).id === id,
    );
    const current = at === -1 ? null : coerceSession(stored[at]);
    if (!current) return;
    const folded = foldIntoStored(current, remote);
    if (!folded) return;
    const next = [...stored];
    next[at] = sanitizeForPersist(folded);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch (err) {
    console.warn("[chat-sessions] localStorage fold write failed:", err);
  }
}

interface RemoteList {
  sessions: SessionSummary[];
  /** #2461 — `null` when the kernel names no installation (pre-#2461). */
  identity: ChatCacheIdentity | null;
}

async function fetchRemoteSummaries(): Promise<RemoteList> {
  const res = await fetch("/bot-api/chat/sessions");
  if (!res.ok) throw new Error(`GET sessions: HTTP ${String(res.status)}`);
  const body = (await res.json()) as { sessions?: SessionSummary[] };
  return {
    sessions: Array.isArray(body.sessions) ? body.sessions : [],
    identity: identityFromList(body),
  };
}

/** #2461 — the kernel refused a write meant for another installation. */
class InstanceMismatchError extends Error {
  constructor() {
    super("PUT session: the server is another installation");
    this.name = "InstanceMismatchError";
  }
}

/**
 * A PUT came back from another installation or account than this page's
 * cache belongs to (the address now serves a reinstalled instance, or another
 * tab signed in as someone else). Reload, so the page hydrates against what
 * it talks to; the old cache is never pushed here. Rate-limited per tab.
 */
function reloadForOtherIdentity(): void {
  if (!mayReloadForIdentity(window.sessionStorage)) return;
  console.warn(
    "[chat-sessions] the server is another installation or account than this page's chat cache; reloading",
  );
  window.location.reload();
}

/** What a successful PUT answered. */
interface PutResult {
  stored: ChatSession | null;
  /** The installation that stored it, when the kernel names one. */
  ackedBy: string | null;
  /** The account it was stored for, when the kernel names one. */
  accountId: string | null;
}

async function fetchRemoteSession(id: string): Promise<ChatSession | null> {
  const res = await fetch(`/bot-api/chat/sessions/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET session: HTTP ${String(res.status)}`);
  // Coerce: a session persisted by a different build can arrive with a
  // drifted message shape; normalising here keeps it from crashing the render.
  return coerceSession(await res.json());
}

/**
 * Upserts a session. Resolves to the document the server stored — since
 * #1071 the server MERGES (it keeps routine deliveries the body lacks) — or
 * `null` when the response carries no readable session.
 */
async function putRemoteSession(
  session: ChatSession,
  instanceId: string | null,
): Promise<PutResult> {
  const { titleUnsynced: _localOnly, ackedBy: _localAck, ...sent } = session;
  const payload = sanitizeForPersist(sent);
  const res = await fetch(
    `/bot-api/chat/sessions/${encodeURIComponent(session.id)}`,
    {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        ...(instanceId ? { [CHAT_INSTANCE_HEADER]: instanceId } : {}),
      },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 409 && text.includes("instance_mismatch")) {
      reloadForOtherIdentity();
      throw new InstanceMismatchError();
    }
    throw new Error(`PUT session: HTTP ${String(res.status)} ${text}`);
  }
  const body: unknown = await res.json().catch(() => null);
  if (typeof body !== "object" || body === null)
    return { stored: null, ackedBy: null, accountId: null };
  const b = body as {
    session?: unknown;
    instanceId?: unknown;
    accountId?: unknown;
  };
  const named = (v: unknown): string | null =>
    typeof v === "string" && v.length > 0 ? v : null;
  return {
    stored: coerceSession(b.session),
    ackedBy: named(b.instanceId),
    accountId: named(b.accountId),
  };
}

/**
 * Resets a chat on the server: drops its messages — turns AND routine
 * deliveries; since #1071 the only explicit clear — and rotates the
 * chat pointer so the agent's next turn starts a fresh turn-chain.
 * Memory and Knowledge-Graph entries are NOT touched. A chat the server
 * never stored has nothing to clear (`null`). Otherwise resolves to the
 * server's `resetAt` stamp, or `null` when the answer carries none.
 */
async function resetRemoteSession(id: string): Promise<number | null> {
  const res = await fetch(
    `/bot-api/chat/sessions/${encodeURIComponent(id)}/reset`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`POST reset: HTTP ${String(res.status)}`);
  const body: unknown = await res.json().catch(() => null);
  const resetAt =
    typeof body === "object" && body !== null
      ? (body as { resetAt?: unknown }).resetAt
      : undefined;
  return typeof resetAt === "number" ? resetAt : null;
}

/** `resetRemoteSession`, retried once; `undefined` when both attempts failed. */
async function resetRemoteSessionWithRetry(
  id: string,
): Promise<number | null | undefined> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await resetRemoteSession(id);
    } catch (err) {
      console.warn(
        `[chat-sessions] clear reset attempt ${String(attempt)} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return undefined;
}

/**
 * #1071 — how far a clear reached.
 * - `'partial'`: the chat is cleared in this browser, but the server reset
 *   failed. The server may still hold the whole chat (when the PUT
 *   that follows failed too) or at least its routine deliveries, which come
 *   back on the next re-read.
 * - `'not_loaded'`: this tab holds no such chat — nothing was cleared and
 *   nothing was sent.
 */
export type ClearOutcome = "cleared" | "partial" | "not_loaded";

/**
 * #1757 — the active routines that deliver into a chat, named before the chat
 * is deleted. Empty when the server cannot tell (no routines feature, error):
 * the close still asks, only without names.
 */
/**
 * #1757 — the routines that deliver into a chat. `null` means the lookup
 * failed: the caller must not read that as "no routines".
 */
export async function fetchChatRoutines(
  id: string,
): Promise<ReadonlyArray<{ id: string; name: string }> | null> {
  try {
    const res = await fetch(
      `/bot-api/chat/sessions/${encodeURIComponent(id)}/routines`,
    );
    // A chat the server never saw has no routines.
    if (res.status === 404) return [];
    if (!res.ok) return null;
    const body = (await res.json()) as {
      routines?: Array<{ id: string; name: string }>;
    };
    return Array.isArray(body.routines) ? body.routines : null;
  } catch {
    return null;
  }
}

/**
 * The generated files of a deleted chat the server could not delete yet; it
 * retries them on its own. Read from the `generated_files_pending` warning of
 * the delete answer, 0 when there is none or the body has another shape.
 */
export function pendingFilesOf(body: unknown): number {
  if (typeof body !== "object" || body === null) return 0;
  const { warnings } = body as { warnings?: unknown };
  if (!Array.isArray(warnings)) return 0;
  for (const warning of warnings as unknown[]) {
    if (typeof warning !== "object" || warning === null) continue;
    const { code, params } = warning as { code?: unknown; params?: unknown };
    if (code !== "generated_files_pending") continue;
    const raw =
      typeof params === "object" && params !== null
        ? (params as { count?: unknown }).count
        : undefined;
    const count = Number(raw);
    return Number.isInteger(count) && count > 0 ? count : 0;
  }
  return 0;
}

/** Resolves to the generated files the server could not delete yet. */
async function deleteRemoteSession(id: string): Promise<number> {
  const res = await fetch(`/bot-api/chat/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (res.status === 404) return 0;
  if (!res.ok) {
    throw new Error(`DELETE session: HTTP ${String(res.status)}`);
  }
  return pendingFilesOf(await res.json().catch(() => null));
}

export interface DeletedPendingFiles {
  count: number;
  id: number;
}

/** `deleteRemoteSession`, retried once; `null` when both attempts failed. */
async function deleteRemoteSessionWithRetry(id: string): Promise<number | null> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await deleteRemoteSession(id);
    } catch (err) {
      console.warn(
        `[chat-sessions] delete attempt ${String(attempt)} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return null;
}

/**
 * #129 — how far a delete reached.
 * - `'failed'`: the server could not delete the chat (both attempts failed).
 *   The chat stays in the list, so the page can say so and the user can try
 *   again later.
 */
export type DeleteOutcome = "deleted" | "failed";

export interface UseChatSessionsResult {
  sessions: ChatSession[];
  activeId: string;
  activeSession: ChatSession;
  hydrating: boolean;
  createSession(): ChatSession;
  deleteSession(id: string): Promise<DeleteOutcome>;
  /**
   * Generated files of the last deleted chat that the server deletes later;
   * `null` when there is nothing to tell. The chat page shows it once; `id`
   * is new for every deletion, so equal counts still start a new notice.
   */
  deletedPendingFiles: DeletedPendingFiles | null;
  dismissDeletedPendingFiles(): void;
  renameSession(id: string, title: string): Promise<void>;
  setActive(id: string): void;
  clearMessages(id: string): Promise<ClearOutcome>;
  mutateById(
    sessionId: string,
    mutator: (session: ChatSession) => ChatSession,
  ): void;
  persistById(sessionId: string): void;
  /**
   * #1071 — re-read one chat from the server and fold in routine deliveries
   * appended since hydration (additive, never PUTs). The chat page calls it on
   * mount, after hydration and whenever the active chat changes.
   */
  refreshProactive(sessionId: string): void;
}

/**
 * Owns session state for the chat page. Hydrates from localStorage, then
 * reconciles with the backend. All mutations are optimistic; backend writes
 * are fire-and-forget with error logging.
 */
export function useChatSessions(): UseChatSessionsResult {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [hydrating, setHydrating] = useState(true);

  // Latest committed sessions, for async actions that must build a request
  // body from state (a value captured inside a `setSessions` updater is only
  // there when React runs the updater eagerly, which it does not guarantee).
  const sessionsRef = useRef<ChatSession[]>(sessions);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  // #1071 — a PUT carrying `title` succeeded: a rename to that title is on the
  // server now (`titleUnsynced`). A title changed again since stays unsynced.
  const settleTitle = useCallback((id: string, title: string): void => {
    setSessions((prev) => {
      const at = prev.findIndex(
        (s) => s.id === id && s.titleUnsynced === true && s.title === title,
      );
      if (at === -1) return prev;
      const { titleUnsynced: _synced, ...settled } = prev[at] as ChatSession;
      return prev.map((s, i) => (i === at ? settled : s));
    });
  }, []);

  // #2461 — the installation + account this page's cache belongs to. Set
  // once by hydration; `null` while unknown (no list answer and no identity
  // confirmed before, or a kernel that names none): nothing is cached then.
  const identityRef = useRef<ChatCacheIdentity | null>(null);
  const cacheKeysRef = useRef<ReturnType<typeof chatCacheKeys> | null>(null);

  // #53 — a sign-out clears the cache; from then on this page writes none,
  // also not from a debounced write or a hydration still under way.
  const releasedRef = useRef(false);
  useEffect(() => {
    const release = () => {
      releasedRef.current = true;
      cacheKeysRef.current = null;
    };
    // Another tab signed out or another account took over: the cache this
    // page writes was removed there, and must not come back from here.
    const onStorage = (event: StorageEvent) => {
      const keys = cacheKeysRef.current;
      if (!keys || event.storageArea !== window.localStorage) return;
      if (event.key === null) release();
      else if (event.key === keys.sessions && event.newValue === null)
        release();
    };
    window.addEventListener(CHAT_CACHE_RELEASE_EVENT, release);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHAT_CACHE_RELEASE_EVENT, release);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // #2461 — a PUT the installation acknowledged: remember who stored the chat,
  // so hydration never pushes it back once the server no longer has it.
  const markAcked = useCallback((id: string, ackedBy: string): void => {
    setSessions((prev) => {
      const at = prev.findIndex((s) => s.id === id && s.ackedBy !== ackedBy);
      if (at === -1) return prev;
      return prev.map((s, i) => (i === at ? { ...s, ackedBy } : s));
    });
  }, []);

  // Every PUT goes through here: it names the installation the cache belongs
  // to and records the acknowledgement. Resolves to the stored document.
  const putChat = useCallback(
    async (session: ChatSession): Promise<ChatSession | null> => {
      const identity = identityRef.current;
      const { stored, ackedBy, accountId } = await putRemoteSession(
        session,
        identity?.instanceId ?? null,
      );
      if (!identity) return stored;
      // Stored for another account (another tab signed in as someone else):
      // not this cache's chat — reload instead of recording it here.
      if (accountId !== null && accountId !== identity.accountId) {
        reloadForOtherIdentity();
        return stored;
      }
      if (ackedBy !== null && ackedBy === identity.instanceId)
        markAcked(session.id, ackedBy);
      return stored;
    },
    [markAcked],
  );

  const persistFold = useCallback((id: string, remote: ChatSession): void => {
    const keys = cacheKeysRef.current;
    if (keys) persistFoldLocally(keys.sessions, id, remote);
  }, []);

  useEffect(() => {
    if (hydrating) return;
    const keys = cacheKeysRef.current;
    if (!keys) return;
    try {
      window.localStorage.setItem(keys.active, activeId);
    } catch {
      /* quota/privacy mode — ignore */
    }
  }, [activeId, hydrating]);

  // Hydrate once on mount: ask the server which installation and account
  // this is (#2461) → read that cache → merge with remote summaries → fetch
  // any remote-only / remote-newer full sessions.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      let remote: Awaited<ReturnType<typeof fetchRemoteSummaries>> | null =
        null;
      try {
        remote = await fetchRemoteSummaries();
      } catch (err) {
        console.warn(
          "[chat-sessions] remote list failed, showing no cached chats:",
          err instanceof Error ? err.message : err,
        );
      }
      if (cancelled || releasedRef.current) return;

      // #2461 — the cache of exactly this installation and account, known
      // only from a list answer. Without one (server unreachable or failing,
      // or a kernel that names no installation) no cache is read: it could
      // be another installation's or another account's.
      const identity = remote?.identity ?? null;
      const keys = identity ? chatCacheKeys(identity) : null;
      identityRef.current = identity;
      cacheKeysRef.current = keys;

      let local = keys ? readLocalSessions(keys.sessions) : [];
      let legacyActive: string | null = null;
      if (remote && identity && keys) {
        removeOtherChatCaches(window.localStorage, identity);
        // #2461 — the cache from before: only chats this server already
        // stores for this account are taken over; the rest goes, unpushed.
        // The taken-over chats are written to the new cache before the old
        // keys go, so an interrupted hydration loses nothing.
        const legacy = readLocalSessions(LEGACY_SESSIONS_KEY);
        if (legacy.length > 0) {
          const adopted = adoptLegacyChats(
            legacy,
            new Set(remote.sessions.map((s) => s.id)),
            identity.instanceId,
          );
          const cached = new Set(local.map((s) => s.id));
          local = [...local, ...adopted.filter((s) => !cached.has(s.id))];
          writeLocalSessions(keys.sessions, local);
        }
        try {
          legacyActive = window.localStorage.getItem(LEGACY_ACTIVE_KEY);
          window.localStorage.removeItem(LEGACY_SESSIONS_KEY);
          window.localStorage.removeItem(LEGACY_ACTIVE_KEY);
          window.localStorage.removeItem(LEGACY_SCOPE_KEY);
        } catch {
          /* storage blocked — nothing to migrate either */
        }
      }

      const readStoredActive = (): string => {
        try {
          return (
            (keys ? window.localStorage.getItem(keys.active) : null) ??
            legacyActive ??
            ""
          );
        } catch {
          return "";
        }
      };

      // Show this installation's cache right away; the reconcile below
      // replaces it.
      if (local.length > 0) {
        setSessions(local);
        const storedActive = readStoredActive();
        setActiveId(
          local.find((s) => s.id === storedActive)?.id ?? local[0]?.id ?? "",
        );
      }

      // PUTs of the reconcile start only after its result is committed, so
      // the acknowledgement they record lands on the merged state.
      const pushes: Array<() => void> = [];
      const remoteSummaries = remote?.sessions ?? [];
      const ackedBy = identity?.instanceId;
      const acked = (session: ChatSession): ChatSession =>
        ackedBy ? { ...session, ackedBy } : session;

      const localById = new Map(local.map((s) => [s.id, s]));
      const remoteById = new Map(remoteSummaries.map((s) => [s.id, s]));

      // For every ID on either side, decide which source wins and fetch full
      // bodies where needed.
      const allIds = new Set<string>([
        ...localById.keys(),
        ...remoteById.keys(),
      ]);
      const merged: ChatSession[] = [];

      for (const id of allIds) {
        const l = localById.get(id);
        const r = remoteById.get(id);
        if (l && r) {
          if (r.updatedAt > l.updatedAt) {
            try {
              const remoteCopy = await fetchRemoteSession(id);
              // #1071 — a routine delivery makes the server copy newer, but
              // that copy lacks every client-only message field (and maybe
              // turns whose PUT failed); fold the delivery into the local
              // chat instead of replacing it, and heal a lagging backend.
              if (!remoteCopy) {
                merged.push(acked(l));
              } else {
                const { session: reconciled, pushLocal } = reconcileNewerRemote(
                  l,
                  remoteCopy,
                );
                merged.push(acked(reconciled));
                if (pushLocal) {
                  // The local copy keeps its older clock so a failed push is
                  // retried by the next hydration; the pushed copy carries
                  // the server's, so the catch-up never winds it back.
                  pushes.push(() => {
                    putChat({
                      ...reconciled,
                      updatedAt: Math.max(reconciled.updatedAt, r.updatedAt),
                    })
                      .then(() => {
                        settleTitle(id, reconciled.title);
                      })
                      .catch((err: unknown) => {
                        console.warn(
                          "[chat-sessions] backend catch-up put failed:",
                          err instanceof Error ? err.message : err,
                        );
                      });
                  });
                }
              }
            } catch (err) {
              console.warn(
                `[chat-sessions] failed to read newer server copy of ${id}, keeping the local one:`,
                err instanceof Error ? err.message : err,
              );
              merged.push(acked(l));
            }
          } else {
            merged.push(acked(l));
            // Backend is behind — push our copy once (don't block hydration).
            if (l.updatedAt > r.updatedAt) {
              pushes.push(() => {
                putChat(l)
                  .then(() => {
                    settleTitle(id, l.title);
                  })
                  .catch((err: unknown) => {
                    console.warn(
                      "[chat-sessions] backend catch-up put failed:",
                      err instanceof Error ? err.message : err,
                    );
                  });
              });
            }
          }
        } else if (r) {
          try {
            const remoteCopy = await fetchRemoteSession(id);
            if (remoteCopy) merged.push(acked(remoteCopy));
          } catch (err) {
            console.warn(
              `[chat-sessions] failed to fetch remote-only session ${id}:`,
              err instanceof Error ? err.message : err,
            );
          }
        } else if (l) {
          // A server-mirrored transcript (canvas / routine turns the server
          // once wrote into the chat store) that this browser cached before
          // the server purged it: it was never a chat made here — drop it
          // instead of pushing it back.
          if (isServerMirroredSession(l)) continue;
          if (localOnlyAction(l) === "drop") {
            // #2461 — acknowledged once and not listed now. Only a 404 means
            // gone (deleted elsewhere, purged, lost with a restore): drop it,
            // never push it back. A list can also skip an unreadable file;
            // then the local copy stays, unpushed.
            try {
              if ((await fetchRemoteSession(id)) === null) continue;
            } catch (err) {
              console.warn(
                `[chat-sessions] could not check unlisted session ${id}, keeping it unpushed:`,
                err instanceof Error ? err.message : err,
              );
            }
            merged.push(l);
            continue;
          }
          merged.push(l);
          pushes.push(() => {
            putChat(l).catch((err: unknown) => {
              console.warn(
                "[chat-sessions] initial put of local session failed:",
                err instanceof Error ? err.message : err,
              );
            });
          });
        }
      }

      if (cancelled || releasedRef.current) return;

      if (merged.length === 0) {
        const initial = emptySession();
        setSessions([initial]);
        setActiveId(initial.id);
        // Only against a server that answered: an unreachable one gets the
        // chat with its first turn.
        if (remote) {
          putChat(initial).catch(() => {
            /* the debounced local write still captures it */
          });
        }
      } else {
        merged.sort((a, b) => b.updatedAt - a.updatedAt);
        setSessions(merged);
        const storedActive = readStoredActive();
        const nextActive =
          merged.find((s) => s.id === storedActive)?.id ?? merged[0]?.id ?? "";
        setActiveId(nextActive);
      }

      setHydrating(false);
      for (const push of pushes) push();
    })();

    return () => {
      cancelled = true;
    };
  }, [settleTitle, putChat]);

  const createSession = useCallback((): ChatSession => {
    const s = emptySession();
    setSessions((prev) => [s, ...prev]);
    setActiveId(s.id);
    putChat(s).catch((err: unknown) => {
      console.warn(
        "[chat-sessions] create PUT failed:",
        err instanceof Error ? err.message : err,
      );
    });
    return s;
  }, [putChat]);

  const persistQueueRef = useRef<Set<string>>(new Set());
  const [persistTick, setPersistTick] = useState(0);
  // Completion PUTs wait while a delete is in flight: dropped on success, or
  // flushed if the chat stays after both attempts fail.
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const deferredPersistIdsRef = useRef<Set<string>>(new Set());

  const persistById = useCallback((sessionId: string): void => {
    persistQueueRef.current.add(sessionId);
    setPersistTick((n) => n + 1);
  }, []);

  // #129 — the server deletes first: the chat only leaves the list once the
  // DELETE succeeded (or the server answered 404). When it fails twice, the
  // chat stays and the caller hears `'failed'`, so a reload cannot bring it
  // back as a server-only chat and the user can try again later.
  const [deletedPendingFiles, setDeletedPendingFiles] =
    useState<DeletedPendingFiles | null>(null);
  const deletionNoticeSeq = useRef(0);
  const dismissDeletedPendingFiles = useCallback(
    () => setDeletedPendingFiles(null),
    [],
  );

  const deleteSession = useCallback(
    async (id: string): Promise<DeleteOutcome> => {
      deletingIdsRef.current.add(id);
      const pending = await deleteRemoteSessionWithRetry(id);
      if (pending === null) {
        deletingIdsRef.current.delete(id);
        if (deferredPersistIdsRef.current.delete(id)) {
          persistQueueRef.current.add(id);
          setPersistTick((n) => n + 1);
        }
        console.warn(
          `[chat-sessions] delete of ${id} failed twice; the chat stays in the list`,
        );
        return "failed";
      }
      deletingIdsRef.current.delete(id);
      deferredPersistIdsRef.current.delete(id);
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (next.length === 0) {
          const fresh = emptySession();
          setActiveId(fresh.id);
          putChat(fresh).catch(() => {
            /* ignore */
          });
          return [fresh];
        }
        setActiveId((current) => {
          if (current !== id) return current;
          return next[0]?.id ?? "";
        });
        return next;
      });
      if (pending > 0) {
        deletionNoticeSeq.current += 1;
        setDeletedPendingFiles({
          count: pending,
          id: deletionNoticeSeq.current,
        });
      }
      return "deleted";
    },
    [putChat],
  );

  // #1071 — re-read / fold / clear-epoch / visibility logic for routine
  // deliveries (see `chatProactiveRefresh.ts`).
  const resolvedActiveId =
    sessions.find((s) => s.id === activeId)?.id ?? sessions[0]?.id ?? "";
  const {
    clearEpochOf,
    beginClear,
    endClear,
    foldProactive,
    refreshProactive,
    isFoldOnlyChange,
  } = useProactiveRefresh({
    setSessions,
    hydrating,
    activeId: resolvedActiveId,
    fetchSession: fetchRemoteSession,
    persistFold,
  });

  // Debounced localStorage writes: streaming a long answer triggers many
  // state updates. `lastSeenRef` is the array this effect last saw,
  // `localDirtyRef` says a whole-array write (a local edit) is pending.
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSeenRef = useRef<ChatSession[] | null>(null);
  const localDirtyRef = useRef(false);
  useEffect(() => {
    if (hydrating) return;
    const prev = lastSeenRef.current;
    lastSeenRef.current = sessions;
    // #1071 — a change made of routine-delivery folds alone is already
    // persisted into its one stored chat (`persistFoldLocally`). Writing the
    // whole array here would let a stale tab that merely regained focus
    // overwrite what other tabs stored since, and bring back chats they
    // deleted. A pending local edit is still written whole, as before.
    if (
      prev !== null &&
      !localDirtyRef.current &&
      isFoldOnlyChange(prev, sessions)
    )
      return;
    localDirtyRef.current = true;
    if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      localDirtyRef.current = false;
      const keys = cacheKeysRef.current;
      if (keys) writeLocalSessions(keys.sessions, sessions);
    }, 250);
    return () => {
      if (persistTimerRef.current !== null)
        clearTimeout(persistTimerRef.current);
    };
  }, [sessions, hydrating, isFoldOnlyChange]);

  // #1071 — clearing is EXPLICIT on the server (`POST …/reset`): an empty
  // `messages` array in a PUT no longer means "clear", since a rename of a
  // cleared chat or a stale tab's catch-up PUTs exactly that and dropped
  // routine deliveries the user never saw. The PUT that follows keeps the
  // server copy in sync with the local one (title, snapshot, …) and creates
  // it when the server never had it. The body is built from committed state
  // (`sessionsRef`), not from inside a `setSessions` updater.
  //
  // The reset is retried once. When it still fails, the chat is cleared here
  // but the server keeps its routine deliveries (the PUT that follows replaces
  // only the turns — and when the server is unreachable, that PUT fails too
  // and the server keeps the whole chat). Deliveries come back on the
  // next re-read — the result says so (`'partial'`) and the chat page tells
  // the user.
  const clearMessages = useCallback(
    async (id: string): Promise<ClearOutcome> => {
      // Nothing is folded into this chat while the reset runs, and a server
      // copy requested before it completed is stale (`beginClear`/`endClear`).
      beginClear(id);
      const current = sessionsRef.current.find((s) => s.id === id);
      const updatedAt = Date.now();
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, messages: [], updatedAt } : s)),
      );
      if (!current) {
        endClear(id);
        console.warn(
          `[chat-sessions] clear: session ${id} is not loaded; nothing sent to the server`,
        );
        return "not_loaded";
      }
      let resetAt: number | null | undefined;
      try {
        resetAt = await resetRemoteSessionWithRetry(id);
      } finally {
        endClear(id);
      }
      if (resetAt === undefined) {
        console.warn(
          `[chat-sessions] clear: reset of ${id} failed twice; clearing the turns only — routine deliveries stay on the server`,
        );
      } else if (resetAt !== null) {
        // Remember the reset this browser performed: a later hydration then
        // knows it is not news from another device (`reconcileNewerRemote`).
        setSessions((prev) =>
          prev.map((s) => (s.id === id ? { ...s, resetAt } : s)),
        );
      }
      try {
        await putChat({ ...current, messages: [], updatedAt });
        settleTitle(id, current.title);
      } catch (err) {
        console.warn(
          "[chat-sessions] clear PUT failed:",
          err instanceof Error ? err.message : err,
        );
      }
      return resetAt === undefined ? "partial" : "cleared";
    },
    [beginClear, endClear, settleTitle, putChat],
  );

  // #617 — mutation is addressed by session id, never by "whatever is active".
  // A background turn (the user switched chat tabs while it was streaming)
  // must fold its events into its OWN session. Note the empty dep array: the
  // callback closes over nothing, so its identity is stable for the lifetime
  // of the hook and a long-running stream closure can never go stale.
  const mutateById = useCallback(
    (
      sessionId: string,
      mutator: (session: ChatSession) => ChatSession,
    ): void => {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? mutator(s) : s)),
      );
    },
    [],
  );

  const renameSession = useCallback(
    async (id: string, title: string): Promise<void> => {
      const trimmed = title.trim().length === 0 ? "Neuer Chat" : title.trim();
      const epoch = clearEpochOf(id);
      const current = sessionsRef.current.find((s) => s.id === id);
      if (!current) return;
      const updatedAt = Date.now();
      setSessions((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, title: trimmed, updatedAt, titleUnsynced: true }
            : s,
        ),
      );
      try {
        // #1071 — the server keeps routine deliveries this copy lacks (even
        // when it holds no messages at all) and answers with the merged
        // document; fold those deliveries in so the renamed chat shows them.
        const stored = await putChat({
          ...current,
          title: trimmed,
          updatedAt,
        });
        settleTitle(id, trimmed);
        if (stored) foldProactive(id, stored, epoch);
      } catch (err) {
        console.warn(
          "[chat-sessions] rename PUT failed:",
          err instanceof Error ? err.message : err,
        );
      }
    },
    [clearEpochOf, foldProactive, settleTitle, putChat],
  );

  // #617 — commit-ordered persistence. A background turn is followed by no
  // corrective user turn in its session, so the PUT it fires from the stream
  // runner's `finally` is the FINAL persisted state; reading the snapshot from
  // an effect-synced ref would write state that predates the `done` fold.
  // Instead `persistById` only enqueues, and the effect below drains the queue
  // against the `sessions` value from render scope — i.e. state that has
  // already committed. Deliberately NOT resolved inside a `setSessions`
  // updater: that is a side effect in a function React may double-invoke, and
  // it conflicts with the React-Compiler `immutability` rule.
  useEffect(() => {
    if (persistQueueRef.current.size === 0) return;
    const queued = [...persistQueueRef.current];
    persistQueueRef.current.clear();
    for (const id of queued) {
      if (deletingIdsRef.current.has(id)) {
        deferredPersistIdsRef.current.add(id);
        continue;
      }
      const snapshot = sessions.find((s) => s.id === id);
      // Deleted or cleared while the turn was still in flight. Dropping the
      // PUT is what keeps a late background turn from resurrecting a session
      // the user already threw away.
      if (!snapshot) continue;
      const epoch = clearEpochOf(id);
      putChat(snapshot)
        .then((stored) => {
          settleTitle(id, snapshot.title);
          // #1071 — the server merges the PUT with routine deliveries it
          // appended meanwhile and answers with the stored document.
          if (stored) foldProactive(id, stored, epoch);
        })
        .catch((err: unknown) => {
          console.warn(
            "[chat-sessions] persistById failed:",
            err instanceof Error ? err.message : err,
          );
        });
    }
  }, [
    persistTick,
    sessions,
    foldProactive,
    clearEpochOf,
    settleTitle,
    putChat,
  ]);

  // Always return *some* active session so the caller doesn't have to guard.
  // Build an ephemeral empty one during the brief hydrating window.
  const activeSession =
    sessions.find((s) => s.id === activeId) ??
    (sessions[0] as ChatSession | undefined) ??
    emptySession();

  return {
    sessions,
    activeId: activeSession.id,
    activeSession,
    hydrating,
    createSession,
    deleteSession,
    deletedPendingFiles,
    dismissDeletedPendingFiles,
    renameSession,
    setActive: setActiveId,
    clearMessages,
    mutateById,
    persistById,
    refreshProactive,
  };
}
