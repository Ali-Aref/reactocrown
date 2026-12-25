import {
  createRedactor,
  isDefaultSensitiveKey,
  safeSerialize,
  type ExtensionActionOutcome,
  type ExtensionActionRequest,
  type ExtensionContext,
  type ExtensionRedactionPolicy,
  type ReactoCrownExtension,
  type RedactionConfig,
} from "@reactocrown/core";
import {
  MAX_STATE_ALLOWED_PATHS,
  MAX_STATE_CHANGES,
  MAX_STATE_PATH_CHARS,
  MAX_STATE_STRING_CHARS,
  type JsonValue,
  type StateSnapshotPayload,
} from "@reactocrown/protocol";
import {
  computeStateChanges,
  formatStatePath,
  isValidAllowedPathPattern,
  isValidSensitivePathPattern,
  jsonValuesEqual,
  maskSensitivePaths,
  parseStatePath,
  pathMatchesPattern,
  readValueAtSegments,
  setRawValueAtSegments,
  type PathPattern,
} from "./paths";

const STORE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_STORE_NAME_CHARS = 64;
const MAX_EDIT_TEXT_CHARS = 1024;
const MAX_SNAPSHOT_BYTES_FLOOR = 1024;
const MAX_SNAPSHOT_BYTES_CEILING = 24 * 1024;
const DEFAULT_SNAPSHOT_BYTES = 16 * 1024;
const MAX_DIFF_CHANGES = 24;
const MAX_UPDATE_JSON_BYTES = 20 * 1024;
const TRUNCATION_MARKER_CHARS = Array.from("…[truncated]").length;

export interface ZustandStoreLike<S = unknown> {
  getState: () => S;
  subscribe: (listener: (state: S, previousState: S) => void) => () => void;
}

export interface ZustandEditValidationContext {
  storeId: string;
  path: string;
  value: JsonValue;
  snapshot: JsonValue;
}

export interface ZustandStoreEdits {
  /** Edits are disabled unless this is explicitly true. */
  enabled?: boolean;
  /** Escaped dot-path allowlist; `*` matches one path segment. */
  allowedPaths: string[];
  validate?: (context: ZustandEditValidationContext) => string | null | undefined;
}

export interface ZustandStoreConfig {
  storeId: string;
  name?: string;
  store: ZustandStoreLike;
  /** Escaped dot-paths masked before leaving the application. */
  sensitivePaths?: string[];
  edits?: ZustandStoreEdits;
  maxSnapshotBytes?: number;
  maxChangesPerUpdate?: number;
}

export interface ZustandStateExtensionConfig {
  /** Defaults to "zustand-state". */
  name?: string;
  stores: ZustandStoreConfig[];
  /** Client-side redaction rules applied in addition to core defaults. */
  redaction?: RedactionConfig;
}

interface StoreRuntime {
  config: ZustandStoreConfig;
  storeId: string;
  name: string;
  allowedPatterns: string[];
  allowedPathPatterns: PathPattern[];
  sensitivePathPatterns: PathPattern[];
  editsEnabled: boolean;
  maxSnapshotBytes: number;
  maxChanges: number;
  revision: number;
  lastPublished: JsonValue | null;
  pendingFlush: boolean;
  scheduled: boolean;
  unsubscribe: (() => void) | null;
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function clampInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? "").length;
}

function parsePatternList(
  values: readonly string[] | undefined,
  context: string,
  maxCount: number,
  validator: (pattern: string) => boolean,
): { raw: string[]; parsed: PathPattern[] } {
  const raw: string[] = [];
  const parsed: PathPattern[] = [];
  for (const candidate of values ?? []) {
    if (typeof candidate !== "string" || !validator(candidate)) {
      throw new Error(`${context} contains an invalid state path.`);
    }
    if (raw.includes(candidate)) {
      continue;
    }
    const segments = parseStatePath(candidate);
    if (!segments || segments.length === 0) {
      throw new Error(`${context} contains an invalid state path.`);
    }
    if (raw.length >= maxCount) {
      throw new Error(`${context} exceeds ${maxCount} paths.`);
    }
    raw.push(candidate);
    parsed.push(segments);
  }
  return { raw, parsed };
}

