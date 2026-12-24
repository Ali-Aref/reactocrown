import { cn } from "@/lib/utils";

const TOKEN_PATTERN =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const TOKEN_PATTERN_GLOBAL = new RegExp(TOKEN_PATTERN.source, "g");

function tokenizeLine(line: string, lineIndex: number): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  TOKEN_PATTERN_GLOBAL.lastIndex = 0;
  let match = TOKEN_PATTERN_GLOBAL.exec(line);

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <span key={`${lineIndex}-plain-${lastIndex}`} className="text-muted">
          {line.slice(lastIndex, match.index)}
        </span>,
      );
    }

    const [full, stringToken, colon] = match;
    if (stringToken) {
      if (colon) {
        nodes.push(
          <span key={`${lineIndex}-key-${match.index}`} className="text-syntax-key">
            {stringToken}
          </span>,
        );
        nodes.push(
          <span key={`${lineIndex}-colon-${match.index}`} className="text-muted">
            {colon}
          </span>,
        );
      } else {
        nodes.push(
          <span key={`${lineIndex}-string-${match.index}`} className="text-syntax-string">
            {stringToken}
          </span>,
        );
      }
    } else if (full === "true" || full === "false") {
      nodes.push(
        <span key={`${lineIndex}-bool-${match.index}`} className="text-syntax-boolean">
          {full}
        </span>,
      );
    } else if (full === "null") {
      nodes.push(
        <span key={`${lineIndex}-null-${match.index}`} className="text-syntax-null">
          {full}
        </span>,
      );
    } else {
      nodes.push(
        <span key={`${lineIndex}-number-${match.index}`} className="text-syntax-number">
          {full}
        </span>,
      );
    }

    lastIndex = match.index + full.length;
    match = TOKEN_PATTERN_GLOBAL.exec(line);
  }

  if (lastIndex < line.length) {
    nodes.push(
      <span key={`${lineIndex}-tail-${lastIndex}`} className="text-muted">
        {line.slice(lastIndex)}
      </span>,
    );
  }

  return nodes;
}

export function JsonView({ value, className }: { value: unknown; className?: string }) {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    text = "[Value could not be serialized for preview]";
  }

  return (
    <pre
      data-testid="json-view"
      className={cn(
        "overflow-auto whitespace-pre rounded-[4px] border border-border bg-background p-2.5 font-mono text-[11px] leading-[18px]",
        className,
      )}
    >
      <code>
        {text.split("\n").map((line, lineIndex) => (
          <span key={lineIndex} className="block">
            {line.length > 0 ? tokenizeLine(line, lineIndex) : "\u00A0"}
          </span>
        ))}
      </code>
    </pre>
  );
}
