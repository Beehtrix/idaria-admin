"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Field,
  Pane,
  Pre,
  Prose,
  Row,
  Stack,
  Status,
  TextInput,
  TextLink,
} from "@/components/ui";
import {
  ApiError,
  confirmBuilderIssue,
  createBuilderIssue,
} from "@/lib/core/api";
import type { SpecBusEvent } from "@/lib/core/builder-types";

export type PendingIssueReport = Extract<
  SpecBusEvent,
  { type: "issue_report_pending" }
>;

/** The AI may propose a public issue. Nothing leaves without the administrator. */
export function IssueReportCard({
  draftId,
  report,
  onResolved,
}: {
  draftId: string;
  report: PendingIssueReport;
  onResolved: () => void;
}) {
  const t = useTranslations("builder");
  const [awaitingNumber, setAwaitingNumber] = useState(false);
  const [noApp, setNoApp] = useState(false);
  const [number, setNumber] = useState("");
  const [numberError, setNumberError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [filed, setFiled] = useState<{ number: number; url: string } | null>(
    null,
  );

  const browserFlow = report.mode === "browser-submit" || noApp;

  const createDirect = () =>
    createBuilderIssue({
      draftId,
      title: report.title,
      body: report.sanitizedBody,
      fingerprint: report.fingerprint,
      summary: report.summary,
    })
      .then((response) => {
        const ref = response.issueRef ?? response.workaround.issueRef;
        setFiled({ number: ref.number, url: ref.url });
        return response;
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 409) {
          setNoApp(true);
          return undefined;
        }
        throw cause;
      });

  const openGithub = () => {
    if (report.githubNewUrl) {
      window.open(report.githubNewUrl, "_blank", "noopener,noreferrer");
    }
    setAwaitingNumber(true);
    return Promise.resolve();
  };

  const confirmNumber = async () => {
    const parsed = Number(number.trim());
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setNumberError(true);
      return;
    }
    setNumberError(false);
    setBusy(true);
    setError(undefined);
    await confirmBuilderIssue({
      draftId,
      issueNumber: parsed,
      fingerprint: report.fingerprint,
      summary: report.summary,
    })
      .then((response) => {
        setFiled({
          number: response.workaround.issueRef.number,
          url: response.workaround.issueRef.url,
        });
        return response;
      })
      .catch((cause: unknown) => setError(cause))
      .finally(() => setBusy(false));
  };

  if (filed) {
    return (
      <Pane title={t("issue.title")} tone="ok" pad={16}>
        <Row>
          <Status tone="ok">
            {t("issue.filed", { number: filed.number })}
          </Status>
          <TextLink href={filed.url} external icon="external">
            {t("issue.open")}
          </TextLink>
          <TextLink onClick={onResolved}>{t("button.close")}</TextLink>
        </Row>
      </Pane>
    );
  }

  return (
    <Pane
      title={t("issue.title")}
      tone="warn"
      description={report.title}
      pad={16}
    >
      <Stack>
        <Prose>{report.summary}</Prose>
        <Prose>{t("issue.public_warning")}</Prose>
        <Pre>{report.sanitizedBody}</Pre>
        {noApp && <Prose>{t("issue.no_app")}</Prose>}
        {awaitingNumber ? (
          <Stack>
            <Field
              label={t("issue.number")}
              error={numberError ? t("issue.number_invalid") : undefined}
            >
              <TextInput
                type="number"
                min={1}
                className="w-180"
                value={number}
                disabled={busy}
                onChange={(event) => setNumber(event.target.value)}
              />
            </Field>
            <Row>
              <Button
                size={32}
                variant="primary"
                loading={busy}
                onClick={() => void confirmNumber()}
              >
                {t("issue.link")}
              </Button>
              <Button
                size={32}
                variant="ghost"
                disabled={busy}
                onClick={onResolved}
              >
                {t("button.dismiss")}
              </Button>
            </Row>
          </Stack>
        ) : (
          <Row>
            <ConfirmAction
              level={2}
              tone="warn"
              title={t("issue.confirm_title")}
              confirmLabel={
                browserFlow ? t("issue.open_github") : t("issue.create")
              }
              confirmVariant="primary"
              acknowledgeLabel={t("issue.acknowledge")}
              onConfirm={browserFlow ? openGithub : createDirect}
              trigger={({ start, busy: confirming }) => (
                <Button
                  size={32}
                  variant="primary"
                  loading={confirming}
                  disabled={browserFlow && !report.githubNewUrl}
                  onClick={start}
                >
                  {browserFlow ? t("issue.open_github") : t("issue.create")}
                </Button>
              )}
            >
              <Prose>{t("issue.public_warning")}</Prose>
            </ConfirmAction>
            <Button size={32} variant="ghost" onClick={onResolved}>
              {t("button.dismiss")}
            </Button>
          </Row>
        )}
        {Boolean(error) && <ErrorBlock error={error} />}
      </Stack>
    </Pane>
  );
}
