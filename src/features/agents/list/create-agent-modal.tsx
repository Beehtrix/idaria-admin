"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Modal,
  Stack,
  Switch,
  TextArea,
  TextInput,
} from "@/components/ui";
import {
  type AgentAvailability,
  NEW_AGENT_AVAILABILITY,
  setAgentAvailability,
} from "@/lib/core/agent-availability";
import {
  type AgentCreateDeps,
  runAgentCreateFlow,
  slugFromName,
} from "@/lib/core/agent-create-flow";
import { saveAgentIdentity } from "@/lib/core/agent-identity";
import {
  AGENT_SLUG_MAX_LENGTH,
  AGENT_SLUG_PATTERN,
  matchesHtmlPattern,
} from "@/lib/core/agent-slug";
import {
  type AgentTemplatePrefillDto,
  getAgentTemplatePrefill,
  listAgentTemplates,
} from "@/lib/core/agent-templates";
import {
  createAdminAgent,
  patchAdminAgent,
  replaceAgentPlugins,
  STANDARD_BLUEPRINT,
} from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { AvailabilityEditor } from "../shared/availability-editor";
import { useBroadReachConfirm } from "../shared/broad-reach";
import { useErrorText } from "../shared/use-error-text";
import {
  blueprintPluginNotRunning,
  type CreateFailure,
  isSlugTaken,
} from "./create-flow";
import { CreateOutcome } from "./create-outcome";
import {
  BLANK,
  TemplateCapabilities,
  templateKey,
  TemplateSourceField,
} from "./create-template-fields";

const NAME_MAX = 120;
const DESCRIPTION_MAX = 2000;

function detailHref(slug: string) {
  return `/agents/all/${encodeURIComponent(slug)}`;
}

/**
 * Creates an agent (blank or from an agent template, through
 * `runAgentCreateFlow`) or, with `blueprint`, an agent of that blueprint.
 * The blueprint is fixed for life; its agent page opens next.
 */
