"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { ErrorBlock } from "@/components/ui";
import { ApiError } from "@/lib/core/api";

function codeOf(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const gate = /^(mcp_tool_[a-z_]+):/.exec(error.serverMessage ?? "");
  return gate?.[1] ?? error.code;
}

/** `ErrorBlock` with the MCP routes' codes in plain words. */
export function McpError({
  error,
  onRetry,
  ...rest
}: ComponentProps<typeof ErrorBlock>) {
  const t = useTranslations("mcp");
  const code = codeOf(error);
  const known = code !== null && t.has(`error_code.${code}.what`);
  // Guard refusals are rules, trying again cannot change them.
  const fixed = code === "blocked_host" || code === "stdio_disabled";
  return (
    <ErrorBlock
      error={error}
      what={known ? t(`error_code.${code}.what`) : undefined}
      todo={known ? t(`error_code.${code}.next`) : undefined}
      onRetry={fixed ? undefined : onRetry}
      action={
        code === "management_layer_unavailable"
          ? { label: t(`error_code.${code}.action`), href: "/system/llm" }
          : undefined
      }
      {...rest}
    />
  );
}