function validateStoreConfigs(config: ZustandStateExtensionConfig): {
  name: string;
  stores: StoreRuntime[];
  redactor: ReturnType<typeof createRedactor>;
} {
  const name =
    typeof config.name === "string" && config.name.trim().length > 0
      ? config.name.trim()
      : "zustand-state";
  if (name.length > 64 || hasControlCharacter(name)) {
    throw new Error("A Zustand extension name must be 1–64 printable characters.");
  }
  if (!Array.isArray(config.stores)) {
    throw new Error("A Zustand extension requires a list of stores.");
  }
  const redactor = createRedactor({
    fields: config.redaction?.fields,
    headers: config.redaction?.headers,
    queryParams: config.redaction?.queryParams,
    secrets: config.redaction?.secrets,
    builtInDefaults: config.redaction?.builtInDefaults === true,
  });
  const seenIds = new Set<string>();
  const stores: StoreRuntime[] = [];
  for (const storeConfig of config.stores) {
    if (!storeConfig || !STORE_ID_PATTERN.test(storeConfig.storeId)) {
      throw new Error("Every Zustand store requires a valid storeId (1–64 id characters).");
    }
    if (seenIds.has(storeConfig.storeId)) {
      throw new Error(`Duplicate Zustand storeId "${storeConfig.storeId}".`);
    }
    seenIds.add(storeConfig.storeId);
    if (
      !storeConfig.store ||
      typeof storeConfig.store.getState !== "function" ||
      typeof storeConfig.store.subscribe !== "function"
    ) {
      throw new Error(`Zustand store "${storeConfig.storeId}" must expose getState and subscribe.`);
    }
    const displayName = (storeConfig.name ?? storeConfig.storeId).trim();
    if (
      displayName.length === 0 ||
      displayName.length > MAX_STORE_NAME_CHARS ||
      hasControlCharacter(displayName)
    ) {
      throw new Error(`Zustand store "${storeConfig.storeId}" has an invalid display name.`);
    }
    const sensitive = parsePatternList(
      storeConfig.sensitivePaths,
      `Store "${storeConfig.storeId}" sensitivePaths`,
      32,
      isValidSensitivePathPattern,
    );
    const allowed = parsePatternList(
      storeConfig.edits?.allowedPaths,
      `Store "${storeConfig.storeId}" edits.allowedPaths`,
      MAX_STATE_ALLOWED_PATHS,
      isValidAllowedPathPattern,
    );
    const editsRequested = storeConfig.edits?.enabled === true;
    if (editsRequested && allowed.raw.length === 0) {
      throw new Error(
        `Store "${storeConfig.storeId}" enables edits without an allowedPaths allowlist.`,
      );
    }
    if (editsRequested && !hasStoreSetState(storeConfig.store)) {
      throw new Error(`Store "${storeConfig.storeId}" enables edits without setState.`);
    }
    const editsEnabled = editsRequested && allowed.raw.length > 0;
    stores.push({
      config: storeConfig,
      storeId: storeConfig.storeId,
      name: displayName,
      allowedPatterns: allowed.raw,
      allowedPathPatterns: allowed.parsed,
      sensitivePathPatterns: sensitive.parsed,
      editsEnabled,
      maxSnapshotBytes: clampInteger(
        storeConfig.maxSnapshotBytes,
        DEFAULT_SNAPSHOT_BYTES,
        MAX_SNAPSHOT_BYTES_FLOOR,
        MAX_SNAPSHOT_BYTES_CEILING,
      ),
      maxChanges: clampInteger(
        storeConfig.maxChangesPerUpdate,
        MAX_DIFF_CHANGES,
        1,
        Math.min(MAX_STATE_CHANGES, MAX_DIFF_CHANGES),
      ),
      revision: 0,
      lastPublished: null,
      pendingFlush: false,
      scheduled: false,
      unsubscribe: null,
    });
  }
  return { name, stores, redactor };
}

