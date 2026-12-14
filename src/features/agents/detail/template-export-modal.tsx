"use client";

import { useTranslations } from "next-intl";

import {
  Button,
  CopyButton,
  ErrorBlock,
  Hint,
  Modal,
  Pre,
  Skeleton,
  Stack,
} from "@/components/ui";
import {
  agentTemplateDownloadUrl,
  getAgentTemplateExport,
} from "@/lib/core/agent-templates";
import { useResource } from "@/lib/use-resource";

import { useAgentErrorText } from "./use-agent-error-text";

/**
 * #2049 — the agent as one `agent_templates:` entry: identity, personality,
 * quality and granted capability plugin ids. Never secrets, memory, bindings
 * or availability. JSON shown here, YAML as a download.
 */
export function TemplateExportModal({
  slug,
  onClose,
}: {
  slug: string;
  onClose: () => void;
}) {
  const t = useTranslations("agent_detail");
  const errorText = useAgentErrorText();
  const entry = useResource(() => getAgentTemplateExport(slug), [slug]);
  const json = entry.data
    ? JSON.stringify({ agent_templates: [entry.data] }, null, 2)
    : "";

  return (
    <Modal
      open
      width={640}
      title={t("template.title")}
      description={t("template.hint")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("button.close")}
          </Button>
          {entry.data && (
            <CopyButton value={json} label={t("template.copy_json")} />
          )}
          <Button
            variant="primary"
            icon="download"
            // The server answers the YAML as an attachment: the page stays.
            onClick={() =>
              window.location.assign(agentTemplateDownloadUrl(slug))
            }
          >
            {t("template.download")}
          </Button>
        </>
      }
    >
      <Stack>
        {entry.error !== undefined && !entry.data ? (
          <ErrorBlock
            what={errorText(entry.error)}
            error={entry.error}
            onRetry={() => void entry.reload()}
          />
        ) : !entry.data ? (
          <Skeleton height={240} />
        ) : (
          <>
            <Hint>{t("template.json_label")}</Hint>
            <Pre className="max-h-360 overflow-auto">{json}</Pre>
          </>
        )}
      </Stack>
    </Modal>
  );
}
