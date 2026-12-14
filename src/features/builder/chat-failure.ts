import { ApiError } from "@/lib/core/api";
import { extractProviderErrorMessage } from "@/lib/core/provider-error-message";

/** What went wrong in a chat turn, sorted by what the administrator can do. */
export type ChatFailure =
  | { kind: "llm_missing" }
  | { kind: "privacy_shield" }
  | { kind: "provider"; message: string | null }
  | { kind: "not_registered"; message: string }
  | { kind: "resume"; message: string }
  | { kind: "timeout" }
  | { kind: "connection"; message: string }
  | { kind: "choice"; error: unknown }
  /** The draft was busy: the message was not sent, the pane follows the running turn. */
  | { kind: "busy" }
  | { kind: "stop_failed"; error: unknown }
  | { kind: "api"; error: ApiError }
  | { kind: "unknown" };

const LLM_MISSING = "builder.llm_access_missing";
const PRIVACY_SHIELD = "builder.privacy_shield_required";
/** #2214 — the administrator pressed Stop; the turn ended as asked. */
export const TURN_STOPPED = "builder.turn_stopped";
const TURN_TIMEOUT = "builder.turn_timeout";

/** The failure an `error` frame stands for, or `null` when it is none. */
export function failureFromEvent(
  code: string,
  message: string,
): ChatFailure | null {
  if (code === TURN_STOPPED) return null;
  if (code === TURN_TIMEOUT) return { kind: "timeout" };
  if (code === LLM_MISSING) return { kind: "llm_missing" };
  if (code === PRIVACY_SHIELD) return { kind: "privacy_shield" };
  if (code.startsWith("builder.resume_")) return { kind: "resume", message };
  if (/is not registered/.test(message)) {
    return { kind: "not_registered", message };
  }
  return { kind: "provider", message: extractProviderErrorMessage(message) };
}

export function failureFromThrown(cause: unknown): ChatFailure {
  if (cause instanceof ApiError) {
    if (cause.code === LLM_MISSING) return { kind: "llm_missing" };
    if (cause.code === PRIVACY_SHIELD) return { kind: "privacy_shield" };
    return { kind: "api", error: cause };
  }
  if (cause instanceof Error) {
    return { kind: "connection", message: cause.message };
  }
  return { kind: "unknown" };
}