function hasStoreSetState(store: ZustandStoreLike): boolean {
  return typeof (store as unknown as { setState?: unknown }).setState === "function";
}

function callStoreSetState(store: ZustandStoreLike, nextState: unknown): boolean {
  const setState = (store as unknown as { setState?: unknown }).setState;
  if (typeof setState !== "function") {
    return false;
  }
  (setState as (partial: unknown, replace?: boolean) => void).call(store, nextState, true);
  return true;
}

function isPrimitiveJson(value: unknown): value is JsonValue {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function matchesAnyPattern(segments: readonly string[], patterns: readonly PathPattern[]): boolean {
  return patterns.some((pattern) => pathMatchesPattern(segments, pattern));
}

/**
 * Creates the first-party Zustand state extension. Register it with
 * `client.use(createZustandStateExtension({...}))`; the returned teardown
 * function unsubscribes every store and stops publishing (Fast Refresh safe).
 */
export function createZustandStateExtension(
  config: ZustandStateExtensionConfig,
): ReactoCrownExtension {
  const validated = validateStoreConfigs(config);
  const applyRedactionPolicy = (policy: ExtensionRedactionPolicy): void => {
    validated.redactor.configure({
      fields: [...(config.redaction?.fields ?? []), ...policy.fields],
      headers: [...(config.redaction?.headers ?? []), ...policy.headers],
      queryParams: [...(config.redaction?.queryParams ?? []), ...policy.queryParams],
      secrets: config.redaction?.secrets,
      builtInDefaults: config.redaction?.builtInDefaults === true || policy.builtInDefaults,
    });
  };
  let disposed = false;
  let contextRef: ExtensionContext | null = null;
  let unsubscribeRedaction: (() => void) | null = null;

  const captureSnapshot = (runtime: StoreRuntime): { value: JsonValue; truncated: boolean } => {
    const raw = runtime.config.store.getState();
    const serialized = safeSerialize(raw, {
      redactor: validated.redactor,
      maxDepth: 6,
      maxStringChars: Math.max(16, MAX_STATE_STRING_CHARS - TRUNCATION_MARKER_CHARS),
      maxArrayItems: 49,
      maxObjectKeys: 49,
      maxBytes: runtime.maxSnapshotBytes,
    });
    const truncated = typeof serialized === "string" && serialized.startsWith("[Object truncated");
    if (truncated) {
      return { value: serialized, truncated: true };
    }
    return {
      value: maskSensitivePaths(serialized, runtime.sensitivePathPatterns),
      truncated: false,
    };
  };

  const publishSnapshot = (
    runtime: StoreRuntime,
    context: ExtensionContext,
    captured?: { value: JsonValue; truncated: boolean },
  ): void => {
    if (disposed) {
      return;
    }
    const snapshot = captured ?? captureSnapshot(runtime);
    runtime.pendingFlush = false;
    runtime.revision += 1;
    runtime.lastPublished = snapshot.value;
    const payload: StateSnapshotPayload = {
      storeId: runtime.storeId,
      name: runtime.name,
      revision: runtime.revision,
      snapshot: snapshot.value,
      editable: runtime.editsEnabled,
      ...(runtime.editsEnabled ? { allowedPaths: runtime.allowedPatterns } : {}),
      truncated: snapshot.truncated,
    };
    context.publish({ type: "state.snapshot", payload });
  };

  const publishChangeNow = (runtime: StoreRuntime, context: ExtensionContext): void => {
    runtime.pendingFlush = false;
    if (disposed || runtime.lastPublished === null) {
      return;
    }
    const captured = captureSnapshot(runtime);
    if (jsonValuesEqual(runtime.lastPublished, captured.value)) {
      return;
    }
    const changes = captured.truncated
      ? null
      : computeStateChanges(runtime.lastPublished, captured.value, {
          maxChanges: runtime.maxChanges,
          maxValueBytes: Math.max(
            256,
            Math.min(4096, runtime.maxSnapshotBytes - TRUNCATION_MARKER_CHARS),
          ),
          maxDepth: 6,
        });
    if (changes === null || (changes.length > 0 && byteLength(changes) > MAX_UPDATE_JSON_BYTES)) {
      publishSnapshot(runtime, context, captured);
      return;
    }
    if (changes.length === 0) {
      return;
    }
    runtime.revision += 1;
    runtime.lastPublished = captured.value;
    context.publish({
      type: "state.update",
      payload: {
        storeId: runtime.storeId,
        revision: runtime.revision,
        changes,
      },
    });
  };

  const scheduleFlush = (runtime: StoreRuntime, context: ExtensionContext): void => {
    if (disposed) {
      return;
    }
    runtime.pendingFlush = true;
    if (runtime.scheduled) {
      return;
    }
    runtime.scheduled = true;
    void Promise.resolve().then(() => {
      runtime.scheduled = false;
      if (disposed || !runtime.pendingFlush) {
        return;
      }
      publishChangeNow(runtime, context);
    });
  };

  const teardown = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    unsubscribeRedaction?.();
    unsubscribeRedaction = null;
    for (const runtime of validated.stores) {
      if (runtime.unsubscribe) {
        try {
          runtime.unsubscribe();
        } catch {
          // Teardown must continue for the remaining stores.
        }
        runtime.unsubscribe = null;
      }
      runtime.pendingFlush = false;
      runtime.scheduled = false;
    }
  };

  const handleEdit = (
    payload: Extract<ExtensionActionRequest, { type: "state.edit" }>["payload"],
    context: ExtensionContext,
  ): ExtensionActionOutcome => {
    if (disposed) {
      return { ok: false, error: "State inspection has been disposed." };
    }
    const runtime = validated.stores.find((item) => item.storeId === payload.storeId);
    if (!runtime) {
      return { ok: false, error: "State store was not found." };
    }
    if (!runtime.editsEnabled) {
      return { ok: false, error: "State edits are disabled for this store." };
    }
    const segments = parseStatePath(payload.path);
    if (!segments || segments.length === 0) {
      return { ok: false, error: "State path is invalid." };
    }
    if (!matchesAnyPattern(segments, runtime.allowedPathPatterns)) {
      return { ok: false, error: "This state path is not editable." };
    }
    if (
      matchesAnyPattern(segments, runtime.sensitivePathPatterns) ||
      segments.some(
        (segment) => validated.redactor.isSensitiveKey(segment) || isDefaultSensitiveKey(segment),
      )
    ) {
      return { ok: false, error: "Sensitive state paths cannot be edited." };
    }
    if (payload.expectedRevision !== undefined) {
      if (
        !Number.isSafeInteger(payload.expectedRevision) ||
        payload.expectedRevision !== runtime.revision
      ) {
        return {
          ok: false,
          error: "State changed since it was loaded; refresh and try again.",
        };
      }
    }
    if (!isPrimitiveJson(payload.value)) {
      return { ok: false, error: "State edit value must be a JSON primitive." };
    }
    if (
      typeof payload.value === "string" &&
      Array.from(payload.value).length > MAX_EDIT_TEXT_CHARS
    ) {
      return { ok: false, error: "State edit value is too long." };
    }
    const rawState = runtime.config.store.getState();
    const existing = readValueAtSegments(rawState, segments);
    if (!existing.found) {
      return { ok: false, error: "This state path no longer exists." };
    }
    const existingValue = existing.value;
    const typeMatches =
      existingValue === null
        ? payload.value === null
        : typeof existingValue === "string"
          ? typeof payload.value === "string"
          : typeof existingValue === "number"
            ? typeof payload.value === "number" && Number.isFinite(payload.value)
            : typeof existingValue === "boolean"
              ? typeof payload.value === "boolean"
              : false;
    if (!typeMatches) {
      return { ok: false, error: "Value type does not match the current value." };
    }
    const canonicalPath = formatStatePath(segments);
    if (!canonicalPath) {
      return { ok: false, error: "State path is invalid." };
    }
    const validator = runtime.config.edits?.validate;
    if (validator) {
      try {
        const rejection = validator({
          storeId: runtime.storeId,
          path: canonicalPath,
          value: payload.value,
          snapshot: captureSnapshot(runtime).value,
        });
        if (typeof rejection === "string" && rejection.trim().length > 0) {
          return { ok: false, error: rejection.trim().slice(0, 200) };
        }
      } catch {
        return { ok: false, error: "State edit validation failed." };
      }
    }
    const nextState = setRawValueAtSegments(rawState, segments, payload.value);
    if (nextState === null) {
      return { ok: false, error: "This state path cannot be edited safely." };
    }
    if (!hasStoreSetState(runtime.config.store)) {
      return { ok: false, error: "This state store does not support edits." };
    }
    try {
      if (!callStoreSetState(runtime.config.store, nextState)) {
        return { ok: false, error: "This state store does not support edits." };
      }
    } catch {
      return { ok: false, error: "The application store rejected the edit." };
    }
    publishChangeNow(runtime, context);
    return { ok: true, revision: runtime.revision };
  };

  const handleAction = (
    action: ExtensionActionRequest,
    context: ExtensionContext,
  ): ExtensionActionOutcome => {
    if (action.type === "state.resync") {
      if (disposed) {
        return { ok: false, error: "State inspection has been disposed." };
      }
      const targets =
        action.payload.storeId === undefined
          ? validated.stores
          : validated.stores.filter((item) => item.storeId === action.payload.storeId);
      if (targets.length === 0) {
        return { ok: false, error: "State store was not found." };
      }
      for (const runtime of targets) {
        publishSnapshot(runtime, context);
      }
      return { ok: true };
    }
    if (action.type === "state.edit") {
      return handleEdit(action.payload, context);
    }
    return { ok: false, error: "Unsupported state action." };
  };

  return {
    name: validated.name,
    capabilities: ["state"],
    actions: ["state.edit", "state.resync"],
    start(context) {
      if (disposed) {
        return () => undefined;
      }
      contextRef = context;
      if (typeof context.redaction === "function") {
        applyRedactionPolicy(context.redaction());
      }
      unsubscribeRedaction?.();
      unsubscribeRedaction =
        typeof context.onRedactionChange === "function"
          ? context.onRedactionChange(applyRedactionPolicy)
          : null;
      for (const runtime of validated.stores) {
        runtime.unsubscribe = runtime.config.store.subscribe(() => {
          scheduleFlush(runtime, context);
        });
        publishSnapshot(runtime, context);
      }
      return () => {
        teardown();
      };
    },
    stop() {
      teardown();
    },
    onConnect(context) {
      if (disposed) {
        return;
      }
      contextRef = context;
      if (typeof context.redaction === "function") {
        applyRedactionPolicy(context.redaction());
      }
      for (const runtime of validated.stores) {
        publishSnapshot(runtime, context);
      }
    },
    handleAction(action, context) {
      return handleAction(action, contextRef ?? context);
    },
  };
}

export {
  computeStateChanges,
  formatStatePath,
  isPlainObject,
  isStatePathAllowed,
  isSensitivePath,
  maskSensitivePaths,
  parseStatePath,
  pathMatchesPattern,
  readValueAtSegments,
  setRawValueAtSegments,
} from "./paths";
export type { StateDiffOptions } from "./paths";
export type {
  ExtensionActionOutcome,
  ExtensionActionRequest,
  ExtensionContext,
  ReactoCrownExtension,
} from "@reactocrown/core";
export { MAX_STATE_PATH_CHARS };
