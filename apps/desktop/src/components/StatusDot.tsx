import { cn } from "@/lib/utils";

export type StatusDotTone = "success" | "warning" | "error" | "muted" | "info";

const TONE_CLASS: Record<StatusDotTone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
  muted: "bg-muted",
  info: "bg-info",
};

export function StatusDot({ tone, className }: { tone: StatusDotTone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-1.5 shrink-0 rounded-full", TONE_CLASS[tone], className)}
    />
  );
}
