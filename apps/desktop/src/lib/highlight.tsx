import type { ReactNode } from "react";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightText(text: string, query: string, keyPrefix: string): ReactNode {
  const needle = query.trim();
  if (needle.length === 0) {
    return text;
  }
  const regex = new RegExp(escapeRegExp(needle), "gi");
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    nodes.push(
      <mark
        key={`${keyPrefix}-highlight-${index}`}
        data-highlight-match=""
        className="rounded-[2px] bg-warning/30 text-foreground"
      >
        {match[0]}
      </mark>,
    );
    lastIndex = match.index + match[0].length;
    index += 1;
    if (match[0].length === 0) {
      regex.lastIndex += 1;
    }
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : text;
}
