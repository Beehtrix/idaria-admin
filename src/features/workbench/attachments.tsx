"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type MouseEvent, useState } from "react";

import { Button, ListRow, Modal, Stack, TextLink } from "@/components/ui";
import type {
  DiagramAttachment,
  OutgoingFileAttachment,
} from "@/lib/core/chat-sessions";
import {
  type FileLinkFailure,
  type RenewableFileLink,
  useRenewableFileLink,
} from "@/lib/core/file-link-renewal";

import { fileExtension } from "./chat-model";

const FAILURE_KEY: Record<FileLinkFailure, string> = {
  tooOld: "too_old",
  unavailable: "unavailable",
  notGranted: "not_granted",
  failed: "failed",
};

/**
 * Every click asks the kernel for a fresh link first, so an ungranted download
 * path ends in a notice in the chat instead of a tab with the kernel's 404.
 * The tab opens inside the click (a tab opened after the await counts as a
 * popup) and is pointed at the link once the answer is there.
 */
function openChecked(link: RenewableFileLink) {
  return (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    void link.prepareDownload().then((target) => {
      if (target && tab) tab.location.href = target;
      else if (target) window.location.assign(target);
      else tab?.close();
      return target;
    });
  };
}

function LinkNotice({
  renewing,
  failure,
}: {
  renewing: boolean;
  failure: FileLinkFailure | null;
}) {
  const t = useTranslations("workbench");
  if (failure) {
    return (
      <span role="status" className="text-12 text-status-warning">
        {t(`attachment.renew.${FAILURE_KEY[failure]}`)}
      </span>
    );
  }
  if (!renewing) return null;
  return (
    <span role="status" className="text-12 text-meta">
      {t("attachment.renew.renewing")}
    </span>
  );
}

function Diagram({ attachment }: { attachment: DiagramAttachment }) {
  const t = useTranslations("workbench");
  const link = useRenewableFileLink(attachment.url);
  const [open, setOpen] = useState(false);
  // The renewed image failed as well (file deleted, store down).
  const [brokenAfterRenew, setBrokenAfterRenew] = useState(false);
  const onImageError = () => {
    if (link.url !== attachment.url) setBrokenAfterRenew(true);
    else void link.renew();
  };
  const failure = link.failure ?? (brokenAfterRenew ? "failed" : null);
  return (
    <Stack gap={6}>
      {!failure && (
        <button
          type="button"
          aria-label={t("attachment.enlarge", { name: attachment.altText })}
          onClick={() => setOpen(true)}
          className="flex max-w-full cursor-pointer flex-col gap-6 self-start rounded-12 border border-line bg-lit p-8 text-left hover:border-line-strong"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- signed middleware URL */}
          <img
            src={link.url}
            alt={attachment.altText}
            onError={onImageError}
            className="max-h-500 w-auto max-w-full"
          />
          <span className="text-12 text-meta">
            {attachment.diagramKind}
            {attachment.cacheHit && ` · ${t("attachment.cached")}`}
          </span>
        </button>
      )}
      <LinkNotice renewing={link.renewing} failure={failure} />
      {open && (
        <Modal
          open
          width={640}
          onClose={() => setOpen(false)}
          title={attachment.altText}
          footer={
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("button.close")}
            </Button>
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- signed middleware URL */}
          <img src={link.url} alt={attachment.altText} className="w-full" />
        </Modal>
      )}
    </Stack>
  );
}

/** Size in the largest unit that keeps it readable. */
export function useFileSize() {
  const format = useFormatter();
  return (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    const value = bytes / 1024;
    if (value < 1024) {
      return `${format.number(value, { maximumFractionDigits: 1 })} KB`;
    }
    return `${format.number(value / 1024, { maximumFractionDigits: 1 })} MB`;
  };
}

function FileRow({ file }: { file: OutgoingFileAttachment }) {
  const t = useTranslations("workbench");
  const fileSize = useFileSize();
  const link = useRenewableFileLink(file.url);
  return (
    <Stack gap={6}>
      <ListRow
        title={file.altText}
        subtitle={[
          fileExtension(file.altText) || file.mediaType,
          file.sizeBytes ? fileSize(file.sizeBytes) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        trailing={
          <TextLink
            href={link.url}
            external
            icon="download"
            onClick={openChecked(link)}
          >
            {t("attachment.download")}
          </TextLink>
        }
      />
      <LinkNotice renewing={link.renewing} failure={link.failure} />
    </Stack>
  );
}

/**
 * Diagram images and file rows under an answer. Their links are signed and
 * expire (ADR-0137); an older message renews them through the kernel
 * (`POST /v1/files/renew`, ADR-0266) instead of showing a dead link.
 */
export function Attachments({
  images,
  files,
}: {
  images?: readonly DiagramAttachment[];
  files?: readonly OutgoingFileAttachment[];
}) {
  return (
    <Stack gap={8}>
      {images?.map((image, index) => (
        <Diagram key={`${image.url}-${index}`} attachment={image} />
      ))}
      {files?.map((file, index) => (
        <FileRow key={`${file.url}-${index}`} file={file} />
      ))}
    </Stack>
  );
}
