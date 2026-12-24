import * as SwitchPrimitive from "@radix-ui/react-switch";

export function Switch({
  id,
  checked,
  onCheckedChange,
  "aria-label": ariaLabel,
  disabled,
}: {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  "aria-label"?: string;
  disabled?: boolean;
}) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={ariaLabel}
      disabled={disabled}
      className="relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-surface-elevated transition-colors duration-100 data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:cursor-not-allowed disabled:opacity-45"
    >
      <SwitchPrimitive.Thumb className="block size-3.5 translate-x-[1px] rounded-full bg-secondary transition-transform duration-100 data-[state=checked]:translate-x-[15px] data-[state=checked]:bg-primary-foreground" />
    </SwitchPrimitive.Root>
  );
}
