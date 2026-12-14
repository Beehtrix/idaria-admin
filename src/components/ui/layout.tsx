import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/cn";

export type Gap = 0 | 2 | 3 | 4 | 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20 | 22 | 24;

const GAP: Record<Gap, string> = {
  0: "gap-0",
  2: "gap-2",
  3: "gap-3",
  4: "gap-4",
  6: "gap-6",
  8: "gap-8",
  10: "gap-10",
  12: "gap-12",
  14: "gap-14",
  16: "gap-16",
  18: "gap-18",
  20: "gap-20",
  22: "gap-22",
  24: "gap-24",
};

type BoxProps = HTMLAttributes<HTMLDivElement> & { gap?: Gap };

/** Column of blocks: `flex min-w-0 flex-col`. Boards use 12 inside panes. */
export function Stack({ gap = 12, className, ...rest }: BoxProps) {
  return (
    <div
      className={cn("flex min-w-0 flex-col", GAP[gap], className)}
      {...rest}
    />
  );
}

type RowProps = BoxProps & {
  justify?: "start" | "between";
  align?: "center" | "end";
};

/** Wrapping row of controls and short texts. */
export function Row({
  gap = 12,
  justify = "start",
  align = "center",
  className,
  ...rest
}: RowProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap",
        align === "center" ? "items-center" : "items-end",
        justify === "start" ? "justify-start" : "justify-between",
        GAP[gap],
        className,
      )}
      {...rest}
    />
  );
}

/** Content column of a screen, inside the shell's `main`. */
export function Page({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-32", className)} {...rest} />;
}

/** Pushes what follows to the end of a row. */
export function Spacer() {
  return <span className="flex-1" />;
}

/** Thin line between blocks. */
export function Divider() {
  return <div className="h-1 bg-line" />;
}

/** Administrator-side note: 13 px in `meta`. */
export function Hint({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("text-13 leading-[1.45] text-meta", className)}>
      {children}
    </span>
  );
}

/** Running text inside panes and dialogs. */
export function Prose({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <p className={cn("m-0 text-14 leading-[1.5] text-text", className)}>
      {children}
    </p>
  );
}

/** Exposed part of a sentence: the value that matters. */
export function Lit({ children }: { children: ReactNode }) {
  return <b className="font-medium text-ink">{children}</b>;
}
