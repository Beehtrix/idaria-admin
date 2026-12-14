"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  Hint,
  InlineNotice,
  Modal,
  Mono,
  Pane,
  Status,
  Table,
  TableScroll,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import {
  createHelper,
  deleteHelper,
  type HelperNode,
  patchHelper,
} from "@/lib/core/agent-builder";
import type { BuilderModelInfo } from "@/lib/core/builder-types";

import { useErrorText } from "../shared/use-error-text";
import { helperDraftOf, HelperForm, helperInputOf } from "./helper-form";

/**
 * Helpers (helpers): internal to their agent, offered to it as a tool.
 * The kernel refuses a colliding name or a model the agent's policy does not
 * allow (#2050) and marks an enabled helper it put out of service.
 */
export function HelpersPane({
  slug,
  helpers,
  models,
  reload,
}: {
  slug: string;
  helpers: readonly HelperNode[];
  models: readonly BuilderModelInfo[];
  reload: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const errorText = useErrorText("helper.error", "agent_detail");
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(draft: ReturnType<typeof helperDraftOf>) {
    setError(null);
    await createHelper(slug, helperInputOf(draft))
      .then(async () => {
        setCreating(false);
        await reload();
      })
      .catch((cause: unknown) => setError(errorText(cause)));
  }

  async function update(id: string, draft: ReturnType<typeof helperDraftOf>) {
    setError(null);
    await patchHelper(slug, id, helperInputOf(draft))
      .then(async () => {
        setOpen(null);
        await reload();
      })
      .catch((cause: unknown) => setError(errorText(cause)));
  }

  return (
    <Pane
      flush
      title={t("helper.title")}
      description={t("helper.hint")}
      actions={
        <Button
          size={32}
          icon="plus"
          onClick={() => {
            setError(null);
            setCreating(true);
          }}
        >
          {t("helper.add")}
        </Button>
      }
    >
      {helpers.length === 0 ? (
        <div className="px-18 pb-14">
          <Hint>{t("helper.empty")}</Hint>
        </div>
      ) : (
        <TableScroll>
          <Table rowHeight={52}>
            <thead>
              <tr>
                <Th>{t("helper.name")}</Th>
                <Th>{t("helper.model")}</Th>
                <Th className="w-200">{t("helper.state")}</Th>
                <Th className="w-120" />
              </tr>
            </thead>
            <tbody>
              {helpers.map((node) => (
                <Tr
                  key={node.id}
                  selected={open === node.id}
                  muted={node.status === "disabled"}
                  onClick={() => {
                    setError(null);
                    setOpen(open === node.id ? null : node.id);
                  }}
                  detail={
                    open === node.id ? (
                      <>
                        {node.outOfService && (
                          <InlineNotice
                            tone="down"
                            title={t("helper.out_of_service")}
                          >
                            {t(
                              `helper.out_of_service_code.${node.outOfService.code}`,
                            )}{" "}
                            {t("helper.reason", {
                              reason: node.outOfService.reason,
                            })}
                          </InlineNotice>
                        )}
                        <HelperForm
                          initial={helperDraftOf(node)}
                          models={models}
                          submitLabel={t("helper.save")}
                          error={error}
                          onSubmit={(draft) => update(node.id, draft)}
                          onCancel={() => setOpen(null)}
                        />
                      </>
                    ) : undefined
                  }
                >
                  <Td strong>{node.name}</Td>
                  <Td>
                    {node.model ? (
                      <Mono size={12}>{node.model}</Mono>
                    ) : (
                      <Hint>{t("helper.model_default")}</Hint>
                    )}
                  </Td>
                  <Td>
                    {node.outOfService ? (
                      <Status tone="down">
                        {t("helper.out_of_service_short")}
                      </Status>
                    ) : (
                      <Status tone={node.status === "enabled" ? "ok" : "rest"}>
                        {t(`helper.status.${node.status}`)}
                      </Status>
                    )}
                  </Td>
                  <Td
                    align="right"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <ConfirmAction
                      level={1}
                      tone="warn"
                      title={t("helper.delete_title", { name: node.name })}
                      confirmLabel={t("helper.delete")}
                      onConfirm={() =>
                        deleteHelper(slug, node.id).then(() => reload())
                      }
                      trigger={({ start }) => (
                        <Button size={32} variant="ghost" onClick={start}>
                          {t("helper.delete")}
                        </Button>
                      )}
                    >
                      {t("helper.delete_body")}
                    </ConfirmAction>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
      {creating && (
        <Modal
          open
          width={620}
          title={t("helper.add")}
          description={t("helper.add_hint")}
          onClose={() => setCreating(false)}
        >
          <HelperForm
            initial={helperDraftOf(null)}
            models={models}
            submitLabel={t("helper.create")}
            error={error}
            onSubmit={create}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </Pane>
  );
}
