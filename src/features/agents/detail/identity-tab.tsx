"use client";

import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import {
  Button,
  ErrorBlock,
  Hint,
  InlineNotice,
  Pane,
  Segmented,
  Skeleton,
  Spacer,
  Stack,
  Status,
} from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import {
  type AgentIdentityDto,
  type AgentIdentityInput,
  type AgentIdentityWriteDto,
  type AnswerVerbosity,
  deleteAgentAvatar,
  getAgentIdentity,
  isAnswerVerbosity,
  saveAgentIdentity,
  uploadAgentAvatar,
} from "@/lib/core/agent-identity";
import type { QualityConfig } from "@/lib/core/builder-types";
import {
  issueAxis,
  type ModeratorContractIssue,
  parseModeratorRefusal,
} from "@/lib/core/moderators";
import type {
  PersonalityAxisKey,
  PersonalityConfig,
} from "@/lib/core/personality-types";
import { useResource } from "@/lib/use-resource";

import { snakeKey, useErrorText } from "../shared/use-error-text";
import { isRevisionConflict } from "./agent-errors";
import {
  CharacterEditor,
  type CharacterIssues,
  PersonalityOverview,
  usePersonalityConflicts,
} from "./identity-character";
import {
  ContractIssuesNotice,
  ISSUE_INSTRUCTIONS,
  ISSUE_NOTES,
  ISSUE_SYCOPHANCY,
  ModeratorLanguagePane,
} from "./identity-moderator";
import {
  BoundariesEditor,
  COLOR,
  ProfileEditor,
  type ProfileForm,
  PromptPreview,
} from "./identity-sections";
import { useModeratorIssueText } from "./moderator-readiness";
import { useReportUnsaved } from "./unsaved-guard";
import {
  RevisionConflictNotice,
  useAgentErrorText,
} from "./use-agent-error-text";

const SECTIONS = ["profile", "character", "boundaries", "prompt"] as const;
type Section = (typeof SECTIONS)[number];

type Draft = {
  form: ProfileForm;
  /** BCP 47 tag, `""` = the installation language (moderators only). */
  language: string;
  instructions: string;
  personality: PersonalityConfig;
  quality: QualityConfig;
  customText: string;
};

function toDraft(dto: AgentIdentityDto): Draft {
  const identity = dto.identity;
  return {
    form: {
      display_name: identity.display_name ?? "",
      short_description: identity.short_description ?? "",
      long_description: identity.long_description ?? "",
      accent_color: identity.accent_color ?? "",
      verbosity: identity.verbosity ?? "",
    },
    language: identity.language ?? "",
    instructions: identity.instructions ?? "",
    personality: identity.personality ?? {},
    quality: identity.quality ?? {},
    customText: (identity.quality?.boundaries?.custom ?? []).join("\n"),
  };
}

function orNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function compact<T extends object>(value: T): T | null {
  return Object.keys(value).length > 0 ? value : null;
}

function normalizeQuality(draft: Draft): QualityConfig {
  const presets = draft.quality.boundaries?.presets ?? [];
  const custom = draft.customText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const boundaries = {
    ...(presets.length > 0 ? { presets } : {}),
    ...(custom.length > 0 ? { custom } : {}),
  };
  return {
    ...(draft.quality.sycophancy
      ? { sycophancy: draft.quality.sycophancy }
      : {}),
    ...(Object.keys(boundaries).length > 0 ? { boundaries } : {}),
  };
}

function toInput(draft: Draft, saved?: Draft): AgentIdentityInput {
  const verbosity = draft.form.verbosity;
  return {
    // The kernel keeps the stored language when the field is absent; it is
    // sent only when the administrator changed it (`null` = installation language).
    ...(saved && draft.language !== saved.language
      ? { language: orNull(draft.language) }
      : {}),
    display_name: orNull(draft.form.display_name),
    short_description: orNull(draft.form.short_description),
    long_description: orNull(draft.form.long_description),
    instructions: orNull(draft.instructions),
    accent_color: orNull(draft.form.accent_color),
    verbosity: isAnswerVerbosity(verbosity)
      ? (verbosity as AnswerVerbosity)
      : null,
    personality: compact(draft.personality),
    quality: compact(normalizeQuality(draft)),
  };
}

/** Number of top-level fields that differ, for the unsaved count. */
function countChanges(a: AgentIdentityInput, b: AgentIdentityInput): number {
  const keys = [
    ...new Set([...Object.keys(a), ...Object.keys(b)]),
  ] as (keyof AgentIdentityInput)[];
  return keys.filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]))
    .length;
}