export function CreateAgentModal({
  blueprint,
  onCreated,
  onClose,
}: {
  /** Absent: a standard agent. */
  blueprint?: { id: string; name: string };
  /** Absent: the new agent's page opens. */
  onCreated?: (slug: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("agents");
  const ti = useTranslations("agents_index");
  const router = useRouter();
  const errorText = useErrorText();
  const broadReach = useBroadReachConfirm();
  const isStandard = !blueprint || blueprint.id === STANDARD_BLUEPRINT;
  const templates = useResource(
    () => (isStandard ? listAgentTemplates() : Promise.resolve([])),
    [isStandard],
  );

  const [source, setSource] = useState(BLANK);
  const [prefill, setPrefill] = useState<AgentTemplatePrefillDto | null>(null);
  const [prefillError, setPrefillError] = useState<unknown>(undefined);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [availability, setAvailability] = useState<AgentAvailability>(
    NEW_AGENT_AVAILABILITY,
  );
  const [enable, setEnable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [failure, setFailure] = useState<{
    result: CreateFailure;
    cause: unknown;
  } | null>(null);
  const lastError = useRef<unknown>(undefined);
  const finish = (created: string) =>
    onCreated ? onCreated(created) : router.push(detailHref(created));

  const trimmedSlug = slug.trim();
  const slugInvalid =
    trimmedSlug.length > 0 &&
    !matchesHtmlPattern(AGENT_SLUG_PATTERN, trimmedSlug);
  const selected = templates.data?.find(
    (template) => templateKey(template) === source,
  );
  const blocked =
    (selected !== undefined && !selected.blueprint_available) ||
    (source !== BLANK && prefill === null);
  const ready =
    trimmedSlug.length > 0 &&
    name.trim().length > 0 &&
    !slugInvalid &&
    !blocked;
  const slugTaken = isSlugTaken(error);
  const notRunning = blueprintPluginNotRunning(error);

  function applyName(next: string) {
    setName(next);
    if (!slugTouched) setSlug(slugFromName(next));
  }

  async function chooseSource(key: string) {
    setSource(key);
    setPrefill(null);
    setPrefillError(undefined);
    setChosen(new Set());
    const template = templates.data?.find(
      (entry) => templateKey(entry) === key,
    );
    if (!template) return;
    await getAgentTemplatePrefill(template.plugin_id, template.template_id)
      .then((loaded) => {
        setPrefill(loaded);
        applyName(loaded.agent.name);
        setDescription(loaded.agent.description ?? "");
      })
      .catch((cause: unknown) => setPrefillError(cause));
  }

  function toggle(pluginId: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(pluginId)) next.delete(pluginId);
      else next.add(pluginId);
      return next;
    });
  }

  /** Each step remembers what it threw: the flow itself keeps only text. */
  function remember<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
    return (...args: A) =>
      fn(...args).catch((cause: unknown) => {
        lastError.current = cause;
        throw cause;
      });
  }

  async function submitStandard() {
    const agentName = name.trim();
    const deps: AgentCreateDeps = {
      createDraft: remember((input) => createAdminAgent(input)),
      saveIdentity: remember((target, identity) =>
        saveAgentIdentity(target, identity),
      ),
      setAvailability: remember((target, value) =>
        setAgentAvailability(target, value),
      ),
      grant: remember(
        async (target, pluginIds) =>
          (await broadReach.guard(agentName, async (confirm) => {
            await replaceAgentPlugins(
              target,
              pluginIds.map((id) => ({ id, enabled: true })),
              { confirmBroadReach: confirm },
            );
            return true;
          })) === true,
      ),
      enable: remember((target) =>
        patchAdminAgent(target, { status: "enabled" }),
      ),
    };
    lastError.current = undefined;
    const outcome = await runAgentCreateFlow(
      {
        slug: trimmedSlug,
        agent: {
          name: agentName,
          ...(description.trim() ? { description: description.trim() } : {}),
          blueprint: prefill?.agent.blueprint ?? STANDARD_BLUEPRINT,
        },
        identity: prefill ? { ...prefill.identity, accent_color: null } : null,
        availability,
        pluginIds: [...chosen],
        enable,
      },
      deps,
    );
    if (outcome.ok) {
      finish(outcome.slug);
      return;
    }
    // Nothing exists yet: the form stays, with the reason at the field.
    if (outcome.failedStep === "create") {
      setError(lastError.current ?? new Error(outcome.error));
      return;
    }
    setFailure({ result: outcome, cause: lastError.current });
  }

  async function submitBlueprint(id: string) {
    await createAdminAgent({
      slug: trimmedSlug,
      name: name.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      blueprint: id,
    })
      .then((created) => finish(created.slug))
      .catch((cause: unknown) => setError(cause));
  }

  async function submit() {
    setBusy(true);
    setError(undefined);
    if (isStandard) await submitStandard();
    else if (blueprint) await submitBlueprint(blueprint.id);
    setBusy(false);
  }

  const title = isStandard
    ? t("create.title")
    : ti("create.blueprint_title", { name: blueprint?.name ?? "" });

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={title}
      description={isStandard ? undefined : ti("create.blueprint_hint")}
      width={isStandard ? 620 : 520}
      footer={
        failure ? undefined : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              {t("button.cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              disabled={!ready}
              loading={busy}
            >
              {t("create.submit")}
            </Button>
          </>
        )
      }
    >
      {broadReach.dialog}
      {failure ? (
        <CreateOutcome
          result={failure.result}
          cause={failure.cause}
          onClose={onClose}
          onOpen={(target) => router.push(detailHref(target))}
        />
      ) : (
        <Stack>
          {isStandard && (
            <TemplateSourceField
              templates={templates.data}
              templatesError={templates.error}
              source={source}
              selected={selected}
              prefillError={prefillError}
              disabled={busy}
              onChoose={(key) => void chooseSource(key)}
            />
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-14">
            <Field label={t("create.name")} required>
              <TextInput
                value={name}
                maxLength={NAME_MAX}
                disabled={busy}
                onChange={(event) => applyName(event.target.value)}
              />
            </Field>
            <Field
              label={t("create.slug")}
              required
              hint={t("create.slug_hint")}
              error={
                slugInvalid
                  ? t("create.slug_invalid")
                  : slugTaken
                    ? t("create.slug_taken")
                    : undefined
              }
            >
              <TextInput
                mono
                value={slug}
                maxLength={AGENT_SLUG_MAX_LENGTH}
                disabled={busy}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(event.target.value);
                }}
              />
            </Field>
          </div>
          <Field
            label={t("create.description")}
            qualifier={t("label.optional")}
          >
            <TextArea
              rows={3}
              value={description}
              maxLength={DESCRIPTION_MAX}
              disabled={busy}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          {isStandard && prefill && (
            <TemplateCapabilities
              prefill={prefill}
              chosen={chosen}
              disabled={busy}
              onToggle={toggle}
            />
          )}
          {isStandard && (
            <>
              <AvailabilityEditor
                value={availability}
                onChange={setAvailability}
                disabled={busy}
              />
              <Switch
                label={ti("create.enable")}
                description={ti("create.enable_hint")}
                checked={enable}
                disabled={busy}
                onChange={setEnable}
              />
            </>
          )}
          {error !== undefined && !slugTaken && (
            <ErrorBlock
              error={error}
              what={
                notRunning
                  ? ti("create.blueprint_plugin_not_running", {
                      plugin: notRunning,
                    })
                  : errorText(error)
              }
            />
          )}
        </Stack>
      )}
    </Modal>
  );
}
