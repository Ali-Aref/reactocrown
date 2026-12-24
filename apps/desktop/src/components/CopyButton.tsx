import { Copy } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { IconButton } from "@/components/ui/icon-button";

export function CopyButton({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  return (
    <IconButton
      label={`Copy ${label.toLowerCase()}`}
      icon={Copy}
      size="icon-sm"
      iconClassName="size-3.5"
      className={className}
      onClick={() => {
        void copyText(text, label);
      }}
    />
  );
}

export function CopyIconButton({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={`Copy ${label.toLowerCase()}`}
      title={`Copy ${label.toLowerCase()}`}
      onClick={() => {
        void copyText(text, label);
      }}
      className={cn(
        "inline-flex size-[30px] shrink-0 items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground",
        className,
      )}
    >
      <Copy aria-hidden="true" className="size-3.5" />
    </button>
  );
}
