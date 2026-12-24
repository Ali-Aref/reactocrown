import { CopyIconButton } from "@/components/CopyButton";
import { cn } from "@/lib/utils";

export function CodeBlock({
  code,
  label,
  className,
}: {
  code: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start gap-1.5", className)}>
      <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-[4px] border border-border bg-background px-2.5 py-2 font-mono text-[12px] leading-[18px] text-foreground">
        <code>{code}</code>
      </pre>
      <CopyIconButton text={code} label={label} />
    </div>
  );
}
