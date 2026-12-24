import type { StateChange } from "@reactocrown/protocol";
import type { JsonValue } from "@reactocrown/protocol";

export const MAX_STATE_PATH_CHARS = 256;
export const MAX_STATE_DIFF_CHANGES = 24;
export const MAX_STATE_DIFF_VALUE_BYTES = 4096;
export const MAX_STATE_DIFF_DEPTH = 6;

export type PathPattern = string[];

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
 * Escaped dot-path syntax shared with the desktop UI and Rust storage:
 * `\.` `\\` `\*` escape literal characters, `.` separates segments.
 * Returns null when a segment cannot be represented safely.
 */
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

export function pathMatchesPattern(
  segments: readonly string[],
  pattern: readonly string[],
): boolean {
  if (segments.length !== pattern.length) {
    return false;
  }
  return pattern.every((part, index) => part === "*" || part === segments[index]);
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

export function isSensitivePath(path: string, sensitivePatterns: readonly string[]): boolean {
  const segments = parseStatePath(path);
  if (!segments || segments.length === 0) {
    return false;
  }
  for (const candidate of sensitivePatterns) {
    const pattern = parseStatePath(candidate);
    if (pattern && pattern.length > 0 && pathMatchesPattern(segments, pattern)) {
      return true;
    }
  }
  return false;
}

export function isValidSensitivePathPattern(pattern: string): boolean {
  const segments = parseStatePath(pattern);
  return segments !== null && segments.length > 0;
}

export function isValidAllowedPathPattern(pattern: string): boolean {
  const segments = parseStatePath(pattern);
  return segments !== null && segments.length > 0;
}
/**
 * Replaces values at matching sensitive paths with `[redacted]` on a plain
 * JSON structure, returning a new value without mutating the input.
 */
export function maskSensitivePaths(
  value: JsonValue,
  sensitivePathSegments: readonly PathPattern[],
): JsonValue {
  if (sensitivePathSegments.length === 0) {
    return value;
  }
  const mask = (node: JsonValue, segments: string[]): JsonValue => {
    for (const pattern of sensitivePathSegments) {
      if (pathMatchesPattern(segments, pattern)) {
        return "[redacted]";
      }
    }
    if (Array.isArray(node)) {
      return node.map((item, index) => mask(item, [...segments, String(index)]));
    }
    if (node !== null && typeof node === "object") {
      const result: Record<string, JsonValue> = {};
      for (const [key, item] of Object.entries(node)) {
        result[key] = mask(item, [...segments, key]);
      }
      return result;
    }
    return node;
  };
  return mask(value, []);
}

export function readValueAtSegments(
  root: unknown,
  segments: readonly string[],
): { found: boolean; value: unknown } {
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
    if (isPlainObject(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return { found: false, value: undefined };
      }
      current = current[segment];
      continue;
    }
    return { found: false, value: undefined };
  }
  return { found: true, value: current };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Immutably replaces an existing primitive/leaf at a path on a raw store state,
 * preserving sibling references and non-serializable application values.
 * Returns null when traversal is unsafe or the target is missing.
 */
export function setRawValueAtSegments(
  root: unknown,
  segments: readonly string[],
  value: unknown,
): unknown | null {
  if (segments.length === 0) {
    return null;
  }
  const visit = (current: unknown, index: number): unknown | null => {
    const segment = segments[index]!;
    const isLast = index === segments.length - 1;
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) {
        return null;
      }
      const position = Number(segment);
      if (!Number.isSafeInteger(position) || position < 0 || position >= current.length) {
        return null;
      }
      const copy = current.slice();
      if (isLast) {
        copy[position] = value;
      } else {
        const next = visit(current[position], index + 1);
        if (next === null) {
          return null;
        }
        copy[position] = next;
      }
      return copy;
    }
    if (isPlainObject(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return null;
      }
      const copy: Record<string, unknown> = { ...current };
      if (isLast) {
        copy[segment] = value;
      } else {
        const next = visit(current[segment], index + 1);
        if (next === null) {
          return null;
        }
        copy[segment] = next;
      }
      return copy;
    }
    return null;
  };
  return visit(root, 0);
}

