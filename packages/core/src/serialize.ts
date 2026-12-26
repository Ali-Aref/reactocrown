import type { JsonValue } from "@reactocrown/protocol";
import { utf8ByteLength } from "@reactocrown/protocol";
import { REDACTED, createRedactor, type Redactor } from "./redaction";

export interface SafeSerializeOptions {
  maxDepth?: number;
  maxStringChars?: number;
  maxArrayItems?: number;
  maxObjectKeys?: number;
  maxBytes?: number;
  redactor?: Redactor;
}

const DEFAULT_LIMITS = {
  maxDepth: 6,
  maxStringChars: 2048,
  maxArrayItems: 50,
  maxObjectKeys: 50,
  maxBytes: 16 * 1024,
};

const MAX_PROTOCOL_DEPTH = 7;
const MAX_STRING_CHARS_LIMIT = 16 * 1024 * 1024;
const MAX_ITEMS_LIMIT = 1_000_000;

/** Counts Unicode code points (used to match the protocol character limits). */
export function charLength(value: string): number {
  return Array.from(value).length;
}

export function truncateChars(value: string, maxChars: number, marker = "…[truncated]"): string {
  if (maxChars <= 0) {
    return value.length > 0 ? marker : "";
  }
  const chars = Array.from(value);
  if (chars.length <= maxChars) {
    return value;
  }
  return `${chars.slice(0, maxChars).join("")}${marker}`;
}

interface ResolvedLimits {
  maxDepth: number;
  maxStringChars: number;
  maxArrayItems: number;
  maxObjectKeys: number;
  maxBytes: number;
  redactor: Redactor;
}

function resolveLimits(options: SafeSerializeOptions): ResolvedLimits {
  const maxDepth = Math.min(
    Math.max(0, Math.floor(options.maxDepth ?? DEFAULT_LIMITS.maxDepth)),
    MAX_PROTOCOL_DEPTH,
  );
  return {
    maxDepth,
    maxStringChars: Math.max(
      16,
      Math.min(options.maxStringChars ?? DEFAULT_LIMITS.maxStringChars, MAX_STRING_CHARS_LIMIT),
    ),
    maxArrayItems: Math.max(
      1,
      Math.min(options.maxArrayItems ?? DEFAULT_LIMITS.maxArrayItems, MAX_ITEMS_LIMIT),
    ),
    maxObjectKeys: Math.max(
      1,
      Math.min(options.maxObjectKeys ?? DEFAULT_LIMITS.maxObjectKeys, MAX_ITEMS_LIMIT),
    ),
    maxBytes: Math.max(64, options.maxBytes ?? DEFAULT_LIMITS.maxBytes),
    redactor: options.redactor ?? createRedactor(),
  };
}

function serializeValue(
  value: unknown,
  depth: number,
  ancestors: WeakSet<object>,
  limits: ResolvedLimits,
): JsonValue {
  if (value === null) {
    return null;
  }
  switch (typeof value) {
    case "boolean":
      return value;
    case "number":
      return Number.isFinite(value) ? value : String(value);
    case "string":
      return truncateChars(limits.redactor.redactString(value), limits.maxStringChars);
    case "bigint":
      return value.toString();
    case "undefined":
      return "[undefined]";
    case "function":
      return "[Function]";
    case "symbol":
      return value.toString();
    case "object":
      break;
  }

  const objectValue = value as object;

  if (objectValue instanceof Error) {
    const stack = objectValue.stack
      ? truncateChars(limits.redactor.redactString(objectValue.stack), limits.maxStringChars)
      : undefined;
    const result: Record<string, JsonValue> = {
      name: truncateChars(limits.redactor.redactString(objectValue.name || "Error"), 128),
      message: truncateChars(
        limits.redactor.redactString(objectValue.message || ""),
        limits.maxStringChars,
      ),
    };
    if (stack) {
      result.stack = stack;
    }
    return result;
  }
  if (objectValue instanceof Date) {
    return Number.isNaN(objectValue.getTime()) ? "Invalid Date" : objectValue.toISOString();
  }
  if (objectValue instanceof RegExp) {
    return truncateChars(objectValue.toString(), 256);
  }
  if (typeof ArrayBuffer !== "undefined" && objectValue instanceof ArrayBuffer) {
    return `[ArrayBuffer ${objectValue.byteLength} bytes]`;
  }

  if (ancestors.has(objectValue)) {
    return "[Circular]";
  }
  if (depth >= limits.maxDepth) {
    return "[MaxDepth]";
  }

  ancestors.add(objectValue);
  try {
    if (Array.isArray(objectValue)) {
      const result: JsonValue[] = [];
      const count = Math.min(objectValue.length, limits.maxArrayItems);
      for (let index = 0; index < count; index += 1) {
        let item: unknown;
        try {
          item = objectValue[index];
        } catch {
          result.push("[Unserializable]");
          continue;
        }
        result.push(serializeValue(item, depth + 1, ancestors, limits));
      }
      if (objectValue.length > count) {
        result.push(`[+${objectValue.length - count} items]`);
      }
      return result;
    }

    if (typeof Map !== "undefined" && objectValue instanceof Map) {
      const entries: JsonValue[] = [];
      let index = 0;
      for (const [key, entryValue] of objectValue) {
        if (index >= limits.maxArrayItems) {
          break;
        }
        entries.push([
          serializeValue(key, depth + 1, ancestors, limits),
          serializeValue(entryValue, depth + 1, ancestors, limits),
        ]);
        index += 1;
      }
      if (objectValue.size > index) {
        entries.push(`[+${objectValue.size - index} entries]`);
      }
      return { "[Map]": entries };
    }

    if (typeof Set !== "undefined" && objectValue instanceof Set) {
      const items: JsonValue[] = [];
      let index = 0;
      for (const entryValue of objectValue) {
        if (index >= limits.maxArrayItems) {
          break;
        }
        items.push(serializeValue(entryValue, depth + 1, ancestors, limits));
        index += 1;
      }
      if (objectValue.size > index) {
        items.push(`[+${objectValue.size - index} items]`);
      }
      return { "[Set]": items };
    }

    let keys: string[];
    try {
      keys = Object.keys(objectValue);
    } catch {
      return "[Unserializable]";
    }
    const result: Record<string, JsonValue> = {};
    const count = Math.min(keys.length, limits.maxObjectKeys);
    for (let index = 0; index < count; index += 1) {
      const key = keys[index];
      if (key === undefined) {
        continue;
      }
      const safeKey = truncateChars(limits.redactor.redactString(key), 128);
      if (limits.redactor.isSensitiveKey(key)) {
        result[safeKey] = REDACTED;
        continue;
      }
      let property: unknown;
      try {
        property = (objectValue as Record<string, unknown>)[key];
      } catch {
        result[safeKey] = "[Unserializable]";
        continue;
      }
      result[safeKey] = serializeValue(property, depth + 1, ancestors, limits);
    }
    if (keys.length > count) {
      result["…"] = `[+${keys.length - count} keys]`;
    }
    return result;
  } finally {
    ancestors.delete(objectValue);
  }
}

/**
 * Converts any value into a bounded JSON value, masking sensitive keys and
 * configured secrets before the data can enter the offline queue or a batch.
 */
export function safeSerialize(value: unknown, options: SafeSerializeOptions = {}): JsonValue {
  const limits = resolveLimits(options);
  const result = serializeValue(value, 0, new WeakSet<object>(), limits);
  const encoded = JSON.stringify(result);
  if (encoded !== undefined && utf8ByteLength(encoded) > limits.maxBytes) {
    return `[Object truncated: exceeded ${limits.maxBytes} bytes]`;
  }
  return result;
}
