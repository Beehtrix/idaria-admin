"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, renewFileLink } from "./api";

/**
 * #1964 (ADR-0266) — keep Office/Diagram links of older chat messages alive.
 *
 * The links carry their expiry (`exp`, unix seconds). When a message renders
 * with an expired link, or its image fails to load, the hook asks the kernel
 * (`POST /api/v1/files/renew`) for a freshly signed link to the same file and
 * swaps it in. A refusal ends in a readable state; it is never retried.
 */

/** Renew a little before the real expiry so a click does not race it. */
const EXPIRY_SKEW_SEC = 30;

/** The link's `exp`, or `undefined` when the URL carries none. */
export function signedLinkExpiry(url: string): number | undefined {
  try {
    const raw = new URL(url, "http://link.invalid").searchParams.get("exp");
    if (!raw || !/^\d+$/.test(raw)) return undefined;
    return Number(raw);
  } catch {
    return undefined;
  }
}

/** True when the link has an `exp` that lies (almost) in the past. */
export function isSignedLinkExpired(
  url: string,
  nowMs: number = Date.now(),
): boolean {
  const exp = signedLinkExpiry(url);
  return exp !== undefined && exp - EXPIRY_SKEW_SEC <= Math.floor(nowMs / 1000);
}

export type FileLinkFailure =
  "tooOld" | "unavailable" | "notGranted" | "failed";

/** Map a renew error to the message the chat shows. */
export function fileLinkFailure(err: unknown): FileLinkFailure {
  if (err instanceof ApiError) {
    if (err.code === "file_link.too_old") return "tooOld";
    if (err.code === "file_link.unknown_route") return "unavailable";
    if (err.code === "file_link.not_granted") return "notGranted";
  }
  return "failed";
}

export interface RenewableFileLink {
  /** The link to render: the original one or its renewal. */
  url: string;
  renewing: boolean;
  failure: FileLinkFailure | null;
  /**
   * Renew now (once). Resolves to the fresh URL, or `null` when the link
   * could not be renewed. Repeated calls share the first attempt.
   */
  renew: () => Promise<string | null>;
  /**
   * Ask the kernel for a fresh link right before a download, every time.
   * Resolves to the URL to open, or `null` when nothing should open: the
   * download path is not granted, or an expired link was refused. Any other
   * refusal of a still-valid link resolves to that link, as before.
   */
  prepareDownload: () => Promise<string | null>;
}

/**
 * What a download opens after the kernel's answer for `current`: the fresh
 * link, the current one, or nothing (with the failure to show).
 */
export function downloadOutcome(
  current: string,
  answer: { url: string } | { error: unknown },
  nowMs: number = Date.now(),
): { url: string | null; failure: FileLinkFailure | null } {
  if ("url" in answer) return { url: answer.url, failure: null };
  const failure = fileLinkFailure(answer.error);
  if (failure === "notGranted" || isSignedLinkExpired(current, nowMs)) {
    return { url: null, failure };
  }
  return { url: current, failure: null };
}

export function useRenewableFileLink(originalUrl: string): RenewableFileLink {
  const [url, setUrl] = useState(originalUrl);
  const [renewing, setRenewing] = useState(false);
  const [failure, setFailure] = useState<FileLinkFailure | null>(null);
  const attempt = useRef<Promise<string | null> | null>(null);
  // Only the most recent request may set `url` and `failure`, so a renew on
  // mount that answers after a later download click cannot overwrite it.
  const latest = useRef(0);

  const renew = useCallback((): Promise<string | null> => {
    if (attempt.current) return attempt.current;
    setRenewing(true);
    const request = ++latest.current;
    attempt.current = renewFileLink(originalUrl)
      .then((renewed) => {
        if (request === latest.current) setUrl(renewed.url);
        return renewed.url;
      })
      .catch((err: unknown) => {
        if (request === latest.current) setFailure(fileLinkFailure(err));
        return null;
      })
      .finally(() => setRenewing(false));
    return attempt.current;
  }, [originalUrl]);

  useEffect(() => {
    if (isSignedLinkExpired(originalUrl)) void renew();
  }, [originalUrl, renew]);

  const prepareDownload = useCallback((): Promise<string | null> => {
    const current = url;
    const expired = isSignedLinkExpired(current);
    if (expired) setRenewing(true);
    const request = ++latest.current;
    return renewFileLink(current)
      .then(
        (renewed) => downloadOutcome(current, { url: renewed.url }),
        (error: unknown) => downloadOutcome(current, { error }),
      )
      .then((outcome) => {
        if (request === latest.current) {
          if (outcome.url && outcome.url !== current) setUrl(outcome.url);
          setFailure(outcome.failure);
        }
        return outcome.url;
      })
      .finally(() => {
        if (expired) setRenewing(false);
      });
  }, [url]);

  return { url, renewing, failure, renew, prepareDownload };
}
