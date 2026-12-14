import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { Shell } from "@/components/shell/shell";
import { ChatBubble } from "@/features/workbench/chat-bubble";
import { ChatRuntime } from "@/features/workbench/chat-runtime";
import { fetchAdminCapabilities } from "@/lib/admin-capabilities";
import { AppVersionProvider } from "@/lib/app-version-context";
import { APP_VERSION } from "@/lib/core/app-version";
import { fetchNavEntries } from "@/lib/core/navigation";

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Bounded and never throws: without an answer the core navigation stands.
  const [entries, capabilities] = await Promise.all([
    getLocale().then((locale) => fetchNavEntries(locale)),
    // ADR 0398 — bounded and never throws: unknown shows every feature.
    fetchAdminCapabilities(),
  ]);
  return (
    <NextIntlClientProvider>
      <AppVersionProvider version={APP_VERSION}>
        <ChatRuntime>
          <Shell initialEntries={entries} initialCapabilities={capabilities}>
            {children}
          </Shell>
          <ChatBubble />
        </ChatRuntime>
      </AppVersionProvider>
    </NextIntlClientProvider>
  );
}
