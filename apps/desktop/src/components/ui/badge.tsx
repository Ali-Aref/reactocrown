import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] border px-1.5 text-[11px] font-medium leading-none",
  {
    variants: {
      tone: {
        neutral: "tint-muted text-secondary",
        primary: "tint-primary text-primary",
        success: "tint-success text-success",
        warning: "tint-warning text-warning",
        error: "tint-error text-error",
        info: "tint-info text-info",
        debug: "tint-debug text-debug",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

export function Badge({
  tone,
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>;
}
