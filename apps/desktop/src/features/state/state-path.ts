import type { JsonValue } from "@reactocrown/protocol";
import type { StateChangeRecord } from "@/features/state/state-types";

export const MAX_STATE_PATH_CHARS = 256;

function isControlChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return code <= 0x1f || code === 0x7f;
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    if (isControlChar(char)) {
      return true;
    }
  }
  return false;
}

/**
 * Escaped dot-path parser mirrored with the SDK and Rust storage:
 * `\.` `\\` `\*` escape literal characters and `.` separates segments.
 */
export function parseStatePath(path: string): string[] | null {
  if (typeof path !== "string" || Array.from(path).length > MAX_STATE_PATH_CHARS) {
    return null;
  }
  if (path.length === 0) {
    return [];
  }
  const segments: string[] = [];
  let current = "";
  let hasContent = false;
  for (let index = 0; index < path.length; index += 1) {
    const char = path[index]!;
    if (char === "\\") {
      const next = path[index + 1];
      if (next === undefined) {
        return null;
      }
      current += next;
      hasContent = true;
      index += 1;
      continue;
    }
    if (char === ".") {
      if (!hasContent) {
        return null;
      }
      segments.push(current);
      current = "";
      hasContent = false;
      continue;
    }
    if (isControlChar(char)) {
      return null;
    }
    current += char;
    hasContent = true;
  }
  if (!hasContent) {
    return null;
  }
  segments.push(current);
  return segments;
}

export function formatStatePath(segments: readonly string[]): string | null {
  if (segments.length === 0) {
    return "";
  }
  const formatted: string[] = [];
  for (const segment of segments) {
    if (segment.length === 0 || hasControlCharacter(segment)) {
      return null;
    }
    formatted.push(segment.replace(/[\\*.]/g, (char) => `\\${char}`));
  }
  const path = formatted.join(".");
  return Array.from(path).length <= MAX_STATE_PATH_CHARS ? path : null;
}

export function pathMatchesPattern(
  segments: readonly string[],
  patternSegments: readonly string[],
): boolean {
  if (segments.length !== patternSegments.length) {
    return false;
  }
  return patternSegments.every((part, index) => part === "*" || part === segments[index]);
}

export function isStatePathAllowed(path: string, allowedPatterns: readonly string[]): boolean {
  const segments = parseStatePath(path);
  if (!segments || segments.length === 0) {
    return false;
  }
  for (const candidate of allowedPatterns) {
    const pattern = parseStatePath(candidate);
    if (pattern && pattern.length > 0 && pathMatchesPattern(segments, pattern)) {
      return true;
    }
  }
  return false;
}

export function readStateValueAtPath(
  root: unknown,
  path: string,
): { found: boolean; value: unknown } {
  const segments = parseStatePath(path);
  if (segments === null) {
    return { found: false, value: undefined };
  }
  let current: unknown = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) {
        return { found: false, value: undefined };
      }
      const index = Number(segment);
      if (!Number.isSafeInteger(index) || index < 0 || index >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[index];
      continue;
    }
    if (typeof current === "object" && current !== null) {
      const record = current as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, segment)) {
        return { found: false, value: undefined };
      }
      current = record[segment];
      continue;
    }
    return { found: false, value: undefined };
  }
  return { found: true, value: current };
}

export function stateValueType(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return typeof value;
}

export function isPrimitiveStateValue(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

export function formatStateValuePreview(value: unknown, maxChars = 80): string {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else if (value === undefined) {
    text = "[undefined]";
  } else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = "[Unserializable]";
    }
  }
  const chars = Array.from(text);
  if (chars.length <= maxChars) {
    return text;
  }
  return `${chars.slice(0, maxChars).join("")}…`;
}

export interface StatePathMatch {
  path: string;
  segment: string;
  segments: string[];
  isMatch: boolean;
}

/**
 * Returns every path that should stay visible when searching property names:
 * matching nodes, their ancestors and their direct children for context.
 */
export function collectSearchVisiblePaths(value: JsonValue, search: string): Set<string> | null {
  const query = search.trim().toLowerCase();
  if (query.length === 0) {
    return null;
  }
  const matches = new Set<string>();
  const pathOf = (segments: readonly string[]): string =>
    formatStatePath(segments) ?? segments.join(".");
  const visit = (node: JsonValue, segments: string[]): boolean => {
    const path = pathOf(segments);
    const label = segments.length > 0 ? segments[segments.length - 1]! : "state";
    let selfMatch = label.toLowerCase().includes(query) || path.toLowerCase().includes(query);
    if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) {
        const childPath = pathOf(segments.concat(String(index)));
        if (visit(node[index]!, segments.concat(String(index)))) {
          matches.add(childPath);
          selfMatch = true;
        }
      }
    } else if (node !== null && typeof node === "object") {
      for (const [key, child] of Object.entries(node)) {
        const childSegments = [...segments, key];
        const childPath = pathOf(childSegments);
        if (visit(child as JsonValue, childSegments)) {
          matches.add(childPath);
          selfMatch = true;
        }
      }
    }
    if (selfMatch) {
      matches.add(path);
      if (segments.length > 0) {
        if (Array.isArray(node)) {
          node.forEach((_, index) => matches.add(pathOf(segments.concat(String(index)))));
        } else if (node !== null && typeof node === "object") {
          for (const key of Object.keys(node)) {
            matches.add(pathOf(segments.concat(key)));
          }
        }
      }
    }
    return selfMatch;
  };
  visit(value, []);
  return matches;
}

export function recentChangedPaths(changes: readonly StateChangeRecord[]): Set<string> {
  const paths = new Set<string>();
  const recent = changes.slice(0, 20);
  for (const change of recent) {
    paths.add(change.path);
  }
  return paths;
}

export function latestChangeForPath(
  changes: readonly StateChangeRecord[],
  path: string,
): StateChangeRecord | null {
  return changes.find((change) => change.path === path) ?? null;
}

export type EditParseResult =
  { ok: true; value: string | number | boolean } | { ok: false; error: string };

/**
 * Parses a scalar edit from text input based on the current value type. The
 * SDK adapter re-validates the type and allowlist before applying any edit.
 */
export function parseStateEditInput(currentValue: unknown, rawInput: string): EditParseResult {
  if (typeof currentValue === "string") {
    const chars = Array.from(rawInput);
    if (chars.length > 1024) {
      return { ok: false, error: "Text value must be at most 1024 characters." };
    }
    return { ok: true, value: rawInput };
  }
  if (typeof currentValue === "number") {
    const trimmed = rawInput.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: "Enter a number." };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: "Enter a finite number." };
    }
    return { ok: true, value: parsed };
  }
  if (typeof currentValue === "boolean") {
    if (rawInput === "true" || rawInput === "false") {
      return { ok: true, value: rawInput === "true" };
    }
    return { ok: false, error: "Choose true or false." };
  }
  return { ok: false, error: "Only primitive values can be edited safely." };
}

export function stateEditAllowedForValue(value: unknown): boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
