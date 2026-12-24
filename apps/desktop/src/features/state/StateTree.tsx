import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { JsonValue } from "@reactocrown/protocol";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  collectSearchVisiblePaths,
  formatStatePath,
  formatStateValuePreview,
  isStatePathAllowed,
  stateValueType,
} from "@/features/state/state-path";
import { cn } from "@/lib/utils";

interface StateTreeProps {
  value: JsonValue;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
  changedPaths: ReadonlySet<string>;
  editable: boolean;
  allowedPaths: readonly string[];
}

function primitiveClass(type: string): string {
  switch (type) {
    case "string":
      return "text-syntax-string";
    case "number":
      return "text-syntax-number";
    case "boolean":
      return "text-syntax-boolean";
    case "null":
      return "text-syntax-null";
    default:
      return "text-secondary";
  }
}

function collectContainerPaths(value: JsonValue, limit = 4000): string[] {
  const paths: string[] = [];
  const visit = (node: JsonValue, segments: string[]): void => {
    if (paths.length >= limit) {
      return;
    }
    if (Array.isArray(node)) {
      paths.push(formatStatePath(segments) ?? "");
      node.forEach((item, index) => visit(item, [...segments, String(index)]));
    } else if (node !== null && typeof node === "object") {
      paths.push(formatStatePath(segments) ?? "");
      for (const [key, item] of Object.entries(node)) {
        visit(item, [...segments, key]);
      }
    }
  };
  visit(value, []);
  return paths;
}

export function StateTree({
  value,
  selectedPath,
  onSelectPath,
  changedPaths,
  editable,
  allowedPaths,
}: StateTreeProps) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([""]));
  const visiblePaths = useMemo(() => collectSearchVisiblePaths(value, search), [value, search]);
  const searchActive = search.trim().length > 0;

  const toggle = (path: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const expandAll = () => {
    setExpanded(new Set(collectContainerPaths(value)));
  };

  const collapseAll = () => {
    setExpanded(new Set());
  };

  const renderNode = (node: JsonValue, segments: string[], depth: number): React.ReactNode => {
    const path = segments.length === 0 ? "" : formatStatePath(segments);
    if (path === null) {
      return null;
    }
    if (visiblePaths && !visiblePaths.has(path)) {
      return null;
    }
    const isRoot = segments.length === 0;
    const segment = segments[segments.length - 1];
    const label = isRoot ? "state" : (segment ?? "");
    const type = stateValueType(node);
    const isArray = Array.isArray(node);
    const isObject = !isArray && node !== null && typeof node === "object";
    const isContainer = isArray || isObject;
    const childEntries: Array<[string, JsonValue]> = isArray
      ? node.map((item, index) => [String(index), item])
      : isObject
        ? Object.entries(node)
        : [];
    const isExpanded =
      expanded.has(path) || (searchActive && isContainer && visiblePaths?.has(path));
    const selected = selectedPath === path;
    const changed = changedPaths.has(path);
    const pathEditable =
      editable && !isRoot && isContainer === false && isStatePathAllowed(path, allowedPaths);

    return (
      <div
        key={path || "root"}
        role="treeitem"
        aria-expanded={isContainer ? isExpanded : undefined}
      >
        <div
          data-state-path={path}
          data-changed={changed ? "true" : undefined}
          data-selected={selected ? "true" : undefined}
          className={cn(
            "group flex min-h-[26px] items-center gap-1 border-l-2 pr-2 text-[12px] leading-[18px]",
            selected ? "border-l-primary bg-surface-selected" : "border-l-transparent",
            !selected && changed && "bg-warning/10",
            "hover:bg-surface-hover",
          )}
          style={{ paddingLeft: depth * 14 + 4 }}
        >
          {isContainer ? (
            <button
              type="button"
              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${label}`}
              title={`${isExpanded ? "Collapse" : "Expand"} ${label}`}
              onClick={() => toggle(path)}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-[3px] text-muted hover:bg-surface-hover hover:text-foreground"
            >
              {isExpanded ? (
                <ChevronDown aria-hidden="true" className="size-3.5" />
              ) : (
                <ChevronRight aria-hidden="true" className="size-3.5" />
              )}
            </button>
          ) : (
            <span aria-hidden="true" className="size-5 shrink-0" />
          )}
          <button
            type="button"
            onClick={() => onSelectPath(path)}
            aria-label={`Inspect state path ${path || "state"}`}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left focus-visible:outline-none"
          >
            <span
              className={cn(
                "shrink-0 font-mono text-[11px]",
                isArray ? "text-muted" : "text-syntax-key",
              )}
            >
              {isArray ? `[${label}]` : label}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-[2px] border border-border px-1 font-mono text-[9px] uppercase leading-[14px] tracking-[0.03em] text-muted",
              )}
            >
              {type}
            </span>
            {isContainer ? (
              <span className="truncate font-mono text-[11px] text-muted">
                {isArray ? `${node.length} items` : `${Object.keys(node).length} keys`}
              </span>
            ) : (
              <span
                className={cn(
                  "truncate font-mono text-[11px]",
                  primitiveClass(type),
                  node === "[redacted]" && "italic text-muted",
                )}
              >
                {typeof node === "string"
                  ? JSON.stringify(formatStateValuePreview(node, 64).replace(/^"|"$/g, "")).slice(
                      0,
                      74,
                    )
                  : formatStateValuePreview(node, 64)}
              </span>
            )}
            {pathEditable ? (
              <span
                title="Editable path in the inspector"
                aria-label="Editable path"
                className="ml-auto size-[5px] shrink-0 rounded-full bg-primary"
              />
            ) : null}
            {changed ? (
              <span
                title="Changed in recent captured history"
                aria-label="Recently changed"
                className={cn(
                  "shrink-0 font-mono text-[9px] uppercase tracking-[0.04em] text-warning",
                  pathEditable ? "ml-1" : "ml-auto",
                )}
              >
                changed
              </span>
            ) : null}
          </button>
        </div>
        {isContainer && isExpanded ? (
          <div role="group">
            {childEntries.map(([key, child]) => renderNode(child, [...segments, key], depth + 1))}
          </div>
        ) : null}
      </div>
    );
  };

  const rendered = renderNode(value, [], 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-surface px-3 py-2">
        <div className="relative min-w-[180px] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
          />
          <Input
            aria-label="Search state properties"
            placeholder="Search state by property name…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-7 pl-7 text-[12px]"
          />
        </div>
        <Button size="xs" variant="ghost" onClick={expandAll}>
          <ChevronsUpDown aria-hidden="true" className="size-3.5" />
          Expand all
        </Button>
        <Button size="xs" variant="ghost" onClick={collapseAll}>
          <ChevronsDownUp aria-hidden="true" className="size-3.5" />
          Collapse all
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-1" role="tree" aria-label="State tree">
        {rendered ?? (
          <div className="px-4 py-8 text-center text-[12px] text-muted">
            No state properties match “{search.trim()}”.
          </div>
        )}
      </div>
    </div>
  );
}
