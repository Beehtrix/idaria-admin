"use client";

import { createContext, useContext } from "react";

import type { BuilderModelInfo } from "@/lib/core/builder-types";

import type { BuilderTurn } from "./use-builder-turn";
import type { PreviewSecrets } from "./use-preview-secrets";
import type { PreviewTurn } from "./use-preview-turn";
import type { BusStatus } from "./use-spec-events";

export type PendingChoice = {
  choiceId: string;
  question: string;
  options: readonly { value: string; label: string; description?: string }[];
};

export type AutoFixState = {
  phase: "triggered" | "stopped_loop";
  kind: "build_failed" | "smoke_failed";
  buildN: number;
  identicalCount?: number;
};

export type ViewMode = "simple" | "extended";

/** Shell state only the chat panes and the frame need. */
export type ShellApi = {
  turn: BuilderTurn;
  preview: PreviewTurn;
  secrets: PreviewSecrets;
  busStatus: BusStatus;
  models: readonly BuilderModelInfo[];
  choice: PendingChoice | null;
  answerChoice: (value: string) => Promise<void>;
  /** Answers the pending question in the administrator's own words. */
  answerChoiceText: (answer: string) => Promise<void>;
  /** Closes the pending question without an answer. */
  dismissChoice: () => Promise<void>;
  choiceBusy: boolean;
  autoFix: AutoFixState | null;
  dismissAutoFix: () => void;
  dismissStuck: () => void;
  /** Required setup fields without a stored test credential. */
  missingCredentials: readonly string[];
  missingSlots: number;
  fixBuild: () => void;
  fixSmoke: () => void;
  /** Moves the administrator to the chat with the builder. */
  showChat: () => void;
  showPreview: () => void;
  mode: ViewMode;
  openSection: (section: string, params?: Record<string, string>) => void;
  openSettings: () => void;
};

const ShellContext = createContext<ShellApi | null>(null);

export const ShellProvider = ShellContext.Provider;

export function useShell(): ShellApi {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell outside ShellProvider");
  return value;
}
