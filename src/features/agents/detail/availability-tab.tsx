"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Field,
  Hint,
  IconButton,
  InlineNotice,
  Pane,
  Row,
  Skeleton,
  Stack,
  Status,
  Switch,
  TextInput,
} from "@/components/ui";
import {
  type AgentAvailability,
  reachesAnybody,
} from "@/lib/core/agent-availability";
import { listAdminChannels } from "@/lib/core/channels";
import { useResource } from "@/lib/use-resource";

import { useBroadReachConfirm } from "../shared/broad-reach";
import { roomLabelIndex } from "../shared/room-access-lines";
import { RoomAccessSection } from "../shared/room-access-section";
import { isRevisionConflict } from "./agent-errors";
import {
  addPrincipal,
  getConfigRevisions,
  parseChannelList,
  sameAvailability,
  saveAvailability,
} from "./availability-logic";
import { useReportUnsaved } from "./unsaved-guard";
import {
  RevisionConflictNotice,
  useAgentErrorText,
} from "./use-agent-error-text";

function Editor({
  slug,
  saved,
  revision,
  onSaved,
  onReload,
}: {
  slug: string;
  saved: AgentAvailability;
  revision: number | undefined;
  onSaved: () => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const errorText = useAgentErrorText();
  const broadReach = useBroadReachConfirm();
  const [draft, setDraft] = useState(saved);
  const [channelsText, setChannelsText] = useState(
    (saved.channels ?? []).join(", "),
  );
  const [principal, setPrincipal] = useState("");
  const [principalInvalid, setPrincipalInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const dirty = !sameAvailability(draft, saved);
  useReportUnsaved("availability", dirty);

  function add() {
    const result = addPrincipal(draft, principal);
    if (!result.ok) {
      setPrincipalInvalid(true);
      return;
    }
    setPrincipalInvalid(false);
    setPrincipal("");
    setDraft(result.next);
  }

  async function save() {
    setBusy(true);
    setError(null);
    setConflict(false);
    // A lead that becomes available to everyone opens what its team
    // delivers; the kernel asks first, and declining saves nothing.
    await broadReach
      .guard(slug, (confirm) =>
        saveAvailability(slug, draft, revision, confirm).then(() => true),
      )
      .then((saved) => (saved ? onSaved() : undefined))
      .catch((cause: unknown) => {
        setConflict(isRevisionConflict(cause));
        setError(errorText(cause));
      });
    setBusy(false);
  }

  return (
    <Pane
      title={t("availability.title")}
      description={t("availability.hint")}
      pad={20}
      gap={16}
    >
      {broadReach.dialog}
      <Stack gap={16}>
        <Switch
          checked={draft.everyone}
          disabled={busy}
          label={t("availability.everyone")}
          description={t("availability.everyone_hint")}
          onChange={(everyone) => setDraft({ ...draft, everyone })}
        />
        <Field
          label={t("availability.principals_label")}
          hint={t("availability.principals_hint")}
          error={
            principalInvalid ? t("availability.principal_invalid") : undefined
          }
        >
          <Row align="end">
            <TextInput
              mono
              className="w-320"
              value={principal}
              disabled={busy}
              placeholder={t("availability.principal_placeholder")}
              onChange={(event) => {
                setPrincipal(event.target.value);
                setPrincipalInvalid(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                add();
              }}
            />
            <Button disabled={busy || principal.trim() === ""} onClick={add}>
              {t("availability.add_principal")}
            </Button>
          </Row>
        </Field>
        {draft.principals.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-8 p-0">
            {draft.principals.map((entry) => (
              <li
                key={entry}
                className="flex items-center gap-4 rounded-control border border-line py-2 pr-2 pl-10"
              >
                <Code size={12}>{entry}</Code>
                <IconButton
                  icon="x"
                  size={26}
                  disabled={busy}
                  label={t("availability.remove_principal", {
                    principal: entry,
                  })}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      principals: draft.principals.filter((p) => p !== entry),
                    })
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <Switch
          checked={draft.channels !== null}
          disabled={busy}
          label={t("availability.restrict_channels")}
          description={t("availability.restrict_channels_hint")}
          onChange={(on) =>
            setDraft({
              ...draft,
              channels: on ? parseChannelList(channelsText) : null,
            })
          }
        />
        {draft.channels !== null && (
          <Field
            label={t("availability.channels_label")}
            hint={t("availability.channels_hint")}
          >
            <TextInput
              mono
              className="w-420"
              value={channelsText}
              disabled={busy}
              placeholder={t("availability.channels_placeholder")}
              onChange={(event) => {
                setChannelsText(event.target.value);
                setDraft({
                  ...draft,
                  channels: parseChannelList(event.target.value),
                });
              }}
            />
          </Field>
        )}
        {!reachesAnybody(draft) && (
          <InlineNotice tone="warn" title={t("availability.reaches_nobody")}>
            {t("availability.reaches_nobody_body")}
          </InlineNotice>
        )}
        {conflict && (
          <RevisionConflictNotice onReload={() => void onReload()} />
        )}
        {error && !conflict && <ErrorBlock what={error} />}
        <Row>
          <Button
            variant="primary"
            disabled={!dirty}
            loading={busy}
            onClick={() => void save()}
          >
            {t("availability.save")}
          </Button>
          <Button
            variant="ghost"
            disabled={!dirty || busy}
            onClick={() => {
              setDraft(saved);
              setChannelsText((saved.channels ?? []).join(", "));
            }}
          >
            {t("button.discard")}
          </Button>
          {dirty ? (
            <Status tone="warn">{t("status.unsaved")}</Status>
          ) : (
            <Hint>{t("status.no_changes")}</Hint>
          )}
        </Row>
      </Stack>
    </Pane>
  );
}

/**
 * The rooms the agent was given to by invitation or by a line (ADR 0389),
 * named as the channels report the chats. A pane only when there is
 * something to show.
 */
function RoomAccessPane({ slug, name }: { slug: string; name: string }) {
  const t = useTranslations("agent_org");
  const channels = useResource(() => listAdminChannels(), []);
  const labelOf = roomLabelIndex(
    (channels.data?.channels ?? []).map((channel) => ({
      channelType: channel.channel_type,
      key: channel.channel_key,
      label: channel.label,
    })),
  );
  return (
    <RoomAccessSection
      slug={slug}
      agentName={name}
      labelOf={labelOf}
      frame={(content) => (
        <Pane title={t("room_access.title")} pad={20}>
          {content}
        </Pane>
      )}
    />
  );
}

/** Who may reach the agent (spec 2042 §5.3). A new agent reaches nobody. */
export function AvailabilityTab({
  slug,
  name,
  availability,
  reloadAgent,
}: {
  slug: string;
  /** Shows the rooms the agent was given to; the canvas has its own list. */
  name?: string;
  availability: AgentAvailability | undefined;
  reloadAgent: () => Promise<void>;
}) {
  return (
    <Stack gap={24}>
      <AvailabilityEditor
        slug={slug}
        availability={availability}
        reloadAgent={reloadAgent}
      />
      {name !== undefined && <RoomAccessPane slug={slug} name={name} />}
    </Stack>
  );
}

function AvailabilityEditor({
  slug,
  availability,
  reloadAgent,
}: {
  slug: string;
  availability: AgentAvailability | undefined;
  reloadAgent: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const revisions = useResource(() => getConfigRevisions(slug), [slug]);

  if (availability === undefined) {
    return (
      <Pane title={t("availability.title")} pad={20}>
        <Hint>{t("availability.not_reported")}</Hint>
      </Pane>
    );
  }
  if (revisions.loading && !revisions.data && revisions.error === undefined) {
    return <Skeleton height={320} />;
  }
  // Without the revision read the form still works; the save is then unchecked.
  const revision =
    revisions.data?.["availability"] ?? (revisions.data ? 0 : undefined);
  const key = `${slug}:${String(revision)}:${JSON.stringify(availability)}`;

  async function reload() {
    await Promise.all([reloadAgent(), revisions.reload()]);
  }

  return (
    <Editor
      key={key}
      slug={slug}
      saved={availability}
      revision={revision}
      onSaved={reload}
      onReload={reload}
    />
  );
}
