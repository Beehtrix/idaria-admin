"use client";

import { useFormatter, useTranslations } from "next-intl";

import {
  Button,
  Code,
  ConfirmAction,
  Hint,
  Row,
  Skeleton,
  Stack,
  Status,
} from "@/components/ui";
import {
  type CredentialGrantDto,
  listCredentialGrants,
  revokeCredentialGrant,
} from "@/lib/core/admin-credentials";
import { listAdminAgents } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { CodedError } from "../../shared/coded-error";
import { shortDateTime } from "../../shared/date-text";
import { agentBinding, grantBindingProblem } from "./agent-binding";
import { AgentLabel } from "./agent-label";

function GrantState({ grant }: { grant: CredentialGrantDto }) {
  const t = useTranslations("credentials");
  const format = useFormatter();
  if (grant.revoked_at)
    return (
      <Status tone="rest">
        {t("grant.revoked_at", {
          date: shortDateTime(grant.revoked_at, format),
        })}
      </Status>
    );
  if (grant.consumed_at)
    return (
      <Status tone="rest">
        {t("grant.consumed_at", {
          date: shortDateTime(grant.consumed_at, format),
        })}
      </Status>
    );
  return <Status tone="ok">{t("grant.active")}</Status>;
}

/** The grants of one credential, loaded when its row opens. */
export function GrantList({ credentialId }: { credentialId: string }) {
  const t = useTranslations("credentials");
  const format = useFormatter();
  const resource = useResource(
    // `loadedAt` is "now" for the expiry check, read outside render.
    () =>
      listCredentialGrants(credentialId).then((body) => ({
        ...body,
        loadedAt: Date.now(),
      })),
    [credentialId],
  );
  const data = resource.data;
  // Agent names only make the list readable; ids stand in without them.
  const agents = useResource(() =>
    listAdminAgents().then(
      (list) => new Map(list.agents.map((agent) => [agent.id, agent.name])),
      () => new Map<string, string>(),
    ),
  );

  if (resource.error != null && !data) {
    return (
      <CodedError
        title={t("error.grants")}
        error={resource.error}
        codes={{ "credential.not_found": t("error.not_found") }}
        onRetry={() => void resource.reload()}
      />
    );
  }
  if (!data) return <Skeleton height={80} />;
  if (data.grants.length === 0) return <Hint>{t("grant.empty")}</Hint>;

  return (
    <Stack gap={10}>
      {!data.credential.broker && <Hint>{t("grant.unusable.no_service")}</Hint>}
      {data.grants.map((grant) => {
        const live = !grant.revoked_at && !grant.consumed_at;
        const current =
          live &&
          (!grant.expires_at || Date.parse(grant.expires_at) > data.loadedAt);
        const binding = agentBinding(
          grant.agent_id,
          grant.agent_id ? agents.data?.get(grant.agent_id) : undefined,
        );
        const problem = current
          ? grantBindingProblem(data.credential.kind, binding)
          : null;
        return (
          <Row key={grant.id} gap={12} justify="between">
            <div className="flex min-w-0 flex-col gap-3">
              <span className="text-14 text-ink">
                <Code color="text">{grant.principal}</Code>
                {binding.kind === "agent" && (
                  <>
                    {" · "}
                    {t.rich("grant.via_agent", {
                      agent: () => <AgentLabel binding={binding} />,
                    })}
                  </>
                )}
                {" · "}
                {t(`grant.mode.${grant.mode}`)}
                {" · "}
                {grant.purpose}
              </span>
              <Hint>
                {t("grant.meta", {
                  grantedBy: grant.granted_by,
                  grantedAt: shortDateTime(grant.granted_at, format),
                  expiresAt: grant.expires_at
                    ? shortDateTime(grant.expires_at, format)
                    : t("grant.no_expiry"),
                })}
              </Hint>
              {problem && <Hint>{t(`grant.unusable.${problem}`)}</Hint>}
            </div>
            <Row gap={12}>
              <GrantState grant={grant} />
              {live && data.can_revoke_grants && (
                <ConfirmAction
                  level={1}
                  tone="down"
                  title={t("grant.revoke_title")}
                  confirmLabel={t("grant.revoke_confirm")}
                  onConfirm={() =>
                    revokeCredentialGrant(grant.id).then(() =>
                      resource.reload(),
                    )
                  }
                  trigger={({ start, busy }) => (
                    <Button
                      size={32}
                      variant="danger"
                      loading={busy}
                      onClick={start}
                    >
                      {t("grant.revoke")}
                    </Button>
                  )}
                >
                  <span className="text-14 leading-[1.5] text-text">
                    {t("grant.revoke_text", { principal: grant.principal })}
                  </span>
                </ConfirmAction>
              )}
            </Row>
          </Row>
        );
      })}
    </Stack>
  );
}
