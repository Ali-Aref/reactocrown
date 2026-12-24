import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  id,
  value,
  onValueChange,
  options,
  ariaLabel,
  className,
  disabled,
  leadingIcon,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  leadingIcon?: ReactNode;
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          "inline-flex h-8 shrink-0 items-center justify-between gap-2 rounded-[4px] border border-border bg-background px-2.5 text-[13px] text-foreground outline-none transition-colors duration-100 hover:border-border-strong focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-45",
          className,
        )}
      >
        {leadingIcon ? <span className="shrink-0 text-muted">{leadingIcon}</span> : null}
        <span className="min-w-0 flex-1 truncate text-left">
          <SelectPrimitive.Value />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-[70] max-h-[280px] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[4px] border border-border-strong bg-surface-elevated text-foreground shadow-[var(--shadow-panel)] focus:outline-none"
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className="relative flex h-7 cursor-default select-none items-center rounded-[3px] py-1 pl-2 pr-7 text-[13px] outline-none data-[highlighted]:bg-surface-hover data-[state=checked]:text-primary"
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex items-center">
                  <Check aria-hidden="true" className="size-3.5" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
