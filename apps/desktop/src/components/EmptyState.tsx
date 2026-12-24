import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 text-center",
        compact ? "py-8" : "py-14",
        className,
      )}
    >
      {Icon ? (
        <span className="mb-3 grid size-12 place-items-center rounded-[6px] border border-border bg-surface text-muted">
          <Icon aria-hidden="true" className="size-6" />
        </span>
      ) : null}
      <h2 className="font-display text-[15px] font-semibold leading-snug text-foreground">
        {title}
      </h2>
      {description ? (
        <p className="mt-1.5 max-w-[440px] text-[12px] leading-relaxed text-secondary">
          {description}
        </p>
      ) : null}
      {action ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}
