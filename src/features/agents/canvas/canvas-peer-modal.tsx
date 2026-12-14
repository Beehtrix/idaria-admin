"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, Modal, Radio, RadioGroup } from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";

import type { ConnectionRefusal } from "./canvas-model";
import { teamRefusal, type TeamRelation } from "./canvas-team-api";

type Meaning = "team" | "ask";

/**
 * A line drawn from one agent to another can mean two things: a team (the
 * source leads, the target belongs to it) or „may ask“ (one consultation
 * grant). This asks which, and writes nothing: the choice opens the dialog
 * that says what it grants.
 */
export function CanvasPeerModal({
  from,
  to,
  teams,
  askRefusal,
  onTeam,
  onAsk,
  onClose,
}: {
  from: AdminAgentDto;
  to: AdminAgentDto;
  teams: readonly TeamRelation[];
  /** Why „may ask“ cannot be drawn between the two; `null` = it can. */
  askRefusal: ConnectionRefusal | null;
  onTeam: () => void;
  onAsk: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_org");
  const tCanvas = useTranslations("agent_canvas");
  const tGlobal = useTranslations("global");
  const teamReason = teamRefusal(from, to, teams);
  const [meaning, setMeaning] = useState<Meaning | null>(
    teamReason === null ? "team" : askRefusal === null ? "ask" : null,
  );
  const names = { from: from.name, to: to.name };
  return (
    <Modal
      open
      width={520}
      onClose={onClose}
      title={t("peer.title", names)}
      description={t("peer.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={meaning === null}
            onClick={meaning === "team" ? onTeam : onAsk}
          >
            {t("peer.submit")}
          </Button>
        </>
      }
    >
      <RadioGroup
        aria-label={t("peer.title", names)}
        value={meaning ?? undefined}
        onChange={(value) => setMeaning(value as Meaning)}
      >
        <Radio
          value="team"
          disabled={teamReason !== null}
          label={t("peer.team", names)}
          description={
            teamReason
              ? t(`team.refusal.${teamReason}`)
              : t("peer.team_hint", names)
          }
        />
        <Radio
          value="ask"
          disabled={askRefusal !== null}
          label={t("peer.ask", names)}
          description={
            askRefusal ? tCanvas(`refusal.${askRefusal}`) : t("peer.ask_hint")
          }
        />
      </RadioGroup>
    </Modal>
  );
}
