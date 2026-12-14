"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  Field,
  Hint,
  IconButton,
  Row,
  Select,
  Stack,
  TextInput,
  TextLink,
} from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import type { ConductorGroup } from "@/lib/core/api";

import {
  groupPrincipal,
  personPrincipal,
  principalRef,
  typedPersonPrincipal,
} from "./access-scopes";
import { DirectoryPersonSearch } from "./directory-people";

/** Where groups are kept: the Conductor groups (ADR-0130). */
export const GROUPS_HREF = "/flows/workflows?tab=groups";

/** The groups the picker offers; `null` while unknown, `"failed"` on error. */
export type GroupList = readonly ConductorGroup[] | null | "failed";

/** A person or group as the administrator recognises it. */
function PrincipalName({
  principal,
  groups,
}: {
  principal: string;
  groups: GroupList;
}) {
  const t = useTranslations("plugins");
  const ref = principalRef(principal);
  if (ref.kind === "person") {
    return (
      <span className="text-13 text-ink">
        {t("access_scope.person_prefix")} <Code size={12}>{ref.ref}</Code>
      </span>
    );
  }
  if (ref.kind === "group") {
    const group = Array.isArray(groups)
      ? groups.find((group) => group.key === ref.key)
      : undefined;
    return (
      <span className="text-13 text-ink">
        {t("access_scope.group_prefix")} {group ? `${group.label} ` : ""}
        <Code size={12}>{ref.key}</Code>
        {Array.isArray(groups) && !group && (
          <span className="text-12 text-meta">
            {" "}
            {t("access_scope.group_unknown")}
          </span>
        )}
      </span>
    );
  }
  return <Code size={12}>{ref.raw}</Code>;
}

/** The people and groups bound to one scope; `onRemove` absent: read only. */
export function PrincipalList({
  principals,
  groups,
  disabled,
  onRemove,
}: {
  principals: readonly string[];
  groups: GroupList;
  disabled?: boolean;
  onRemove?: (principal: string) => void;
}) {
  const t = useTranslations("plugins");
  return (
    <ul className="m-0 flex list-none flex-wrap gap-8 p-0">
      {principals.map((principal) => (
        <li
          key={principal}
          className="flex items-center gap-4 rounded-control border border-line py-2 pr-2 pl-10"
        >
          <PrincipalName principal={principal} groups={groups} />
          {onRemove ? (
            <IconButton
              icon="x"
              size={26}
              disabled={disabled}
              label={t("access_scope.remove", { principal })}
              onClick={() => onRemove(principal)}
            />
          ) : (
            <span className="w-8" />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Person by e-mail where no directory is connected. */
function TypedPerson({
  label,
  disabled,
  onAdd,
}: {
  label: string;
  disabled?: boolean;
  onAdd: (principal: string) => void;
}) {
  const t = useTranslations("plugins");
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const add = () => {
    const principal = typedPersonPrincipal(value);
    if (!principal) return setInvalid(true);
    setInvalid(false);
    setValue("");
    onAdd(principal);
  };
  return (
    <Field
      label={label}
      hint={t("access_scope.person_typed_hint")}
      error={invalid ? t("access_scope.person_invalid") : undefined}
    >
      <Row align="end">
        <TextInput
          mono
          className="w-320"
          value={value}
          disabled={disabled}
          placeholder={t("access_scope.person_placeholder")}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            add();
          }}
        />
        <Button disabled={disabled || value.trim() === ""} onClick={add}>
          {t("access_scope.add")}
        </Button>
      </Row>
    </Field>
  );
}

/** Person from the directory: picked by name, bound by e-mail. */
function DirectoryPerson({
  bound,
  disabled,
  onAdd,
}: {
  bound: readonly string[];
  disabled?: boolean;
  onAdd: (principal: string) => void;
}) {
  const t = useTranslations("plugins");
  const [noMail, setNoMail] = useState(false);
  return (
    <Field
      label={t("access_scope.person_label")}
      error={noMail ? t("access_scope.person_no_mail") : undefined}
    >
      <div className="w-320">
        <DirectoryPersonSearch
          exclude={[]}
          hide={(person) => {
            const principal = personPrincipal(person);
            return principal !== null && bound.includes(principal);
          }}
          disabled={disabled}
          onPick={(person) => {
            const principal = personPrincipal(person);
            setNoMail(principal === null);
            if (principal) onAdd(principal);
          }}
        />
      </div>
    </Field>
  );
}

function GroupPicker({
  groups,
  bound,
  disabled,
  onAdd,
}: {
  groups: GroupList;
  bound: readonly string[];
  disabled?: boolean;
  onAdd: (principal: string) => void;
}) {
  const t = useTranslations("plugins");
  const label = t("access_scope.group_label");
  if (groups === null) return <Hint>{t("access_scope.groups_loading")}</Hint>;
  if (groups === "failed") {
    return (
      <Field label={label}>
        <Hint>{t("access_scope.groups_failed")}</Hint>
      </Field>
    );
  }
  const options = groups
    .filter((group) => !bound.includes(groupPrincipal(group.key)))
    .map((group) => ({
      value: group.key,
      label: group.label || group.key,
      description: <Code size={12}>{group.key}</Code>,
    }));
  return (
    <Field
      label={label}
      hint={
        groups.length === 0
          ? t("access_scope.groups_none")
          : options.length === 0
            ? t("access_scope.groups_all_bound")
            : undefined
      }
    >
      <Row align="center">
        {options.length > 0 && (
          <Select
            className="w-320"
            searchable={options.length > 8}
            disabled={disabled}
            options={options}
            placeholder={t("access_scope.group_placeholder")}
            onChange={(key) => onAdd(groupPrincipal(key))}
          />
        )}
        <TextLink href={GROUPS_HREF} icon="arrow-right">
          {t("access_scope.groups_manage")}
        </TextLink>
      </Row>
    </Field>
  );
}

/** What opens under a scope's row: add a person or a group. */
export function AddPrincipal({
  groups,
  bound,
  disabled,
  onAdd,
}: {
  groups: GroupList;
  bound: readonly string[];
  disabled?: boolean;
  onAdd: (principal: string) => void;
}) {
  const t = useTranslations("plugins");
  const directory = useHasCapability("entraDirectory");
  // A channel user without an e-mail (`user:<kind>:<id>`) is not in the
  // directory; it can always be typed.
  const [typing, setTyping] = useState(false);
  return (
    <div className="px-14 py-12">
      <Stack gap={12}>
        {directory ? (
          <Stack gap={6}>
            <DirectoryPerson bound={bound} disabled={disabled} onAdd={onAdd} />
            {typing ? (
              <TypedPerson
                label={t("access_scope.reference_label")}
                disabled={disabled}
                onAdd={onAdd}
              />
            ) : (
              <TextLink
                aria-expanded={false}
                disabled={disabled}
                onClick={() => setTyping(true)}
              >
                {t("access_scope.reference_open")}
              </TextLink>
            )}
          </Stack>
        ) : (
          <TypedPerson
            label={t("access_scope.person_label")}
            disabled={disabled}
            onAdd={onAdd}
          />
        )}
        <GroupPicker
          groups={groups}
          bound={bound}
          disabled={disabled}
          onAdd={onAdd}
        />
      </Stack>
    </div>
  );
}
