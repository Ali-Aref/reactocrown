import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  badge,
  actions,
  subtitleMono = false,
}: {
  title: string;
  description?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  subtitleMono?: boolean;
}) {
  return (
    <header className="flex h-[71px] shrink-0 items-center gap-2.5 border-b border-border bg-background px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
            {title}
          </h1>
          {badge}
        </div>
        {description ? (
          <p
            className={
              subtitleMono
                ? "mt-px truncate font-mono text-[11px] leading-4 text-muted"
                : "mt-px text-[12px] leading-4 text-muted"
            }
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