function Editor({
  slug,
  dto: loaded,
  moderator,
  onReload,
}: {
  slug: string;
  dto: AgentIdentityDto;
  moderator: boolean;
  onReload: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  // ADR 0398 — name and colour reach a Teams app only with the M365 connector.
  const teamsIdentity = useHasCapability("teamsProvisioner");
  const errorText = useAgentErrorText();
  const avatarErrorText = useErrorText();
  const issueText = useModeratorIssueText();
  /** ADR 0216 — the revision the form was read at; sent with the save. */
  const [baseRevision, setBaseRevision] = useState(loaded.identity.revision);
  const [conflict, setConflict] = useState(false);
  const [issues, setIssues] = useState<readonly ModeratorContractIssue[]>([]);
  const [dto, setDto] = useState(loaded);
  const [saved, setSaved] = useState(() => toDraft(loaded));
  const [draft, setDraft] = useState(saved);
  const [section, setSection] = useState<Section>("profile");
  const [busy, setBusy] = useState<"save" | "avatar" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AgentIdentityWriteDto | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  const quality = useMemo(() => normalizeQuality(draft), [draft]);
  const { warnings, byAxis } = usePersonalityConflicts(
    quality,
    draft.personality,
  );
  const changes = useMemo(
    () => countChanges(toInput(saved, saved), toInput(draft, saved)),
    [saved, draft],
  );
  const colorInvalid =
    draft.form.accent_color.trim() !== "" &&
    !COLOR.test(draft.form.accent_color.trim());
  const dirty = changes > 0;
  useReportUnsaved("identity", dirty);

  const characterIssues = useMemo<CharacterIssues>(() => {
    const axes: Partial<Record<PersonalityAxisKey, string>> = {};
    for (const issue of issues) {
      const axis = issueAxis(issue.path);
      if (axis && axes[axis] === undefined) axes[axis] = issueText(issue);
    }
    const textFor = (path: string) => {
      const found = issues.filter((i) => i.path === path).map(issueText);
      return found.length > 0 ? found.join(" ") : undefined;
    };
    return {
      axes,
      instructions: textFor(ISSUE_INSTRUCTIONS),
      notes: textFor(ISSUE_NOTES),
    };
  }, [issues, issueText]);
  const sycophancyIssue = issues
    .filter((issue) => issue.path === ISSUE_SYCOPHANCY)
    .map(issueText)
    .join(" ");

  const apply = useCallback((next: AgentIdentityDto) => {
    const fresh = toDraft(next);
    setDto(next);
    setBaseRevision(next.identity.revision);
    setSaved(fresh);
    setDraft(fresh);
  }, []);

  async function save() {
    setBusy("save");
    setError(null);
    setConflict(false);
    await saveAgentIdentity(slug, {
      ...toInput(draft, saved),
      expected_revision: baseRevision,
    })
      .then((result) => {
        apply(result);
        setOutcome(result);
        setIssues([]);
      })
      .catch((cause: unknown) => {
        // The edits stay in the form: re-reading would erase them.
        const refusal = parseModeratorRefusal(cause);
        setIssues(refusal?.kind === "contract" ? refusal.issues : []);
        setConflict(isRevisionConflict(cause));
        setError(errorText(cause));
      });
    setBusy(null);
  }

  async function avatar(op: () => Promise<AgentIdentityWriteDto>) {
    setBusy("avatar");
    setAvatarError(null);
    await op()
      .then((result) => {
        setOutcome(result);
        if (!dirty) {
          apply(result);
          return;
        }
        // The avatar has its own save path: keep unsaved text as typed. The
        // baseline follows only when this write was the only change since it
        // was read, so an edit from elsewhere still surfaces as a conflict.
        setDto(result);
        setBaseRevision((prev) =>
          result.identity.revision === prev + 1
            ? result.identity.revision
            : prev,
        );
      })
      .catch((cause: unknown) => setAvatarError(avatarErrorText(cause)));
    setBusy(null);
  }

  const disabled = busy !== null;
  const dropped = outcome?.dropped_boundary_presets ?? [];
  // A dismissed warning comes back once its conflict has cleared and returns.
  const stale = [...dismissed].filter(
    (id) => !warnings.some((warning) => warning.id === id),
  );
  if (stale.length > 0) {
    setDismissed(new Set([...dismissed].filter((id) => !stale.includes(id))));
  }

  const visibleWarnings = warnings.filter(
    (warning) => !dismissed.has(warning.id),
  );

  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center justify-start gap-16">
        <Segmented
          aria-label={t("identity.heading")}
          value={section}
          options={SECTIONS.map((value) => ({
            value,
            label: t(`section.${value}`),
          }))}
          onChange={setSection}
        />
        <Hint>{t("identity.section_hint")}</Hint>
      </div>
      <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)] items-start gap-20">
        <div className="flex min-w-0 flex-col gap-16">
          {visibleWarnings.map((warning) => (
            <InlineNotice
              key={warning.id}
              tone="warn"
              title={t(`conflict.${snakeKey(warning.messageKey)}.title`, {
                directness: draft.personality.axes?.directness ?? 50,
              })}
              onDismiss={
                warning.severity === "hard"
                  ? () =>
                      setDismissed((current) =>
                        new Set(current).add(warning.id),
                      )
                  : undefined
              }
              dismissLabel={t("button.later")}
            >
              {t(`conflict.${snakeKey(warning.messageKey)}.body`)}
            </InlineNotice>
          ))}
          {section === "profile" && (
            <ProfileEditor
              dto={dto}
              form={draft.form}
              disabled={disabled}
              avatarBusy={busy === "avatar"}
              avatarError={avatarError}
              onForm={(change) =>
                setDraft((current) => ({
                  ...current,
                  form: { ...current.form, ...change },
                }))
              }
              onUpload={(file) =>
                void avatar(() => uploadAgentAvatar(slug, file))
              }
              onRemoveAvatar={() => void avatar(() => deleteAgentAvatar(slug))}
            />
          )}
          {section === "profile" && moderator && (
            <ModeratorLanguagePane
              value={draft.language}
              disabled={disabled}
              onChange={(language) =>
                setDraft((current) => ({ ...current, language }))
              }
            />
          )}
          {section === "character" && (
            <CharacterEditor
              personality={draft.personality}
              baseline={dto.personality_baseline}
              instructions={draft.instructions}
              disabled={disabled}
              byAxis={byAxis}
              moderator={moderator}
              issues={characterIssues}
              onPersonality={(personality) => {
                setIssues((current) =>
                  current.filter((i) => !i.path.startsWith("personality.")),
                );
                setDraft((current) => ({ ...current, personality }));
              }}
              onInstructions={(instructions) => {
                setIssues((current) =>
                  current.filter((i) => i.path !== ISSUE_INSTRUCTIONS),
                );
                setDraft((current) => ({ ...current, instructions }));
              }}
            />
          )}
          {section === "boundaries" && (
            <BoundariesEditor
              quality={draft.quality}
              customText={draft.customText}
              disabled={disabled}
              moderator={moderator}
              sycophancyError={sycophancyIssue || undefined}
              onQuality={(next) => {
                setIssues((current) =>
                  current.filter((i) => i.path !== ISSUE_SYCOPHANCY),
                );
                setDraft((current) => ({ ...current, quality: next }));
              }}
              onCustomText={(customText) =>
                setDraft((current) => ({ ...current, customText }))
              }
            />
          )}
          {section === "prompt" && (
            <PromptPreview dto={dto} dirty={dirty} moderator={moderator} />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-16">
          {section === "character" && (
            <PersonalityOverview
              personality={draft.personality}
              baseline={dto.personality_baseline}
              byAxis={byAxis}
              moderator={moderator}
            />
          )}
          {teamsIdentity ? (
            <Pane title={t("identity.teams_title")} pad={16} gap={8}>
              <Stack>
                <span className="text-13 font-normal text-text">
                  {outcome
                    ? t(`identity.republish.${outcome.republish}`)
                    : t("identity.teams_body")}
                </span>
                <Hint>{t("identity.teams_hint")}</Hint>
                <Hint>
                  {t("identity.revision", { revision: dto.identity.revision })}
                </Hint>
              </Stack>
            </Pane>
          ) : (
            <Hint>
              {t("identity.revision", { revision: dto.identity.revision })}
            </Hint>
          )}
          {dropped.length > 0 && (
            <InlineNotice
              tone="warn"
              title={t("identity.dropped_presets", {
                ids: dropped.join(", "),
              })}
            />
          )}
        </div>
      </div>
      {conflict && <RevisionConflictNotice onReload={() => void onReload()} />}
      {error && !conflict && issues.length === 0 && <ErrorBlock what={error} />}
      {issues.length > 0 && (
        <ContractIssuesNotice title={error ?? ""} issues={issues} />
      )}
      <div className="glass-lit flex flex-wrap items-center gap-12 rounded-12 border border-line-strong px-16 py-12 shadow-lit">
        {dirty ? (
          <Status tone="warn">{t("status.unsaved", { count: changes })}</Status>
        ) : (
          <Hint>{t("status.no_changes")}</Hint>
        )}
        <Spacer />
        <Button
          variant="ghost"
          disabled={!dirty || disabled}
          onClick={() => setDraft(saved)}
        >
          {t("button.discard")}
        </Button>
        <Button
          variant="primary"
          disabled={!dirty || colorInvalid}
          loading={busy === "save"}
          onClick={() => void save()}
        >
          {t("identity.save")}
        </Button>
      </div>
    </>
  );
}

export function IdentityTab({
  slug,
  moderator = false,
}: {
  slug: string;
  /** #2066 — constrain the editor to the neutrality contract. */
  moderator?: boolean;
}) {
  const t = useTranslations("agents");
  const errorText = useErrorText();
  const identity = useResource(() => getAgentIdentity(slug), [slug]);

  if (identity.error !== undefined && !identity.data) {
    return (
      <ErrorBlock
        title={t("identity.heading")}
        what={errorText(identity.error)}
        error={identity.error}
        onRetry={() => void identity.reload()}
      />
    );
  }
  if (!identity.data) return <Skeleton height={420} />;
  return (
    <Editor
      key={`${slug}:${String(identity.data.identity.revision)}`}
      slug={slug}
      dto={identity.data}
      moderator={moderator}
      onReload={identity.reload}
    />
  );
}
