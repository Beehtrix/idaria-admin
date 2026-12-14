"use client";

import { useTranslations } from "next-intl";

import { Pane, Row, Stack, TextLink } from "@/components/ui";
import { pluginHref } from "@/features/plugins/plugins-api";
import { connectTeamsLinks, TEAMS_PLUGINS } from "@/lib/admin-capabilities";
import { useCapabilities } from "@/lib/admin-capabilities-context";

/**
 * ADR 0412 (core) — where ADR 0398 hides the Teams surfaces, one card says
 * which plugins bring Teams and links to their catalogue entries. It installs
 * nothing; install, consent and setup stay in the catalogue.
 */
export function ConnectTeamsCard() {
  const t = useTranslations("global");
  const links = connectTeamsLinks(useCapabilities());
  if (!links) return null;
  return (
    <Pane title={t("connect_teams.title")} pad={16} gap={8}>
      <Stack>
        <span className="text-13 font-normal text-text">
          {t("connect_teams.body")}
        </span>
        <Row gap={16}>
          {links.map((plugin) => (
            <TextLink
              key={plugin}
              href={pluginHref(TEAMS_PLUGINS[plugin])}
              icon="arrow-right"
            >
              {t(`connect_teams.link_${plugin}`)}
            </TextLink>
          ))}
        </Row>
      </Stack>
    </Pane>
  );
}
