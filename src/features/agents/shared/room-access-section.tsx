"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  ConfirmAction,
  CopyValue,
  Hint,
  InlineNotice,
  KeyValueRow,
  Mono,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import { useResource } from "@/lib/use-resource";

import {
  getAgentRoomAccess,
  refreshRoomAccess,
  revokeRoomAccess,
  type UncoveredPerson,
} from "./room-access";
import {
  type RoomAccessFeedback,
  roomAccessFeedback,
  type RoomAccessLine,
  roomAccessLines,
  roomAccessTotal,
  type RoomLabelOf,
} from "./room-access-lines";

const channelName = (type: string) =>
  type.charAt(0).toUpperCase() + type.slice(1);

/**
 * „Teams · Gruppenchat“. An unnamed room shows its id, shortened, with the
 * full id as title and to copy.
 */
export function RoomName({
  channelType,
  chatId,
  label,
  named,
}: {
  channelType: string;
  chatId: string;
  label: string;
  named: boolean;
}) {
  const t = useTranslations("agent_org");
  return (
    <span className="flex flex-wrap items-center gap-x-6 text-13 font-medium text-ink">
      <span>
        {channelName(channelType)} ·{named && ` ${label}`}
      </span>
      {!named && (
        <CopyValue
          value={chatId}
          label={t("room_access.full_id")}
          display={<span title={chatId}>{label}</span>}
        />
      )}
    </span>
  );
}

/**
 * What a line or a refresh gave the people of a room. `context` says which
 * of the two the title speaks of.
 */
export function RoomAccessFeedbackNotice({
  feedback,
  agentName,
  room,
  context,
  onDismiss,
}: {
  feedback: RoomAccessFeedback;
  agentName: string;
  room: string;
  context: "line" | "refresh";
  onDismiss?: () => void;
}) {
  const t = useTranslations("agent_org");
  const values = {
    name: agentName,
    room,
    count: feedback.covered,
    not_covered: feedback.notCovered,
  };
  const granted = feedback.key === "granted";
  return (
    <InlineNotice
      tone={feedback.tone}
      title={t(
        granted
          ? "room_access.feedback.granted_title"
          : `room_access.feedback.${context}_none_title`,
        values,
      )}
      onDismiss={onDismiss}
    >
      <Stack gap={4}>
        <span>
          {t(`room_access.feedback.${feedback.key}`, values)}
          {feedback.notCovered > 0 &&
            ` ${t("room_access.feedback.not_covered", values)}`}
        </span>
        {feedback.detail && (
          // The kernel's own words, in English: only on request.
          <details>
            <summary className="cursor-pointer text-12 text-meta">
              {t("room_access.feedback.detail")}
            </summary>
            <Mono size={12} color="meta">
              {feedback.detail}
            </Mono>
          </details>
        )}
      </Stack>
    </InlineNotice>
  );
}

function personLabel(person: UncoveredPerson): string | null {
  return person.name ?? person.principal?.replace(/^user:/, "") ?? null;
}

function NotCovered({ people }: { people: readonly UncoveredPerson[] }) {
  const t = useTranslations("agent_org");
  return (
    <Stack gap={2}>
      <Hint>{t("room_access.not_covered", { count: people.length })}</Hint>
      {people.map((person, index) => (
        <span
          // Unnamed people have no key of their own.
          key={`${person.principal ?? ""}\u0000${person.name ?? ""}\u0000${index}`}
          className="text-12 text-meta"
        >
          {personLabel(person) ?? t("room_access.unnamed")} ·{" "}
          {t(`room_access.reason.${person.reason}`)}
        </span>
      ))}
    </Stack>
  );
}

/** What a revoke ended, for the confirmation above the list. */
type Revoked = { room: string; ended: number };

