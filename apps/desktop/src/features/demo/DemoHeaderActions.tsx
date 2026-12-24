import { ChevronDown, Download, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function DemoHeaderBadge() {
  return (
    <Badge
      tone="warning"
      className="h-[18px] rounded-[3px] px-1.5 font-mono text-[10px] uppercase tracking-[0.04em]"
    >
      Demo fixture
    </Badge>
  );
}

/**
 * Compact header actions from the approved workspace header pattern. Both are
 * visibly disabled in Sprint 01 because session history and export are not yet
 * implemented; they must never pretend to work.
 */
export function DemoHeaderActions({ exportReason }: { exportReason: string }) {
  return (
    <>
      <span
        title="Session selection and history arrive in Sprint 11."
        aria-label="Session selector (arrives in Sprint 11)"
        className="flex h-[30px] w-[206px] shrink-0 items-center gap-1.5 rounded-[4px] border border-border bg-surface-elevated px-2 text-[12px] leading-4 text-foreground opacity-70"
      >
        <History aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">Demo fixture · Fictional</span>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
      </span>
      <span title={exportReason} className="inline-flex">
        <Button
          variant="secondary"
          size="sm"
          disabled
          aria-label={`Export (${exportReason})`}
          className="h-[30px] gap-1.5 px-2.5"
        >
          <Download aria-hidden="true" className="size-3.5" />
          Export
        </Button>
      </span>
    </>
  );
}
