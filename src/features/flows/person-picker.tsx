"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Hint, TextInput } from "@/components/ui";
import {
  type ConductorPersonCandidate,
  searchConductorPeople,
} from "@/lib/core/api";

type SearchState = "idle" | "loading" | "done" | "error";

export type PersonPickerProps = {
  value: string;
  channel?: string;
  /** Accessible name; „Person suchen“ when absent. */
  label?: string;
  /** Marks the field as missing (an empty required slot). */
  invalid?: boolean;
  onChange: (ref: string, candidate?: ConductorPersonCandidate) => void;
};

/** Directory search from 2 characters, 250 ms pause, 8 hits. Free text stays valid. */
/**
 * The value the first search skips. A value the picker starts with (a
 * prefill, a saved step) is not a query: the list opens only once the
 * admin types.
 */
export function initialSkip(value: string): string | null {
  return value.trim() ? value : null;
}

export function PersonPicker({
  value,
  channel,
  label,
  invalid,
  onChange,
}: PersonPickerProps) {
  const t = useTranslations("workflows");
  const skip = useRef<string | null>(initialSkip(value));
  const [people, setPeople] = useState<ConductorPersonCandidate[]>([]);
  const [partial, setPartial] = useState(false);
  const [state, setState] = useState<SearchState>("idle");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const query = value.trim();
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (skip.current === value || query.length < 2) {
        skip.current = null;
        setOpen(false);
        setState("idle");
        return;
      }
      setOpen(true);
      setState("loading");
      void searchConductorPeople(query, {
        channel,
        limit: 8,
        signal: controller.signal,
      })
        .then((result) => {
          setPeople(result.people);
          setPartial(result.partial);
          setState("done");
          return result;
        })
        .catch((error: unknown) => {
          if ((error as { name?: string })?.name !== "AbortError") {
            setState("error");
          }
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [channel, value]);

  const choose = (candidate: ConductorPersonCandidate) => {
    skip.current = candidate.principalRef;
    setOpen(false);
    onChange(candidate.principalRef, candidate);
  };

  return (
    <div className="relative min-w-0">
      <TextInput
        aria-label={label ?? t("designer.person_search")}
        invalid={invalid}
        placeholder={t("designer.person_placeholder")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      />
      {open && (
        <div className="absolute z-20 mt-4 flex max-h-260 w-full flex-col gap-1 overflow-y-auto rounded-menu border border-line-strong bg-lit p-4 shadow-lit">
          {people.map((person) => (
            <button
              key={`${person.channelType}:${person.principalRef}`}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(person)}
              className="flex w-full cursor-pointer items-center gap-8 rounded-menu border-0 bg-transparent px-8 py-6 text-left hover:bg-surface"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-14 text-ink">{person.displayName}</span>
                <span className="text-12 text-meta">
                  {person.hint ?? person.email ?? person.principalRef}
                </span>
              </span>
              <span className="text-12 text-meta">{person.channelType}</span>
            </button>
          ))}
          {state === "loading" && <Hint>{t("designer.person_searching")}</Hint>}
          {state === "done" && people.length === 0 && (
            <Hint>{t("designer.person_none")}</Hint>
          )}
          {state === "error" && <Hint>{t("designer.person_error")}</Hint>}
          {partial && <Hint>{t("designer.person_partial")}</Hint>}
        </div>
      )}
    </div>
  );
}
