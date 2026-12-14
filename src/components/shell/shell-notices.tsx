"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { IconButton, StatusSign, TextLink } from "@/components/ui";
import { USERS_PATH } from "@/features/access/paths";
import { useAdminPasswordPolicy } from "@/features/shared/use-password-policy";
import { getVaultStatus } from "@/lib/core/api";
import { devMasterKeysOf } from "@/lib/core/platform-health";
import {
  classifyProbeResponse,
  type ReadinessCardCause,
  type ReadinessProbeBody,
} from "@/lib/core/runtime-readiness";
import { useResource } from "@/lib/use-resource";

const HEARTBEAT_MS = 60 * 1000;
const PROBE_TIMEOUT_MS = 10 * 1000;

const NOTICE: Record<
  ReadinessCardCause,
  { tone: "down" | "warn"; key: string; href: string }
> = {
  no_llm_access: { tone: "down", key: "no_llm_access", href: "/system/llm" },
  no_assignment: { tone: "warn", key: "no_assignment", href: "/system/llm" },
  unknown: { tone: "warn", key: "unknown", href: "/system/llm" },
  unreachable: { tone: "down", key: "unreachable", href: "/system/update" },
  database_unavailable: {
    tone: "down",
    key: "database_unavailable",
    href: "/system/platform",
  },
};

/** Answers the question „do agents respond?“, without any redirect. */
function useReadiness() {
  const [cause, setCause] = useState<ReadinessCardCause | null>(null);
  const [dismissed, setDismissed] = useState<ReadinessCardCause | null>(null);
  // The last probe wins: a slow failure must not bring a cleared notice back.
  const sequence = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const apply = (run: number, next: ReadinessCardCause | null) => {
      if (cancelled || run !== sequence.current) return;
      setCause(next);
      // The next outage is a new event, not the one waved away.
      if (next === null) setDismissed(null);
    };

    const probe = async () => {
      sequence.current += 1;
      const run = sequence.current;
      await fetch("/bot-api/v1/admin/agents", {
        credentials: "include",
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      })
        .then(async (response) => {
          const body =
            response.status === 503
              ? ((await response
                  .json()
                  .catch(() => null)) as ReadinessProbeBody | null)
              : null;
          apply(run, classifyProbeResponse(response.status, body));
          return response;
        })
        .catch(() => apply(run, "unreachable"));
    };

    void probe();
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") void probe();
    }, HEARTBEAT_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void probe();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return {
    cause: cause === dismissed ? null : cause,
    dismiss: () => setDismissed(cause),
  };
}

export type ShellNotice = {
  tone: "down" | "warn";
  title: string;
  /** The full text, on hover: the sidebar has room for the headline only. */
  body: string;
  action: string;
  href: string;
  dismiss: () => void;
};

/** The gravest state of the platform, if any. */
export function useShellNotice(): ShellNotice | null {
  const t = useTranslations("session");
  const { cause, dismiss } = useReadiness();
  const vault = useResource(() => getVaultStatus(), []);
  const [devKeyDismissed, setDevKeyDismissed] = useState(false);
  // The platform page explains the dev key in its own content.
  const pathname = usePathname();
  const ownsDevKey = pathname === "/system/platform";
  const devKeys = devMasterKeysOf(vault.data ?? null);
  const passwordPolicy = useAdminPasswordPolicy();
  const [weakPasswordsDismissed, setWeakPasswordsDismissed] = useState(false);
  // The users pages (list and account) explain the relaxed policy in their
  // own content, where passwords are set.
  const ownsWeakPasswords =
    pathname === USERS_PATH || pathname.startsWith(`${USERS_PATH}/`);

  if (cause) {
    const notice = NOTICE[cause];
    return {
      tone: notice.tone,
      title: t(`readiness.${notice.key}.title`),
      body: t(`readiness.${notice.key}.body`),
      action: t(`readiness.${notice.key}.action`),
      href: notice.href,
      dismiss,
    };
  }

  if (!ownsDevKey && devKeys.length > 0 && !devKeyDismissed) {
    const which = devKeys.length === 2 ? "both" : devKeys[0];
    return {
      tone: "warn",
      title: t("dev_key.title"),
      body: t("dev_key.body", { which: which ?? "both" }),
      action: t("dev_key.action"),
      href: "/system/platform",
      dismiss: () => setDevKeyDismissed(true),
    };
  }

  if (
    !ownsWeakPasswords &&
    passwordPolicy?.mode === "relaxed" &&
    !weakPasswordsDismissed
  ) {
    return {
      tone: "warn",
      title: t("weak_passwords.title"),
      body: t("weak_passwords.body", {
        min: passwordPolicy.min_length,
        source: passwordPolicy.modeSource ?? "unknown",
      }),
      action: t("weak_passwords.action"),
      href: USERS_PATH,
      dismiss: () => setWeakPasswordsDismissed(true),
    };
  }

  return null;
}

/** A quiet card: at the foot of the sidebar, on narrow screens above the page. */
export function ShellNoticeCard({ notice }: { notice: ShellNotice }) {
  const t = useTranslations("session");
  return (
    <div
      title={notice.body}
      className="flex animate-condense flex-col gap-6 rounded-menu border border-line bg-lit px-10 py-8"
    >
      <div className="flex items-start gap-8">
        <span className="mt-6 inline-flex">
          <StatusSign tone={notice.tone} />
        </span>
        <span className="min-w-0 flex-1 text-13 leading-[1.35] font-medium text-ink">
          {notice.title}
        </span>
        <IconButton
          icon="x"
          size={26}
          label={t("button.dismiss")}
          className="-mt-3 -mr-5"
          onClick={notice.dismiss}
        />
      </div>
      <span className="pl-14">
        <TextLink href={notice.href} icon="arrow-right">
          {notice.action}
        </TextLink>
      </span>
    </div>
  );
}
