import { Check, Columns3, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { NetworkColumnDefinition } from "@/features/network/network-table-preferences";
import type { NetworkColumnId } from "@/features/network/network-types";
import { cn } from "@/lib/utils";

export function ColumnVisibilityMenu({
  columns,
  hidden,
  onToggle,
  onReset,
}: {
  columns: readonly NetworkColumnDefinition[];
  hidden: readonly NetworkColumnId[];
  onToggle: (id: NetworkColumnId) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const visibleCount = columns.length - hidden.length;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="Column visibility"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Show or hide request table columns"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex size-[30px] items-center justify-center rounded-[4px] border transition-colors duration-150",
          open
            ? "border-primary/40 bg-surface-selected text-primary"
            : "border-border bg-surface-elevated text-muted hover:bg-surface-hover hover:text-foreground",
        )}
      >
        <Columns3 aria-hidden="true" className="size-[15px]" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Request table columns"
          className="absolute right-0 top-[34px] z-50 w-[196px] rounded-[4px] border border-border-strong bg-surface-elevated p-1.5 shadow-[var(--shadow-panel)]"
        >
          <div className="px-2 pb-1 pt-0.5 font-mono text-[10px] uppercase leading-4 tracking-[0.05em] text-muted">
            Columns
          </div>
          {columns.map((column) => {
            const visible = !hidden.includes(column.id);
            const isLastVisible = visible && visibleCount <= 1;
            return (
              <button
                key={column.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={visible}
                disabled={isLastVisible}
                title={
                  isLastVisible
                    ? "At least one column must remain visible."
                    : `${visible ? "Hide" : "Show"} ${column.label} column`
                }
                onClick={() => onToggle(column.id)}
                className={cn(
                  "flex h-7 w-full items-center gap-2 rounded-[3px] px-2 text-left text-[12px] outline-none transition-colors duration-150 hover:bg-surface-hover focus-visible:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45",
                  visible ? "text-foreground" : "text-muted",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border",
                    visible
                      ? "border-primary bg-primary-muted text-primary"
                      : "border-border-strong bg-background text-transparent",
                  )}
                >
                  <Check className="size-2.5" strokeWidth={2.5} />
                </span>
                <span className="min-w-0 flex-1 truncate">{column.label}</span>
              </button>
            );
          })}
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onReset();
              setOpen(false);
            }}
            className="flex h-7 w-full items-center gap-2 rounded-[3px] px-2 text-left text-[12px] text-secondary outline-none transition-colors duration-150 hover:bg-surface-hover hover:text-foreground focus-visible:bg-surface-hover"
          >
            <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" />
            Reset columns
          </button>
        </div>
      ) : null}
    </div>
  );
}
