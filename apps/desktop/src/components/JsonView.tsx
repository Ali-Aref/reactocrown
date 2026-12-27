import type { ReactNode } from "react";
import { highlightText } from "@/lib/highlight";
import { cn } from "@/lib/utils";

const TOKEN_PATTERN =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const TOKEN_PATTERN_GLOBAL = new RegExp(TOKEN_PATTERN.source, "g");

function tokenizeLine(line: string, lineIndex: number, highlight: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  TOKEN_PATTERN_GLOBAL.lastIndex = 0;
  let match = TOKEN_PATTERN_GLOBAL.exec(line);

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <span key={`${lineIndex}-plain-${lastIndex}`} className="text-muted">
          {highlightText(
            line.slice(lastIndex, match.index),
            highlight,
            `${lineIndex}-plain-${lastIndex}`,
          )}
        </span>,
      );
    }

    const [full, stringToken, colon] = match;
    if (stringToken) {
      if (colon) {
        nodes.push(
          <span key={`${lineIndex}-key-${match.index}`} className="text-syntax-key">
            {highlightText(stringToken, highlight, `${lineIndex}-key-${match.index}`)}
          </span>,
        );
        nodes.push(
          <span key={`${lineIndex}-colon-${match.index}`} className="text-muted">
            {highlightText(colon, highlight, `${lineIndex}-colon-${match.index}`)}
          </span>,
        );
      } else {
        nodes.push(
          <span key={`${lineIndex}-string-${match.index}`} className="text-syntax-string">
            {highlightText(stringToken, highlight, `${lineIndex}-string-${match.index}`)}
          </span>,
        );
      }
    } else if (full === "true" || full === "false") {
      nodes.push(
        <span key={`${lineIndex}-bool-${match.index}`} className="text-syntax-boolean">
          {highlightText(full, highlight, `${lineIndex}-bool-${match.index}`)}
        </span>,
      );
    } else if (full === "null") {
      nodes.push(
        <span key={`${lineIndex}-null-${match.index}`} className="text-syntax-null">
          {highlightText(full, highlight, `${lineIndex}-null-${match.index}`)}
        </span>,
      );
    } else {
      nodes.push(
        <span key={`${lineIndex}-number-${match.index}`} className="text-syntax-number">
          {highlightText(full, highlight, `${lineIndex}-number-${match.index}`)}
        </span>,
      );
    }

    lastIndex = match.index + full.length;
    match = TOKEN_PATTERN_GLOBAL.exec(line);
  }

  if (lastIndex < line.length) {
    nodes.push(
      <span key={`${lineIndex}-tail-${lastIndex}`} className="text-muted">
        {highlightText(line.slice(lastIndex), highlight, `${lineIndex}-tail-${lastIndex}`)}
      </span>,
    );
  }

  return nodes;
}

export function JsonView({
  value,
  className,
  highlight = "",
}: {
  value: unknown;
  className?: string;
  highlight?: string;
}) {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    text = "[Value could not be serialized for preview]";
  }
  // Large JSON strings can overflow the syntax regex's stack.
  const showSyntax = text.length <= 64 * 1024;

  return (
    <pre
      data-testid="json-view"
      className={cn(
        "overflow-auto whitespace-pre rounded-[4px] border border-border bg-background p-2.5 font-mono text-[11px] leading-[18px]",
        !showSyntax && "whitespace-pre-wrap break-words",
        className,
      )}
    >
      <code>
        {showSyntax
          ? text.split("\n").map((line, lineIndex) => (
              <span key={lineIndex} className="block">
                {line.length > 0 ? tokenizeLine(line, lineIndex, highlight) : "\u00A0"}
              </span>
            ))
          : highlightText(text, highlight, "large-json")}
      </code>
    </pre>
  );
}
