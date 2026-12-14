"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  ErrorBlock,
  Field,
  Hint,
  IconButton,
  Pane,
  Row,
  Skeleton,
  Stack,
  Table,
  TableScroll,
  Td,
  TextInput,
  TextLink,
  Th,
} from "@/components/ui";
import {
  assignGroupMember,
  type ConductorGroup,
  createConductorGroup,
  deleteConductorGroup,
  updateConductorGroupLabel,
} from "@/lib/core/api";
import type { Resource } from "@/lib/use-resource";

/** Renaming changes the label only; the key stays, so steps keep resolving. */
function RenameGroup({
  group,
  onChanged,
}: {
  group: ConductorGroup;
  onChanged: () => void;
}) {
  const t = useTranslations("workflows");
  const [label, setLabel] = useState(group.label);
  const next = label.trim();
  return (
    <ConfirmAction
      level={1}
      title={t("group.rename_title", { key: group.key })}
      confirmLabel={t("group.rename_confirm")}
      confirmVariant="primary"
      trigger={({ start, busy }) => (
        <TextLink
          onClick={() => {
            if (busy) return;
            setLabel(group.label);
            start();
          }}
        >
          {t("group.rename_short")}
        </TextLink>
      )}
      onConfirm={async () => {
        if (!next || next === group.label) return;
        await updateConductorGroupLabel(group.key, next);
        onChanged();
      }}
    >
      <Field label={t("group.label")} required>
        <TextInput
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </Field>
    </ConfirmAction>
  );
}

/** A group that a step still names is refused by the server (`group_in_use`). */
function DeleteGroup({
  group,
  onChanged,
}: {
  group: ConductorGroup;
  onChanged: () => void;
}) {
  const t = useTranslations("workflows");
  return (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("group.delete_title", { key: group.key })}
      confirmLabel={t("group.delete_confirm")}
      trigger={({ start, busy }) => (
        <TextLink
          onClick={() => {
            if (!busy) start();
          }}
        >
          {t("group.delete_short")}
        </TextLink>
      )}
      onConfirm={async () => {
        await deleteConductorGroup(group.key);
        onChanged();
      }}
    >
      <Hint>{t("group.delete_body")}</Hint>
    </ConfirmAction>
  );
}

function GroupRow({
  group,
  onChanged,
  onError,
}: {
  group: ConductorGroup;
  onChanged: () => void;
  onError: (error: unknown) => void;
}) {
  const t = useTranslations("workflows");
  const [member, setMember] = useState("");
  const [busy, setBusy] = useState(false);

  const assign = async (memberId: string, action: "add" | "remove") => {
    if (!memberId.trim()) return;
    setBusy(true);
    await assignGroupMember(group.key, memberId.trim(), action)
      .then((result) => {
        if (action === "add") setMember("");
        onChanged();
        return result;
      })
      .catch(onError);
    setBusy(false);
  };

  return (
    <tr>
      <Td strong>
        <div className="flex flex-col gap-2">
          <Row gap={6}>
            <span className="text-14 font-medium text-ink">{group.label}</span>
            <RenameGroup group={group} onChanged={onChanged} />
            <DeleteGroup group={group} onChanged={onChanged} />
          </Row>
          <Code size={12} color="meta">
            {group.key}
          </Code>
          {group.description && <Hint>{group.description}</Hint>}
        </div>
      </Td>
      <Td>{group.scope ?? "–"}</Td>
      <Td>
        {group.members.length === 0 ? (
          <Hint>{t("group.no_member")}</Hint>
        ) : (
          <Row gap={8}>
            {group.members.map((item) => (
              <span key={item} className="inline-flex items-center gap-4">
                <Code size={13} color="text">
                  {item}
                </Code>
                <IconButton
                  icon="x"
                  size={26}
                  disabled={busy}
                  label={t("group.remove_member", { member: item })}
                  onClick={() => void assign(item, "remove")}
                />
              </span>
            ))}
          </Row>
        )}
      </Td>
      <Td>
        <Row gap={8}>
          <TextInput
            className="min-w-160 flex-1"
            aria-label={t("group.member")}
            placeholder={t("group.member_placeholder")}
            value={member}
            onChange={(event) => setMember(event.target.value)}
          />
          <Button
            size={32}
            disabled={!member.trim() || busy}
            onClick={() => void assign(member, "add")}
          >
            {t("group.add_member")}
          </Button>
        </Row>
      </Td>
    </tr>
  );
}

/** Groups resolve live to their members; moving the baton reroutes open requests. */
export function GroupsSection({
  groups,
}: {
  groups: Resource<{ groups: ConductorGroup[] }>;
}) {
  const t = useTranslations("workflows");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<unknown>(undefined);

  const refresh = () => {
    setFailure(undefined);
    void groups.reload();
  };

  const create = async () => {
    setCreating(true);
    setFailure(undefined);
    await createConductorGroup(key.trim(), label.trim())
      .then(() => {
        setKey("");
        setLabel("");
        void groups.reload();
        return undefined;
      })
      .catch((error: unknown) => setFailure(error));
    setCreating(false);
  };

  return (
    <Stack gap={20}>
      <Pane flush title={t("group.title")} description={t("group.subtitle")}>
        {groups.error !== undefined && groups.data === undefined ? (
          <ErrorBlock
            what={t("group.load_error")}
            error={groups.error}
            onRetry={() => void groups.reload()}
          />
        ) : groups.data === undefined ? (
          <Skeleton height={120} />
        ) : groups.data.groups.length === 0 ? (
          <div className="p-16">
            <Hint>{t("group.empty")}</Hint>
          </div>
        ) : (
          <TableScroll>
            <Table rowHeight={52}>
              <thead>
                <tr>
                  <Th className="w-220">{t("group.col_group")}</Th>
                  <Th className="w-100">{t("group.col_scope")}</Th>
                  <Th>{t("group.col_members")}</Th>
                  <Th className="w-300" />
                </tr>
              </thead>
              <tbody>
                {groups.data.groups.map((group) => (
                  <GroupRow
                    key={group.key}
                    group={group}
                    onChanged={refresh}
                    onError={setFailure}
                  />
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Pane>
      <Pane title={t("group.create_title")}>
        <Stack>
          <Row gap={12} align="end">
            <Field label={t("group.key")} required>
              <TextInput
                mono
                className="w-220"
                placeholder="approver.release"
                value={key}
                onChange={(event) => setKey(event.target.value)}
              />
            </Field>
            <Field label={t("group.label")} required>
              <TextInput
                className="w-220"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </Field>
            <Button
              loading={creating}
              disabled={!key.trim() || !label.trim() || creating}
              onClick={() => void create()}
            >
              {t("group.create")}
            </Button>
          </Row>
          {failure !== undefined && <ErrorBlock error={failure} />}
        </Stack>
      </Pane>
    </Stack>
  );
}
