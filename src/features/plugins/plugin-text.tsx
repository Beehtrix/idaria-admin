"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Icon, InlineNotice, Stack } from "@/components/ui";
import { pickLocalized } from "@/lib/core/localized";
import { packageErrorText, UPLOAD_ERRORS } from "@/lib/core/package-error-text";
import type { Plugin } from "@/lib/core/store-types";

import { activationCopyCode, personDataProblems } from "./activation-codes";
import { parseErrorBody, stringParams } from "./plugins-api";

/** Success counterpart of `InlineNotice`, as on the detail board. */
export function OkNotice({
  title,
  children,
  actions,
}: {
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="glass-lit flex items-start gap-12 rounded-12 border border-line px-16 py-14 shadow-lit"
    >
      <span className="mt-2">
        <Icon name="check" size={16} className="text-status-success" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <span className="text-14 font-medium text-ink">{title}</span>
        {children && (
          <span className="text-14 leading-[1.5] text-text">{children}</span>
        )}
        {actions && <div className="mt-6 flex flex-wrap gap-8">{actions}</div>}
      </div>
    </div>
  );
}

/** Raw developer text, always behind a click. */
export function TechnicalDetail({
  label,
  children,
}: {
  label?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("plugins");
  return (
    <details className="text-13 text-meta">
      <summary className="cursor-pointer">
        {label ?? t("activation.technical_detail")}
      </summary>
      <p className="m-0 mt-6 font-mono text-12 wrap-anywhere">{children}</p>
    </details>
  );
}

/** Why a plugin did not start, in admin language. */
export function ActivationNotice({
  code,
  detail,
  lead,
}: {
  code: unknown;
  detail?: string | null;
  lead?: ReactNode;
}) {
  const t = useTranslations("plugins");
  const key = activationCopyCode(code);
  const problems =
    key === "person_data_invalid" ? personDataProblems(detail) : [];
  return (
    <InlineNotice
      tone="down"
      title={
        lead && key === "unknown" ? (
          lead
        ) : (
          <>
            {lead ? <>{lead} </> : null}
            {t(`activation.${key}.what`)}
          </>
        )
      }
    >
      <Stack gap={6}>
        <span>{t(`activation.${key}.next`)}</span>
        {problems.map((problem) => (
          <span key={problem}>
            {t(`activation.person_data_problem.${problem}`)}
          </span>
        ))}
        {detail ? <TechnicalDetail>{detail}</TechnicalDetail> : null}
      </Stack>
    </InlineNotice>
  );
}

export function useActivationLabel(): (code: unknown) => string {
  const t = useTranslations("plugins");
  return (code) => t(`activation.${activationCopyCode(code)}.what`);
}

/** Manifest guide or similar administrator-facing Markdown. */
export function PluginMarkdown({ source }: { source: string }) {
  return (
    <div className="flex flex-col gap-8 text-13 leading-[1.55] wrap-anywhere text-text">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="m-0">{children}</p>,
          h1: ({ children }) => (
            <p className="m-0 font-medium text-ink">{children}</p>
          ),
          h2: ({ children }) => (
            <p className="m-0 font-medium text-ink">{children}</p>
          ),
          h3: ({ children }) => (
            <p className="m-0 font-medium text-ink">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="m-0 flex list-disc flex-col gap-4 pl-18">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="m-0 flex list-decimal flex-col gap-4 pl-18">
              {children}
            </ol>
          ),
          a: ({ children, href }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-ink underline"
            >
              {children}
            </a>
          ),
          code: ({ children }) => (
            <code className="bg-transparent font-mono text-13 text-text">
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="m-0 overflow-x-auto rounded-editor border border-line bg-surface p-12 font-mono text-12">
              {children}
            </pre>
          ),
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

export type StatusView = {
  tone: "ok" | "warn" | "down" | "neutral" | "rest";
  label: string;
  detail?: string;
};

function isPresent(plugin: Plugin): boolean {
  return (
    plugin.install_state === "installed" ||
    plugin.install_state === "update-available"
  );
}

/** The one combined status of a plugin. Highest priority first. */
export function usePluginStatus(): (plugin: Plugin) => StatusView {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const locale = useLocale();
  const activationLabel = useActivationLabel();

  return (plugin) => {
    const readiness = isPresent(plugin) ? plugin.readiness : undefined;
    const action = plugin.action_status;
    if (plugin.categories.includes("legacy")) {
      return { tone: "warn", label: t("status.migration_needed") };
    }
    if (readiness?.state === "errored") {
      return {
        tone: "down",
        label: t("status.errored"),
        detail: activationLabel(readiness.error_code),
      };
    }
    if (readiness?.state === "connection_failed") {
      return {
        tone: "down",
        label: t("status.connection_failed"),
        ...(action?.detail ? { detail: action.detail } : {}),
      };
    }
    if (readiness?.state === "config_required") {
      const names = readiness.missing_fields.map((key) => {
        const field = plugin.setup_fields.find((entry) => entry.key === key);
        return pickLocalized(field?.label, locale) ?? key;
      });
      return {
        tone: "warn",
        label: t("status.config_required"),
        ...(names.length > 0
          ? { detail: t("status.missing", { fields: names.join(", ") }) }
          : {}),
      };
    }
    if (readiness?.state === "awaiting_llm") {
      return { tone: "warn", label: t("status.awaiting_llm") };
    }
    const trouble =
      action?.state === "error" || action?.state === "needs_action";
    if (readiness?.state === "ready" && readiness.verified_at && !trouble) {
      const at = new Date(readiness.verified_at);
      if (!Number.isNaN(at.getTime())) {
        return {
          tone: "ok",
          label: t("status.active_since", {
            time: format.dateTime(at, { day: "2-digit", month: "2-digit" }),
          }),
        };
      }
    }
    if (plugin.install_state === "incompatible") {
      return { tone: "down", label: t("status.incompatible") };
    }
    if (plugin.install_state === "update-available") {
      return { tone: "neutral", label: t("status.update_available") };
    }
    if (plugin.install_state === "installed") {
      return { tone: "neutral", label: t("status.installed") };
    }
    return { tone: "rest", label: t("status.available") };
  };
}

/**
 * Package and source failures carry their own catalog text. Everything else
 * returns `undefined`, and `ErrorBlock` resolves the code itself.
 */
export function useStoreErrorText(): (error: unknown) => string | undefined {
  const t = useTranslations("plugins");
  return (error) => {
    const body = parseErrorBody(error);
    const code = body?.code;
    if (!code) return undefined;
    if (code === "source_install.source_unavailable") {
      const sources = body.params?.["sources"];
      return t("install.source_unavailable", {
        sources: typeof sources === "string" ? sources : "",
      });
    }
    if (!UPLOAD_ERRORS[code]) return undefined;
    return packageErrorText(
      code,
      stringParams(body.params),
      body.message ?? code,
      (key, values) => {
        const path = `upload_error.${key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`)}`;
        // A code without a sentence keeps the server's own message.
        return t.has(path) ? t(path, values) : (body.message ?? code);
      },
    );
  };
}
