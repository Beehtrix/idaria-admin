"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  BusyNotice,
  Button,
  ErrorBlock,
  Hint,
  InlineNotice,
  Modal,
  Row,
  Skeleton,
  Stack,
  TextLink,
} from "@/components/ui";
import { AddServerModal } from "@/features/mcp/add-server-modal";
import { discoverNotice } from "@/features/mcp/mcp-lib";
import { ServerAuth } from "@/features/mcp/server-auth";
import {
  discoverMcpTools,
  getMcpAuthStatus,
  listMcpServers,
  type McpServerNode,
  setMcpServerSignInMode,
  setMcpServerStatus,
} from "@/lib/core/agent-builder";
import { ApiError } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import {
  mcpActionId,
  type McpResolution,
  sortByWanted,
  wantedTool,
} from "./mcp-pick";

type Props = {
  /** The ref the builder wrote for the missing action; its tool is offered first. */
  missingRef: string;
  /** Skips adding: the card's „change“ goes straight to the tools of this server. */
  initialServerId?: string;
  onResolve: (resolution: McpResolution) => void;
  onClose: () => void;
};

/** Enables the server and reads its tools; a failure keeps the server for a retry. */
async function connectAndDiscover(server: McpServerNode) {
  const enabled =
    server.status === "enabled"
      ? server
      : await setMcpServerStatus(server.id, "enabled");
  return discoverMcpTools(enabled.id);
}

function ToolStep({
  server,
  missingRef,
  onResolve,
  onClose,
}: {
  server: McpServerNode;
  missingRef: string;
  onResolve: Props["onResolve"];
  onClose: () => void;
}) {
  const t = useTranslations("workflows");
  const tGlobal = useTranslations("global");
  const tMcp = useTranslations("mcp");
  const [attempt, setAttempt] = useState(0);
  const [signInMode, setSignInMode] = useState<string | undefined>();
  const [signInModeBusy, setSignInModeBusy] = useState(false);
  const [signInModeError, setSignInModeError] = useState<unknown>();
  const found = useResource(() => connectAndDiscover(server), [attempt]);
  const notice = found.error ? discoverNotice(found.error, server.id) : null;
  // Core #2530 — the server config could not be read; nothing was started.
  const envUnavailable =
    found.error instanceof ApiError &&
    found.error.code === "config_env_unavailable";
  const auth = useResource(
    () =>
      notice?.kind === "auth"
        ? getMcpAuthStatus(server.id)
        : Promise.resolve(undefined),
    [notice?.kind, server.id],
  );
  const discovered = found.data;
  const serviceReady = (signInMode ?? discovered?.signInMode) === "service";
  const tools = sortByWanted(
    discovered?.discoveredTools ?? [],
    wantedTool(missingRef),
  );

  // A workflow run has no acting user, so its MCP steps only run on a server
  // under service sign-in mode; the switch is global, so it is an explicit click.
  const switchToServiceSignInMode = async () => {
    setSignInModeBusy(true);
    setSignInModeError(undefined);
    await setMcpServerSignInMode(server.id, "service", { confirm: true })
      .then((result) => {
        setSignInMode(result.signInMode);
        return result;
      })
      .catch((cause: unknown) => setSignInModeError(cause));
    setSignInModeBusy(false);
  };

  return (
    <Modal
      open
      onClose={onClose}
      width={520}
      title={t("chat.mcp_tools_title", { name: server.name })}
      description={t("chat.mcp_tools_description", { ref: missingRef })}
      footer={
        <Button variant="ghost" onClick={onClose}>
          {tGlobal("button.cancel")}
        </Button>
      }
    >
      <Stack>
        {found.loading && <BusyNotice label={t("chat.mcp_discovering")} />}
        {notice?.kind === "auth" && auth.data && (
          <ServerAuth
            server={server}
            auth={auth as Parameters<typeof ServerAuth>[0]["auth"]}
            onConnected={() => setAttempt(attempt + 1)}
          />
        )}
        {notice && notice.kind !== "auth" && (
          <InlineNotice tone="warn" title={t("chat.mcp_config_title")}>
            {notice.kind === "config"
              ? t("chat.mcp_config_required", {
                  fields: notice.missing.join(", ") || "?",
                })
              : notice.kind === "refused"
                ? tMcp(`config.error.${notice.code}`, { key: notice.key })
                : t("chat.mcp_placeholder", {
                    placeholders: notice.placeholders.join(", ") || "?",
                  })}
            <TextLink
              href={`/capabilities/mcp?server=${encodeURIComponent(server.id)}`}
              external
            >
              {t("chat.mcp_configure")}
            </TextLink>
          </InlineNotice>
        )}
        {found.error !== undefined && !notice && (
          <ErrorBlock
            what={
              envUnavailable
                ? tMcp("error_code.config_env_unavailable.what")
                : t("chat.mcp_discover_error")
            }
            todo={
              envUnavailable
                ? tMcp("error_code.config_env_unavailable.next")
                : undefined
            }
            error={found.error}
            onRetry={() => setAttempt(attempt + 1)}
          />
        )}
        {notice && (
          <Row>
            <Button
              size={32}
              loading={found.loading}
              onClick={() => setAttempt(attempt + 1)}
            >
              {t("chat.mcp_retry")}
            </Button>
          </Row>
        )}
        {discovered && !serviceReady && tools.length > 0 && (
          <InlineNotice
            tone="warn"
            title={t("chat.mcp_sign_in_mode_title")}
            actions={
              <Button
                size={32}
                variant="primary"
                loading={signInModeBusy}
                onClick={() => void switchToServiceSignInMode()}
              >
                {t("chat.mcp_sign_in_mode_action")}
              </Button>
            }
          >
            {t("chat.mcp_sign_in_mode_text")}
          </InlineNotice>
        )}
        {signInModeError !== undefined && (
          <ErrorBlock error={signInModeError} />
        )}
        {discovered && tools.length === 0 && (
          <Hint>{t("chat.mcp_no_tools")}</Hint>
        )}
        {tools.map((tool) => (
          <Row key={tool.name} gap={12} justify="between">
            <Stack gap={2}>
              <span className="font-mono text-13 text-ink">{tool.name}</span>
              <Hint>{tool.description ?? t("chat.mcp_no_description")}</Hint>
            </Stack>
            <Button
              size={32}
              variant="primary"
              disabled={!serviceReady}
              onClick={() =>
                onResolve({
                  serverId: server.id,
                  serverName: server.name,
                  toolName: tool.name,
                  actionId: mcpActionId(server.id, tool.name),
                })
              }
            >
              {t("chat.mcp_use_tool")}
            </Button>
          </Row>
        ))}
      </Stack>
    </Modal>
  );
}

