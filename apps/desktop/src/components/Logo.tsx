import { cn } from "@/lib/utils";

/**
 * Approved ReactoCrown brand mark: geometric crown + terminal baseline drawn on
 * a 24 px grid with rounded joins. Inherits color from `currentColor`.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M3 7 7.5 11 12 4l4.5 7L21 7l-2 12H5L3 7Z" />
      <path d="M5 19h14" />
    </svg>
  );
}

const MARK_CLASS = {
  sm: "size-[19px]",
  md: "size-6",
  lg: "size-[30px]",
} as const;

const WORD_CLASS = {
  sm: "text-[16px] leading-[22px] tracking-[0.01em]",
  md: "text-[18px] leading-[24px] tracking-[0.01em]",
  lg: "text-[28px] leading-[34px] tracking-[0.01em]",
} as const;

export type LogoSize = keyof typeof MARK_CLASS;

export function Logo({
  size = "md",
  showWordmark = true,
  className,
}: {
  size?: LogoSize;
  showWordmark?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex select-none items-center gap-2.5", className)}>
      <LogoMark className={cn("text-primary", MARK_CLASS[size])} />
      {showWordmark ? (
        <span className={cn("font-display font-semibold text-foreground", WORD_CLASS[size])}>
          ReactoCrown
        </span>
      ) : null}
    </span>
  );
}
