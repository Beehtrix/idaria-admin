"use client";

import { useTranslations } from "next-intl";

import {
  Button,
  Code,
  EmptyState,
  ErrorBlock,
  Pane,
  ScanVerdict,
  type ScanVerdictValue,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { listSkills } from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

/** The registry lives under Skills; this is the read-only way in. */
export function SkillsSection() {
  const t = useTranslations("builder.editor");
  const skills = useResource(() => listSkills(), []);
  const open = (
    <Button size={32} href="/capabilities/skills" iconRight="arrow-right">
      {t("skill.open_registry")}
    </Button>
  );

  if (skills.error !== undefined && !skills.data) {
    return (
      <ErrorBlock
        title={t("skill.title")}
        error={skills.error}
        onRetry={() => void skills.reload()}
      />
    );
  }
  if (skills.data && skills.data.skills.length === 0) {
    return (
      <EmptyState
        title={t("skill.title")}
        message={t("skill.empty")}
        action={open}
      />
    );
  }

  return (
    <Pane
      flush
      title={t("skill.title")}
      description={t("skill.description")}
      actions={open}
    >
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th>{t("skill.name")}</Th>
              <Th>{t("skill.slug")}</Th>
              <Th>{t("skill.verdict")}</Th>
            </tr>
          </thead>
          <tbody>
            {!skills.data ? (
              <TableSkeletonRows rows={3} columns={3} />
            ) : (
              skills.data.skills.map((skill) => (
                <Tr key={skill.id}>
                  <Td strong>{skill.name}</Td>
                  <Td>
                    <Code>{skill.slug}</Code>
                  </Td>
                  <Td>
                    <ScanVerdict
                      verdict={
                        (skill.verdict?.severity ??
                          "not_yet_scanned") as ScanVerdictValue
                      }
                      acknowledged={Boolean(skill.verdict?.acknowledgedAt)}
                    />
                  </Td>
                </Tr>
              ))
            )}
          </tbody>
        </Table>
      </TableScroll>
    </Pane>
  );
}
