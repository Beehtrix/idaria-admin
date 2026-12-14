"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { ErrorBlock } from "@/components/ui";
import { ApiError } from "@/lib/core/api";

/** Machine code of a failed call. The verdict gate hides it in the message. */
export function skillErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const gate = /^(mcp_tool_[a-z_]+):/.exec(error.serverMessage ?? "");
  return gate?.[1] ?? error.code;
}

/** `ErrorBlock` with the skill routes' codes in plain words. `what` is the fallback. */
export function SkillError({
  error,
  what,
  ...rest
}: ComponentProps<typeof ErrorBlock>) {
  const t = useTranslations("skills");
  const code = skillErrorCode(error);
  const known = code !== null && t.has(`error_code.${code}.what`);
  return (
    <ErrorBlock
      error={error}
      what={known ? t(`error_code.${code}.what`) : what}
      todo={known ? t(`error_code.${code}.next`) : undefined}
      action={
        code === "management_layer_unavailable"
          ? { label: t(`error_code.${code}.action`), href: "/system/llm" }
          : undefined
      }
      {...rest}
    />
  );
}
