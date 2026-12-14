"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button, Code, StatusSign } from "@/components/ui";
import { cn } from "@/lib/cn";

import { errorReference } from "./error-reference";

// The keys of `chat-sessions.ts` / `chat-cache-key.ts`, inline so this
// boundary does not depend on a module that may be the one that threw. Since
// #2461 the cache is keyed per installation and account; every keyed entry
// goes.
const LOCAL_CHAT_KEYS = [
  "odoo-bot-chat-sessions",
  "odoo-bot-chat-active-id",
  "odoo-bot-scope",
];
const LOCAL_CHAT_KEY_PREFIXES = [
  "idaria-chat-sessions:",
  "idaria-chat-active-id:",
];

function resetLocalChat() {
  // `CHAT_CACHE_RELEASE_EVENT`: a mounted chat store stops writing first.
  window.dispatchEvent(new Event("idaria:chat-cache-release"));
  try {
    const storage = window.localStorage;
    const keyed: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && LOCAL_CHAT_KEY_PREFIXES.some((p) => key.startsWith(p)))
        keyed.push(key);
    }
    for (const key of [...LOCAL_CHAT_KEYS, ...keyed]) storage.removeItem(key);
  } catch {
    // Storage can be blocked; the reload is still what the administrator asked for.
  }
  window.location.reload();
}

/** A page failed. The rest of the app still stands. */
export function ErrorView({
  error,
  retry,
  standalone,
}: {
  error: unknown;
  retry: () => void;
  standalone?: boolean;
}) {
  const t = useTranslations("error");
  const pathname = usePathname();
  const reference = errorReference(error);

  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error(`route error boundary caught ${reference}:`, error);
  }, [error, reference]);

  return (
    <div
      className={cn(
        "flex flex-col gap-14 bg-ground",
        standalone
          ? "min-h-dvh p-48"
          : "min-h-560 rounded-panel border border-line p-48",
      )}
    >
      <div className="mt-140 flex max-w-420 flex-col gap-14">
        <span className="inline-flex items-center gap-7 text-14 font-medium whitespace-nowrap text-status-danger">
          <StatusSign tone="down" />
          {t("page.status")}
        </span>
        <h1 className="m-0 text-32 leading-[1.2] font-light tracking-[-0.5px] text-ink">
          {t("page.title")}
        </h1>
        <p className="m-0 text-15 leading-[1.5] text-text">{t("page.body")}</p>
        <div className="flex flex-wrap gap-8">
          <Button variant="primary" icon="refresh" onClick={retry}>
            {t("button.reload")}
          </Button>
          {pathname.startsWith("/workbench/chat") && (
            <Button variant="ghost" onClick={resetLocalChat}>
              {t("button.reset_chat")}
            </Button>
          )}
        </div>
        <span className="text-13 text-meta">
          {t("page.reference")} <Code>{reference}</Code>
        </span>
      </div>
    </div>
  );
}
