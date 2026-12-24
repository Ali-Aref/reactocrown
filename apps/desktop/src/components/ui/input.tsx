import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "h-8 w-full rounded-[4px] border border-border bg-background px-2.5 text-[13px] text-foreground outline-none transition-colors duration-100 placeholder:text-muted hover:border-border-strong focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-45",
        className,
      )}
      {...props}
    />
  );
}
