import type { LogLevel } from "@reactocrown/protocol";
import type { Redactor } from "./redaction";
import { safeSerialize, truncateChars } from "./serialize";
import type { ConsoleCaptureConfig, LogEntryInput } from "./types";

export type ConsoleMethod = "trace" | "debug" | "log" | "info" | "warn" | "error";

export const CONSOLE_METHODS: readonly ConsoleMethod[] = [
  "trace",
  "debug",
  "log",
  "info",
  "warn",
  "error",
];

export interface ConsoleListener {
  (method: ConsoleMethod, args: readonly unknown[]): void;
}

interface ConsoleHookState {
  installed: boolean;
  originals: Partial<Record<ConsoleMethod, (...args: unknown[]) => unknown>>;
  listeners: Set<ConsoleListener>;
  depth: number;
}

const HOOK_KEY = Symbol.for("reactocrown.consoleHook.v1");

function globalRecord(): Record<PropertyKey, unknown> {
  return globalThis as unknown as Record<PropertyKey, unknown>;
}

function hookState(): ConsoleHookState {
  const target = globalRecord();
  const existing = target[HOOK_KEY] as ConsoleHookState | undefined;
  if (existing) {
    // Recreate listener storage if a stale hot-reload replaced it.
    if (!(existing.listeners instanceof Set)) {
      existing.listeners = new Set();
    }
    return existing;
  }
  const state: ConsoleHookState = {
    installed: false,
    originals: {},
    listeners: new Set(),
    depth: 0,
  };
  Object.defineProperty(target, HOOK_KEY, {
    value: state,
    configurable: true,
    enumerable: false,
    writable: false,
  });
  return state;
}

/**
 * Installs one shared wrapper around `console.*` regardless of how many SDK
 * clients or hot-reloaded module copies ask for it. Original console behavior
 * and `this` binding are preserved, recursion is guarded and teardown restores
 * the original functions once the last listener unsubscribes.
 */
export function registerConsoleCapture(listener: ConsoleListener): () => void {
  const state = hookState();
  state.listeners.add(listener);
  if (!state.installed && typeof console !== "undefined") {
    for (const method of CONSOLE_METHODS) {
      const current = (console as unknown as Record<string, unknown>)[method];
      if (typeof current !== "function") {
        continue;
      }
      const original = current as (...args: unknown[]) => unknown;
      state.originals[method] = original;
      const wrapper = function (this: unknown, ...args: unknown[]): unknown {
        if (state.depth > 0) {
          return original.apply(this, args);
        }
        state.depth += 1;
        try {
          const result = original.apply(this, args);
          for (const active of Array.from(state.listeners)) {
            try {
              active(method, args);
            } catch {
              // Capture failures must never affect the application's console.
            }
          }
          return result;
        } finally {
          state.depth -= 1;
        }
      };
      try {
        (console as unknown as Record<string, unknown>)[method] = wrapper;
      } catch {
        // A locked-down runtime may make individual methods read-only.
      }
    }
    state.installed = true;
  }

  let disposed = false;
  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    state.listeners.delete(listener);
    if (state.listeners.size === 0 && state.installed) {
      for (const method of CONSOLE_METHODS) {
        const original = state.originals[method];
        if (typeof original === "function") {
          try {
            (console as unknown as Record<string, unknown>)[method] = original;
          } catch {
            // Ignore read-only console methods during teardown.
          }
        }
      }
      state.originals = {};
      state.installed = false;
    }
  };
}

export function consoleMethodToLevel(method: ConsoleMethod): LogLevel {
  switch (method) {
    case "log":
    case "info":
      return "info";
    case "warn":
      return "warning";
    case "error":
      return "error";
    case "debug":
      return "debug";
    case "trace":
      return "trace";
  }
}

function isErrorLike(value: unknown): value is Error {
  return value instanceof Error;
}

/**
 * Converts console arguments into a bounded structured log entry while
 * preserving the original values for the SDK's serializer/redactor.
 */
export function consoleArgsToLog(
  method: ConsoleMethod,
  args: readonly unknown[],
  redactor: Redactor,
): LogEntryInput {
  const level = consoleMethodToLevel(method);
  const first = args[0];
  let message: string;
  let stack: string | undefined;
  let structured: unknown[];

  if (typeof first === "string") {
    message = first;
    structured = args.slice(1);
    const errorArg = structured.find(isErrorLike);
    if (errorArg && typeof errorArg.stack === "string") {
      stack = errorArg.stack;
    }
  } else if (isErrorLike(first)) {
    message = `${first.name || "Error"}: ${first.message}`;
    stack = typeof first.stack === "string" ? first.stack : undefined;
    structured = args.slice(1);
  } else if (args.length === 0) {
    message = `(empty console.${method} message)`;
    structured = [];
  } else {
    const serialized = safeSerialize(first, {
      redactor,
      maxStringChars: 240,
      maxArrayItems: 12,
      maxObjectKeys: 12,
      maxBytes: 2048,
    });
    let rendered: string;
    try {
      rendered = typeof serialized === "string" ? serialized : JSON.stringify(serialized);
    } catch {
      rendered = "[Unserializable console value]";
    }
    message = truncateChars(redactor.redactString(rendered), 300);
    structured = [...args];
    const errorArg = args.find(isErrorLike);
    if (errorArg && typeof errorArg.stack === "string") {
      stack = errorArg.stack;
    }
  }

  if (level === "error" && !stack) {
    try {
      stack = new Error(message).stack;
    } catch {
      stack = undefined;
    }
  }

  const entry: LogEntryInput = {
    level,
    message,
    source: `console.${method}`,
  };
  if (structured.length > 0) {
    entry.args = structured;
  }
  if (stack) {
    entry.stack = stack;
  }
  return entry;
}

export function normalizeConsoleCaptureConfig(option: boolean | ConsoleCaptureConfig | undefined): {
  enabled: boolean;
  levels: Set<ConsoleMethod>;
} {
  if (option === undefined || option === false) {
    return { enabled: false, levels: new Set() };
  }
  if (option === true) {
    return { enabled: true, levels: new Set(CONSOLE_METHODS) };
  }
  if (option.enabled === false) {
    return { enabled: false, levels: new Set() };
  }
  const requested = option.levels?.filter((level): level is ConsoleMethod =>
    (CONSOLE_METHODS as readonly string[]).includes(level),
  );
  return {
    enabled: true,
    levels: new Set(requested && requested.length > 0 ? requested : CONSOLE_METHODS),
  };
}
