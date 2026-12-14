"use client";

import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useId } from "react";

type FieldContextValue = {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
};

const FieldContext = createContext<FieldContextValue | null>(null);

type ControlProps = {
  id?: string;
  invalid?: boolean;
  "aria-describedby"?: string;
};

/** Merges a control's own props with what the surrounding `Field` provides. */
export function useFieldControl(props: ControlProps) {
  const field = useContext(FieldContext);
  return {
    id: props.id ?? field?.id,
    invalid: props.invalid ?? field?.invalid ?? false,
    describedBy: props["aria-describedby"] ?? field?.describedBy,
  };
}

export type FieldProps = {
  /** Omit for no label row. An empty string keeps the empty row of some boards. */
  label?: ReactNode;
  /** Appends ` · Pflicht`. */
  required?: boolean;
  /** Appended in regular weight, for example ` · Geheimnis · Tresor`. */
  qualifier?: ReactNode;
  /** Right of the label: source of the value, `InheritedValue`, a link. */
  aside?: ReactNode;
  hint?: ReactNode;
  /** Error in admin language, directly at the field. */
  error?: ReactNode;
  /** Overrides the generated id passed to the control. */
  id?: string;
  className?: string;
  children: ReactNode;
};

export function Field({
  label,
  required,
  qualifier,
  aside,
  hint,
  error,
  id,
  className,
  children,
}: FieldProps) {
  const t = useTranslations("global");
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <FieldContext.Provider
      value={{ id: controlId, describedBy, invalid: Boolean(error) }}
    >
      <div className={`flex min-w-0 flex-col gap-6 ${className ?? ""}`}>
        {label !== undefined && (
          <div className="flex items-baseline justify-between gap-12">
            <label
              htmlFor={controlId}
              className="text-13 font-medium text-meta"
            >
              {label}
              {required && (
                <span className="text-meta"> · {t("field.required")}</span>
              )}
              {qualifier && <span className="font-normal"> · {qualifier}</span>}
            </label>
            {typeof aside === "string" ? (
              <span className="text-12 text-meta">{aside}</span>
            ) : (
              aside
            )}
          </div>
        )}
        {children}
        {hint && (
          <span id={hintId} className="text-13 leading-[1.45] text-meta">
            {hint}
          </span>
        )}
        {error && (
          <span id={errorId} className="text-13 text-status-danger">
            {error}
          </span>
        )}
      </div>
    </FieldContext.Provider>
  );
}