function deepEqual(left: JsonValue, right: JsonValue): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => deepEqual(item, right[index]!));
  }
  if (
    left !== null &&
    right !== null &&
    typeof left === "object" &&
    typeof right === "object" &&
    !Array.isArray(left) &&
    !Array.isArray(right)
  ) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) {
      return false;
    }
    return leftKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(right, key) &&
        deepEqual(
          (left as Record<string, JsonValue>)[key]!,
          (right as Record<string, JsonValue>)[key]!,
        ),
    );
  }
  return false;
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? "").length;
}

export function jsonValuesEqual(left: JsonValue, right: JsonValue): boolean {
  return deepEqual(left, right);
}

export interface StateDiffOptions {
  maxChanges?: number;
  maxValueBytes?: number;
  maxDepth?: number;
}

/**
 * Computes a bounded path diff between two sanitized snapshots. Returns null
 * when the change cannot be represented safely within bounds (caller should
 * publish a replacement snapshot instead).
 */
export function computeStateChanges(
  previous: JsonValue,
  next: JsonValue,
  options: StateDiffOptions = {},
): StateChange[] | null {
  const maxChanges = options.maxChanges ?? MAX_STATE_DIFF_CHANGES;
  const maxValueBytes = options.maxValueBytes ?? MAX_STATE_DIFF_VALUE_BYTES;
  const maxDepth = options.maxDepth ?? MAX_STATE_DIFF_DEPTH;
  const changes: StateChange[] = [];
  let failed = false;

  const emitSet = (segments: string[], value: JsonValue, previousValue?: JsonValue): boolean => {
    if (segments.length === 0) {
      return false;
    }
    const path = formatStatePath(segments);
    if (!path || path.length === 0 || byteLength(value) > maxValueBytes) {
      return false;
    }
    if (previousValue !== undefined && byteLength(previousValue) > maxValueBytes) {
      return false;
    }
    const change: StateChange = { path, kind: "set", value };
    if (previousValue !== undefined) {
      change.previous = previousValue;
    }
    changes.push(change);
    return changes.length <= maxChanges;
  };

  const emitDelete = (segments: string[], previousValue: JsonValue): boolean => {
    if (segments.length === 0) {
      return false;
    }
    const path = formatStatePath(segments);
    if (!path || path.length === 0 || byteLength(previousValue) > maxValueBytes) {
      return false;
    }
    changes.push({ path, kind: "delete", previous: previousValue });
    return changes.length <= maxChanges;
  };

  const walk = (left: JsonValue, right: JsonValue, segments: string[], depth: number): void => {
    if (failed || deepEqual(left, right)) {
      return;
    }
    if (depth > maxDepth) {
      failed = true;
      return;
    }
    const leftIsArray = Array.isArray(left);
    const rightIsArray = Array.isArray(right);
    const leftIsObject = left !== null && typeof left === "object" && !leftIsArray;
    const rightIsObject = right !== null && typeof right === "object" && !rightIsArray;

    if (leftIsArray && rightIsArray) {
      if (left.length !== right.length) {
        if (!emitSet(segments, right, left)) {
          failed = true;
        }
        return;
      }
      for (let index = 0; index < left.length; index += 1) {
        walk(left[index]!, right[index]!, [...segments, String(index)], depth + 1);
        if (failed) {
          return;
        }
      }
      return;
    }
    if (leftIsObject && rightIsObject) {
      const leftRecord = left as Record<string, JsonValue>;
      const rightRecord = right as Record<string, JsonValue>;
      const keys = Array.from(new Set([...Object.keys(leftRecord), ...Object.keys(rightRecord)]));
      for (const key of keys) {
        const inLeft = Object.prototype.hasOwnProperty.call(leftRecord, key);
        const inRight = Object.prototype.hasOwnProperty.call(rightRecord, key);
        if (inLeft && !inRight) {
          if (!emitDelete([...segments, key], leftRecord[key]!)) {
            failed = true;
            return;
          }
        } else if (!inLeft && inRight) {
          if (!emitSet([...segments, key], rightRecord[key]!)) {
            failed = true;
            return;
          }
        } else {
          walk(leftRecord[key]!, rightRecord[key]!, [...segments, key], depth + 1);
          if (failed) {
            return;
          }
        }
      }
      return;
    }
    if (!emitSet(segments, right, left)) {
      failed = true;
    }
  };

  walk(previous, next, [], 0);
  return failed ? null : changes;
}
