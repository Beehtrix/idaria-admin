"use client";

import { createContext, type ReactNode, useContext } from "react";

import {
  type AdminCapabilities,
  type CapabilityKey,
  hasCapability,
} from "./admin-capabilities";

/** `null` = not known; every feature shows (ADR 0398, fail open). */
const CapabilitiesContext = createContext<AdminCapabilities | null>(null);

export function CapabilitiesProvider({
  capabilities,
  children,
}: {
  capabilities: AdminCapabilities | null;
  children: ReactNode;
}) {
  return (
    <CapabilitiesContext.Provider value={capabilities}>
      {children}
    </CapabilitiesContext.Provider>
  );
}

/** The capability summary the shell loaded; `null` when not known. */
export function useCapabilities(): AdminCapabilities | null {
  return useContext(CapabilitiesContext);
}

/** Whether this instance has the feature; true while not known. */
export function useHasCapability(key: CapabilityKey): boolean {
  return hasCapability(useContext(CapabilitiesContext), key);
}
