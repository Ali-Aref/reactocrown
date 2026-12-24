import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isMacPlatform } from "@/lib/platform";

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[3px] border border-border bg-surface-elevated px-1.5 font-mono text-[10px] font-medium leading-none text-muted",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

interface IconButtonProps extends Omit<ComponentProps<"button">, "aria-label" | "children"> {
  label: string;
  icon: LucideIcon;
  iconClassName?: string;
  variant?: "primary" | "secondary" | "ghost" | "outline";
  size?: "icon" | "icon-sm";
}

/**
 * Bare icon button used in dense toolbars. Callers should wrap it in a Tooltip
 * when a shortcut or extra context helps discovery.
 */
export function IconButton({
  label,
  icon: Icon,
  iconClassName,
  variant = "ghost",
  size = "icon",
  className,
  disabled,
  ...props
}: IconButtonProps) {
  const variantClass = {
    primary: "border-primary bg-primary text-primary-foreground hover:bg-primary-hover",
    secondary: "border-border bg-surface-elevated text-foreground hover:bg-surface-hover",
    ghost: "border-transparent text-secondary hover:bg-surface-hover hover:text-foreground",
    outline: "border-border bg-transparent text-foreground hover:bg-surface-hover",
  }[variant];
  const sizeClass = size === "icon" ? "size-7" : "size-6";

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-40",
        variantClass,
        sizeClass,
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className={cn("size-4", iconClassName)} />
    </button>
  );
}

export function ModKeyHint({ suffix }: { suffix?: string }) {
  return (
    <span className="hidden items-center gap-1 sm:inline-flex">
      <Kbd>{isMacPlatform() ? "⌘" : "Ctrl"}</Kbd>
      {suffix ? <Kbd>{suffix}</Kbd> : null}
    </span>
  );
}