function RoomLine({
  slug,
  agentName,
  line,
  onChanged,
  onRevoked,
}: {
  slug: string;
  agentName: string;
  line: RoomAccessLine;
  onChanged: () => Promise<void>;
  onRevoked: (revoked: Revoked) => void;
}) {
  const t = useTranslations("agent_org");
  const format = useFormatter();
  const [feedback, setFeedback] = useState<RoomAccessFeedback | null>(null);
  const roomText = `${channelName(line.channelType)} · ${line.label}`;
  const values = { name: agentName, room: roomText };
  const sourceKey =
    line.sources.length > 1
      ? "both"
      : (line.sources[0] ?? (line.botPresent ? "invitation" : "binding"));
  const givers = (list: readonly string[]) =>
    format.list(
      list.map((giver) => giver.replace(/^user:/, "")),
      { type: "conjunction" },
    );
  const held = line.active + line.resting;
  // A room whose access only rests says so once, instead of „nobody“.
  const restsOnly = line.active === 0 && line.resting > 0;
  const restingGivers = givers(line.restingGivers);
  return (
    <Stack gap={4}>
      <RoomName
        channelType={line.channelType}
        chatId={line.chatId}
        label={line.label}
        named={line.named}
      />
      <span className="text-13 text-text">
        <span className="tabular-nums">
          {restsOnly
            ? t("room_access.resting_only", { count: line.resting })
            : t("room_access.people", { count: line.active })}
        </span>
        {" · "}
        {t(`room_access.source.${sourceKey}`)}
        {line.givers.length > 0 &&
          ` · ${t("room_access.given_by", { givers: givers(line.givers) })}`}
      </span>
      {restsOnly ? (
        <Hint>{t("room_access.resting_why", { givers: restingGivers })}</Hint>
      ) : (
        line.resting > 0 && (
          <Hint>
            {t("room_access.resting", {
              count: line.resting,
              givers: restingGivers,
            })}
          </Hint>
        )
      )}
      {line.refusal && (
        <Hint>{t(`room_access.refusal.${line.refusal}`, values)}</Hint>
      )}
      {line.notCovered.length > 0 && <NotCovered people={line.notCovered} />}
      {feedback && (
        <RoomAccessFeedbackNotice
          feedback={feedback}
          agentName={agentName}
          room={roomText}
          context="refresh"
          onDismiss={() => setFeedback(null)}
        />
      )}
      <div className="flex flex-wrap items-center gap-12">
        <ConfirmAction
          level={1}
          confirmVariant="primary"
          title={t("room_access.refresh_title", values)}
          confirmLabel={t("room_access.refresh_confirm")}
          onConfirm={async () => {
            const result = await refreshRoomAccess(
              slug,
              line.channelType,
              line.chatId,
            );
            setFeedback(roomAccessFeedback(result));
            await onChanged();
          }}
          trigger={({ start, busy }) => (
            <TextLink icon="refresh" disabled={busy} onClick={start}>
              {t("room_access.refresh")}
            </TextLink>
          )}
        >
          {t("room_access.refresh_body", values)}
        </ConfirmAction>
        {held > 0 && (
          <ConfirmAction
            level={1}
            tone="warn"
            title={t("room_access.revoke_title", values)}
            confirmLabel={t("room_access.revoke_confirm")}
            onConfirm={async () => {
              setFeedback(null);
              const ended = await revokeRoomAccess(
                slug,
                line.channelType,
                line.chatId,
              );
              onRevoked({ room: roomText, ended });
              await onChanged();
            }}
            trigger={({ start, busy }) => (
              <TextLink disabled={busy} onClick={start}>
                {t("room_access.revoke")}
              </TextLink>
            )}
          >
            {t("room_access.revoke_body", { ...values, count: held })}
            {line.sources.includes("binding") &&
              ` ${t("room_access.revoke_line_stays")}`}
          </ConfirmAction>
        )}
      </div>
    </Stack>
  );
}

/**
 * The rooms an agent was given to by invitation or by a line (ADR 0389), in
 * addition to its own availability. Shows nothing on a kernel that does not
 * know room access, and nothing while the agent has no room.
 */
export function RoomAccessSection({
  slug,
  agentName,
  labelOf,
  reloadKey,
  leadsTeam = false,
  frame = (content) => content,
}: {
  slug: string;
  agentName: string;
  labelOf: RoomLabelOf;
  /** The agent leads a team: in its rooms it may ask the team as well. */
  leadsTeam?: boolean;
  /** Changes when something the list depends on was written elsewhere. */
  reloadKey?: string;
  /** Wraps the section, e.g. in a pane; not called when it shows nothing. */
  frame?: (content: ReactNode) => ReactNode;
}) {
  const t = useTranslations("agent_org");
  const rooms = useResource(() => getAgentRoomAccess(slug), [slug, reloadKey]);
  const [revoked, setRevoked] = useState<Revoked | null>(null);
  const revokedNotice = revoked && (
    <InlineNotice
      tone="info"
      title={t("room_access.revoked", {
        room: revoked.room,
        count: revoked.ended,
      })}
      onDismiss={() => setRevoked(null)}
    />
  );
  if (rooms.error !== undefined) {
    return frame(
      <KeyValueRow label={t("room_access.label")}>
        <Status tone="rest">{t("room_access.unavailable")}</Status>
      </KeyValueRow>,
    );
  }
  // Loading, an older kernel (null) and no room at all show nothing, but
  // the last room taken back still says so.
  if (!rooms.data || rooms.data.length === 0) {
    return revokedNotice ? frame(revokedNotice) : null;
  }
  const total = roomAccessTotal(rooms.data);
  const lines = roomAccessLines(rooms.data, labelOf);
  return frame(
    <Stack gap={8}>
      {revokedNotice}
      <KeyValueRow
        label={
          <span className="whitespace-nowrap">{t("room_access.label")}</span>
        }
      >
        <span className="tabular-nums">
          {[
            total.rooms === 0
              ? t("room_access.total_none")
              : t("room_access.total", total),
            ...(total.resting > 0
              ? [t("room_access.total_resting", total)]
              : []),
          ].join(" · ")}
        </span>
      </KeyValueRow>
      <Hint>{t("room_access.hint", { name: agentName })}</Hint>
      {leadsTeam && total.rooms > 0 && (
        <Hint>{t("room_access.team_hint", { name: agentName })}</Hint>
      )}
      {lines.map((line) => (
        <RoomLine
          key={`${line.channelType}\u0000${line.chatId}`}
          slug={slug}
          agentName={agentName}
          line={line}
          onChanged={rooms.reload}
          onRevoked={setRevoked}
        />
      ))}
    </Stack>,
  );
}
