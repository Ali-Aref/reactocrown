import { FlaskConical } from "lucide-react";

export function DemoFixtureBadge() {
  return (
    <span className="inline-flex h-[18px] items-center gap-1 rounded-[3px] border px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.04em] tint-warning text-warning">
      <FlaskConical aria-hidden="true" className="size-3" />
      Demo fixture
    </span>
  );
}
