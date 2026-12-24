import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface FieldRow {
  label: string;
  value: ReactNode;
  mono?: boolean;
}

export function FieldList({
  fields,
  className,
  style = "default",
  align = "left",
}: {
  fields: FieldRow[];
  className?: string;
  style?: "default" | "inspector";
  align?: "left" | "right";
}) {
  const isInspector = style === "inspector";
  return (
    <dl
      className={cn(
        "grid",
        isInspector
          ? "grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-[5px] text-[11px] leading-4"
          : "grid-cols-[minmax(92px,132px)_minmax(0,1fr)] gap-x-3 gap-y-2 text-[12px] leading-[18px]",
        className,
      )}
    >
      {fields.map((field) => (
        <Fragment key={field.label}>
          <dt className={cn("text-muted", isInspector && "font-sans")}>{field.label}</dt>
          <dd
            className={cn(
              "min-w-0 break-words",
              align === "right" ? "text-right" : "text-left",
              isInspector
                ? "font-mono text-[11px] text-secondary"
                : cn("text-foreground", field.mono && "font-mono text-[11px]"),
            )}
          >
            {field.value}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
