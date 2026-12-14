"use client";

import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from "react";

import { cn } from "@/lib/cn";

import { type SignTone, StatusSign } from "./status";
import { useExitPresence } from "./use-exit-presence";

const WIDTH = {
  320: "w-320",
  420: "w-420",
  440: "w-440",
  520: "w-520",
  620: "w-620",
  640: "w-640",
  1120: "w-[min(1120px,calc(100vw-96px))]",
};

export type ModalWidth = keyof typeof WIDTH;

export type ModalPanelProps = {
  title: ReactNode;
  /** Status sign before the title. Only for confirmations with consequences. */
  tone?: SignTone;
  /** Line under the title. */
  description?: ReactNode;
  /** Actions, right-aligned. Buttons say what happens. */
  footer?: ReactNode;
  width?: ModalWidth;
  /** Id of the title, for `aria-labelledby`. */
  titleId?: string;
  /** Static rendering with its own dialog role, outside of `Modal`. */
  role?: "dialog";
  "aria-label"?: string;
  className?: string;
  children?: ReactNode;
};

/** The dialog surface without behavior. `Modal` wraps it. */
export function ModalPanel({
  title,
  tone,
  description,
  footer,
  width = 440,
  titleId,
  role,
  "aria-label": ariaLabel,
  className,
  children,
}: ModalPanelProps) {
  return (
    <div
      role={role}
      aria-modal={role ? true : undefined}
      aria-label={ariaLabel}
      className={cn(
        "box-content max-w-full overflow-hidden rounded-panel border border-line-strong bg-lit shadow-lit",
        WIDTH[width],
        className,
      )}
    >
      <div className="flex flex-col gap-8 px-24 pt-22 pb-8">
        <h2
          id={titleId}
          className="m-0 flex items-center gap-10 text-18 font-medium text-ink"
        >
          {tone && <StatusSign tone={tone} />}
          {title}
        </h2>
        {description && (
          <p className="m-0 text-14 leading-[1.5] text-text">{description}</p>
        )}
      </div>
      {children && (
        <div className="flex flex-col gap-14 px-24 pt-12 pb-4">{children}</div>
      )}
      {footer && (
        <div className="flex flex-wrap justify-end gap-8 px-24 pt-18 pb-22">
          {footer}
        </div>
      )}
    </div>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type ModalProps = Omit<
  ModalPanelProps,
  "role" | "titleId" | "aria-label"
> & {
  open: boolean;
  /** Called on Escape and on a click beside it. Leave it out to keep the modal
   * open during a job. */
  onClose?: () => void;
  /** Distance to the top of the viewport. */
  top?: 56 | 72;
};

/** Keep in step with `top-dialog-out` in globals.css. */
const EXIT_MS = 130;

/**
 * Most callers unmount a modal to close it, which leaves nothing to animate. A
 * copy plays the exit instead. It waits a microtask: Strict Mode runs the
 * same cleanup on a modal that stays.
 */
function playExitCopy(dialog: HTMLDialogElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const copy = dialog.cloneNode(true) as HTMLDialogElement;
  copy.dataset.motion = "out";
  copy.inert = true;
  queueMicrotask(() => {
    if (dialog.isConnected) return;
    document.body.append(copy);
    copy.showModal();
    window.setTimeout(() => {
      copy.close();
      copy.remove();
    }, EXIT_MS + 34);
  });
}

/** Holds its last content while leaving: callers often clear it on close. */
const LeavingPanel = memo(
  function LeavingPanel({
    live: _live,
    ...panel
  }: ModalPanelProps & { live: boolean }) {
    return <ModalPanel {...panel} />;
  },
  (_previous, next) => !next.live,
);

/**
 * Native modal dialog: top layer, inert page behind it, focus returns to the
 * trigger on close. The page stays visible at `opacity-backdrop`, without a
 * color scrim or blur.
 */
export function Modal({ open, onClose, top = 56, ...panel }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const pressedOutside = useRef(false);
  const shown = useExitPresence(open, EXIT_MS);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!shown || !dialog) return undefined;
    // React detaches the dialog first, so the browser cannot restore focus.
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      previous?.focus();
      if (dialog.dataset.motion === "in") playExitCopy(dialog);
    };
  }, [shown]);

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE),
    ).filter((element) => element.offsetParent !== null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const current = document.activeElement;
    if (
      event.shiftKey &&
      (current === first || current === dialogRef.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!shown) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-motion={open ? "in" : "out"}
      inert={!open}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        // React passes `cancel` on to an enclosing modal; Escape closes only
        // the innermost one.
        event.stopPropagation();
        if (open) onCloseRef.current?.();
      }}
      onMouseDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // A drag that starts in a field and ends outside is not a click out.
        const outside = event.target === event.currentTarget;
        if (outside && pressedOutside.current && open) onCloseRef.current?.();
      }}
      className={cn(
        "fixed inset-0 m-0 flex h-full max-h-none w-full max-w-none items-start justify-center overflow-y-auto bg-transparent px-24 backdrop:bg-ground backdrop:opacity-[calc(1-var(--opacity-backdrop))]",
        top === 72 ? "py-72" : "py-56",
      )}
    >
      <LeavingPanel live={open} titleId={titleId} {...panel} />
    </dialog>
  );
}
