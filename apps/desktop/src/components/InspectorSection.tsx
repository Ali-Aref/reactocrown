import type { ReactNode } from "react";

export function InspectorSection({
  title,
  actions,
  children,
  className = "",
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`border-b border-border px-4 py-3.5 last:border-b-0 ${className}`}>
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
          {title}
        </h3>
        {actions ? <div className="flex items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
