import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[4px] border text-[12px] font-semibold leading-4 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
  {
    variants: {
      variant: {
        primary:
          "border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover",
        secondary:
          "border-border bg-surface-elevated text-foreground hover:border-border-strong hover:bg-surface-hover",
        ghost:
          "border-transparent bg-transparent text-secondary hover:bg-surface-hover hover:text-foreground",
        outline: "border-border bg-surface text-foreground hover:bg-surface-hover",
      },
      size: {
        xs: "h-[26px] gap-1 px-[7px] text-[11.5px]",
        sm: "h-7 px-2.5 text-[12px]",
        md: "h-8 px-3 text-[12px]",
        lg: "h-[34px] px-3 text-[12px]",
        icon: "size-7 p-0",
        "icon-sm": "size-6 p-0",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  },
);

export interface ButtonProps extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot
        data-slot="button"
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
  return (
    <button
      type={type}
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
