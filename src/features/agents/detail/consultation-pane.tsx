"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Hint,
  Mono,
  Pane,
  Row,
  Skeleton,
  Switch,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import { listAdminAgents } from "@/lib/core/agents";
import { serverErrorMessage } from "@/lib/core/api-error-message";
import {
  type ConsultationGrantDto,
  type ConsultationGrantInput,
  deleteConsultationGrant,
  getAgentConsultation,
  parseConsultationErrorCode,
  putConsultationGrant,
  setConsultationSwitches,
} from "@/lib/core/consultation";
import { useResource } from "@/lib/use-resource";

import { ConsultationGrantForm } from "./consultation-grant-form";
import { effectiveLevel, grantTargets } from "./consultation-logic";

type FormState =
  | { kind: "closed" }
  | { kind: "new" }
  | { kind: "edit"; grant: ConsultationGrantDto };

const SWITCHES = ["mayConsult", "consultable"] as const;

function useConsultationErrorText() {
  const t = useTranslations("agent_detail");
  return useCallback(
    (error: unknown): string => {
      const code = parseConsultationErrorCode(error);
      if (code !== null) return t(`consultation.error.${code}`);
      return t("consultation.error.unknown", {
        detail:
          serverErrorMessage(error) ??
          (error instanceof Error ? error.message : String(error)),
      });
    },
    [t],
  );
}

/**
 * Spec 2042 §5.4 (#2047) — may this agent ask a colleague, and may it be
 * asked. Two switches plus directed grants; all default to off.
 */
export function ConsultationPane({ slug }: { slug: string }) {
  const t = useTranslations("agent_detail");
  const errorText = useConsultationErrorText();
  const consultation = useResource(() => getAgentConsultation(slug), [slug]);
  const agents = useResource(() => listAdminAgents(), []);
  const [form, setForm] = useState<FormState>({ kind: "closed" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  if (consultation.error !== undefined && !consultation.data) {
    return (
      <ErrorBlock
        title={t("consultation.title")}
        what={errorText(consultation.error)}
        error={consultation.error}
        onRetry={() => void consultation.reload()}
      />
    );
  }
  if (!consultation.data) return <Skeleton height={260} />;
  const state = consultation.data;
  const list = agents.data?.agents ?? [];
  const self = list.find((agent) => agent.slug === slug);
  const nameOf = (other: string) =>
    list.find((agent) => agent.slug === other)?.name ?? other;

  async function run(op: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    await op()
      .then(() => consultation.reload())
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  async function saveGrant(to: string, input: ConsultationGrantInput) {
    setFormError(null);
    await putConsultationGrant(slug, to, input)
      .then(async () => {
        setForm({ kind: "closed" });
        await consultation.reload();
      })
      .catch((cause: unknown) => setFormError(errorText(cause)));
  }

  const summary = (grant: ConsultationGrantDto) =>
    t("consultation.summary", {
      capabilities: grant.allowedCapabilities.length,
      memory: t(`consultation.memory.${grant.memoryAccess}`),
      context: t(
        `consultation.level.${effectiveLevel(grant.disclosure, "context")}`,
      ),
      perTurn: grant.maxCallsPerTurn,
      perDay: grant.maxCallsPerDay,
    });

  return (
    <Pane
      flush
      title={t("consultation.title")}
      description={t("consultation.hint")}
      actions={
        <Button
          size={32}
          icon="plus"
          disabled={busy || !self}
          onClick={() => {
            setFormError(null);
            setForm({ kind: "new" });
          }}
        >
          {t("consultation.add")}
        </Button>
      }
    >
      <div className="flex flex-col gap-12 px-18 pt-4 pb-14">
        {SWITCHES.map((key) => (
          <Switch
            key={key}
            checked={state[key]}
            disabled={busy}
            label={t(`consultation.switch.${key}`)}
            description={t(`consultation.switch_hint.${key}`)}
            onChange={(next) =>
              void run(() => setConsultationSwitches(slug, { [key]: next }))
            }
          />
        ))}
        {error && <ErrorBlock what={error} />}
      </div>
      {state.consults.length === 0 ? (
        <div className="border-t border-line px-18 py-14">
          <Hint>{t("consultation.consults_empty")}</Hint>
        </div>
      ) : (
        <TableScroll>
          <Table rowHeight={52}>
            <thead>
              <tr>
                <Th>{t("consultation.table_agent")}</Th>
                <Th>{t("consultation.table_grant")}</Th>
                <Th className="w-200" />
              </tr>
            </thead>
            <tbody>
              {state.consults.map((grant) => (
                <tr key={grant.to}>
                  <Td strong>
                    <div className="flex flex-col gap-2">
                      <span className="text-14 font-medium text-ink">
                        {nameOf(grant.to)}
                      </span>
                      <Mono size={12} color="meta">
                        {grant.to}
                      </Mono>
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-col gap-2 text-13">
                      <span>{summary(grant)}</span>
                      {grant.allowedCapabilities.length > 0 && (
                        <Mono size={11} color="meta">
                          {grant.allowedCapabilities.join(", ")}
                        </Mono>
                      )}
                    </div>
                  </Td>
                  <Td align="right">
                    <Row gap={8} className="justify-end">
                      <Button
                        size={32}
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setFormError(null);
                          setForm({ kind: "edit", grant });
                        }}
                      >
                        {t("consultation.edit")}
                      </Button>
                      <ConfirmAction
                        level={1}
                        tone="warn"
                        title={t("consultation.revoke_title", {
                          agent: nameOf(grant.to),
                        })}
                        confirmLabel={t("consultation.revoke")}
                        onConfirm={() =>
                          deleteConsultationGrant(slug, grant.to).then(() =>
                            consultation.reload(),
                          )
                        }
                        trigger={({ start }) => (
                          <Button
                            size={32}
                            variant="ghost"
                            disabled={busy}
                            onClick={start}
                          >
                            {t("consultation.revoke")}
                          </Button>
                        )}
                      >
                        {t("consultation.revoke_body")}
                      </ConfirmAction>
                    </Row>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
      <div className="flex flex-col gap-8 border-t border-line px-18 py-14">
        <span className="text-13 font-medium text-meta">
          {t("consultation.consulted_by")}
        </span>
        {state.consultedBy.length === 0 ? (
          <Hint>{t("consultation.consulted_by_empty")}</Hint>
        ) : (
          state.consultedBy.map((grant) => (
            <div key={grant.from} className="flex flex-col gap-2 text-13">
              <span className="text-ink">
                {nameOf(grant.from)}{" "}
                <Mono size={12} color="meta">
                  {grant.from}
                </Mono>
              </span>
              <Hint>{summary(grant)}</Hint>
            </div>
          ))
        )}
      </div>
      {form.kind !== "closed" && self && (
        <ConsultationGrantForm
          key={form.kind === "edit" ? form.grant.to : "new"}
          self={self}
          targets={
            form.kind === "edit"
              ? list.filter((agent) => agent.slug === form.grant.to)
              : grantTargets(list, slug, state.consults)
          }
          editing={form.kind === "edit" ? form.grant : null}
          error={formError}
          onSubmit={saveGrant}
          onClose={() => setForm({ kind: "closed" })}
        />
      )}
    </Pane>
  );
}
