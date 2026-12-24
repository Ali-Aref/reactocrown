import { FlaskConical } from "lucide-react";

/** Consistent marker for every fictional fixture surface in the demo workspace. */
export function DemoFixtureBadge({ showIcon = false }: { showIcon?: boolean }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[3px] border px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.04em] tint-warning text-warning">
      {showIcon ? <FlaskConical aria-hidden="true" className="size-3" /> : null}
      Demo fixture
    </span>
  );
}