/** Existing server (change): load it, then straight to its tools. */
function KnownServer({ serverId, ...rest }: Props & { serverId: string }) {
  const t = useTranslations("workflows");
  const servers = useResource(() => listMcpServers(), []);
  const server = servers.data?.servers.find((item) => item.id === serverId);
  if (server) return <ToolStep server={server} {...rest} />;
  return (
    <Modal open onClose={rest.onClose} width={420} title={t("chat.mcp_title")}>
      {servers.loading ? (
        <Skeleton height={60} />
      ) : (
        <ErrorBlock
          what={t("chat.mcp_server_missing")}
          error={servers.error}
          onRetry={() => void servers.reload()}
        />
      )}
    </Modal>
  );
}

/**
 * Connect an MCP server without leaving the workflow chat: add it (or take the
 * one with that name), enable and read its tools, pick the tool for the step.
 * The caller writes the returned action id into the step.
 */
export function ConnectMcpModal(props: Props) {
  const [server, setServer] = useState<McpServerNode | null>(null);
  if (props.initialServerId) {
    return <KnownServer {...props} serverId={props.initialServerId} />;
  }
  if (!server) {
    return (
      <AddServerModal
        onClose={props.onClose}
        onCreated={(created) => {
          setServer(created);
          return Promise.resolve();
        }}
      />
    );
  }
  return (
    <ToolStep
      server={server}
      missingRef={props.missingRef}
      onResolve={props.onResolve}
      onClose={props.onClose}
    />
  );
}
