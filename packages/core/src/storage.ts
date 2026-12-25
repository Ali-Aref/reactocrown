import {
  MAX_JSON_DEPTH,
  MAX_STORAGE_ALLOWED_KEYS,
  MAX_STORAGE_ERROR_CHARS,
  MAX_STORAGE_KEY_CHARS,
  MAX_STORAGE_KEY_OFFSET,
  MAX_STORAGE_PAGE_LIMIT,
  MAX_STORAGE_PREVIEW_CHARS,
  MAX_STORAGE_PROVIDER_NAME_CHARS,
  MAX_STORAGE_SEARCH_CHARS,
  MAX_STORAGE_VALUE_ITEMS,
  MAX_STORAGE_VALUE_STRING_CHARS,
  MAX_STORAGE_WRITE_STRING_CHARS,
  STORAGE_ADAPTERS,
  STORAGE_OPERATIONS,
  STORAGE_SUPPORTED_TYPES,
  STORAGE_UNSUPPORTED_REASONS,
  STORAGE_VALUE_TYPES,
  STORAGE_WRITABLE_TYPES,
  utf8ByteLength,
  type JsonValue,
  type StorageAdapter,
  type StorageKeyRow,
  type StorageListPage,
  type StorageOperation,
  type StorageProviderPayload,
  type StorageSupportedType,
  type StorageUnsupportedReason,
  type StorageValueDetail,
  type StorageValueType,
  type StorageWritableType,
} from "@reactocrown/protocol";
import {
  type ExtensionActionOutcome,
  type ExtensionActionRequest,
  type ExtensionContext,
  type ExtensionRedactionPolicy,
  type ReactoCrownExtension,
  type RedactionConfig,
} from "./types";
import { createRedactor, isDefaultSensitiveKey, type Redactor } from "./redaction";

const PROVIDER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_KEYS_SCANNED_FLOOR = 100;
const MAX_KEYS_SCANNED_CEILING = 5000;
const DEFAULT_KEYS_SCANNED = 2000;
const MAX_VALUE_BYTES_FLOOR = 1024;
const MAX_VALUE_BYTES_CEILING = 48 * 1024;
const DEFAULT_VALUE_BYTES = 32 * 1024;
const LIST_READ_BYTES = 1024;
const PREVIEW_CHARS_FLOOR = 32;
const DEFAULT_PREVIEW_CHARS = 160;
const DEFAULT_PAGE_LIMIT = 25;
const MAX_WRITE_BYTES = 16 * 1024;
const REDACTED_TEXT = "[redacted]";

export interface StorageAdapterEntry {
  type: StorageValueType;
  value: JsonValue;
  sizeBytes: number;
  truncated?: boolean;
  unsupportedReason?: StorageUnsupportedReason;
}

export interface StorageReadOptions {
  /** Bound on the value payload the adapter may return (UTF-8 bytes). */
  maxBytes: number;
}

export interface StorageProviderMutations {
  /** Mutations stay disabled unless this is explicitly true. */
  enabled?: boolean;
  /** Exact keys that may be added, edited or deleted. */
  allowedKeys?: string[];
  /** Types that may be written on add/edit. */
  allowedValueTypes?: StorageWritableType[];
  allowAdd?: boolean;
  allowEdit?: boolean;
  allowDelete?: boolean;
  allowClear?: boolean;
}

export interface StorageProviderSensitivity {
  /** Extra key names (case-insensitive) whose values must stay masked. */
  sensitiveKeys?: string[];
}

export interface StorageProviderAdapter {
  providerId: string;
  name: string;
  adapter: StorageAdapter;
  /** Data types this storage library can read. */
  readableTypes: StorageSupportedType[];
  /** Data types this storage library can write. */
  writableTypes: StorageWritableType[];
  sensitivity?: StorageProviderSensitivity;
  mutations?: StorageProviderMutations;
  /** Lists key names only; values are fetched separately and lazily. */
  listKeys(): string[] | Promise<string[]>;
  readEntry(
    key: string,
    options: StorageReadOptions,
  ): StorageAdapterEntry | null | Promise<StorageAdapterEntry | null>;
  writeEntry?(key: string, type: StorageWritableType, value: JsonValue): void | Promise<void>;
  deleteEntry?(key: string): void | Promise<void>;
  clearEntries?(): void | Promise<void>;
}

export interface StorageExtensionConfig {
  /** Defaults to "storage-inspector". */
  name?: string;
  providers: StorageProviderAdapter[];
  redaction?: RedactionConfig;
  /** Maximum key names scanned per listing (default 2000, ceiling 5000). */
  maxKeysScanned?: number;
  /** Maximum value bytes returned by get (default 32 KiB, ceiling 48 KiB). */
  maxValueBytes?: number;
  /** Preview characters in list/detail rows (default 160, ceiling 192). */
  previewChars?: number;
}

interface ResolvedProvider {
  adapter: StorageProviderAdapter;
  providerId: string;
  name: string;
  adapterKind: StorageAdapter;
  readableTypes: StorageSupportedType[];
  writableTypes: StorageWritableType[];
  payload: StorageProviderPayload;
  allowedKeys: Set<string>;
  allowedValueTypes: Set<StorageWritableType>;
  allowAdd: boolean;
  allowEdit: boolean;
  allowDelete: boolean;
  allowClear: boolean;
  mutationsEnabled: boolean;
  sensitiveKeys: string[];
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

function isSingleLine(value: string): boolean {
  return !hasControlCharacter(value);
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

function isSupportedReadType(value: unknown): value is StorageSupportedType {
  return (
    typeof value === "string" && (STORAGE_SUPPORTED_TYPES as readonly string[]).includes(value)
  );
}

function isWritableType(value: unknown): value is StorageWritableType {
  return typeof value === "string" && (STORAGE_WRITABLE_TYPES as readonly string[]).includes(value);
}

function isValueType(value: unknown): value is StorageValueType {
  return typeof value === "string" && (STORAGE_VALUE_TYPES as readonly string[]).includes(value);
}

function isUnsupportedReason(value: unknown): value is StorageUnsupportedReason {
  return (
    typeof value === "string" && (STORAGE_UNSUPPORTED_REASONS as readonly string[]).includes(value)
  );
}

function isAdapterKind(value: unknown): value is StorageAdapter {
  return typeof value === "string" && (STORAGE_ADAPTERS as readonly string[]).includes(value);
}

function isValidKeyName(value: string): boolean {
  const count = Array.from(value).length;
  return count >= 1 && count <= MAX_STORAGE_KEY_CHARS && !hasControlCharacter(value);
}

function keySegments(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
}

function isSensitiveStorageKey(
  redactor: Redactor,
  extraKeys: readonly string[],
  key: string,
): boolean {
  if (redactor.isSensitiveKey(key)) {
    return true;
  }
  const lower = key.toLowerCase();
  if (extraKeys.some((candidate) => lower.includes(candidate))) {
    return true;
  }
  const segments = keySegments(key);
  if (segments.some((segment) => redactor.isSensitiveKey(segment))) {
    return true;
  }
  return segments.join("") !== "" && redactor.isSensitiveKey(segments.join(""));
}

/** Mutation guard keeps built-in sensitive-key protection even in reveal mode. */
function isSensitiveStorageKeyGuard(
  redactor: Redactor,
  extraKeys: readonly string[],
  key: string,
): boolean {
  if (isSensitiveStorageKey(redactor, extraKeys, key)) {
    return true;
  }
  const segments = keySegments(key);
  if (segments.some((segment) => isDefaultSensitiveKey(segment))) {
    return true;
  }
  return segments.join("") !== "" && isDefaultSensitiveKey(segments.join(""));
}

function boundedChars(value: string, maxChars: number, marker = "…[truncated]"): string {
  const limit = Math.max(1, Math.floor(maxChars));
  const chars = Array.from(value);
  if (chars.length <= limit) {
    return value;
  }
  const markerChars = Array.from(marker);
  const kept =
    markerChars.length >= limit
      ? markerChars.slice(0, limit)
      : [...chars.slice(0, limit - markerChars.length), ...markerChars];
  return kept.join("");
}

function sanitizeStorageText(redactor: Redactor, value: string, maxChars: number): string {
  return boundedChars(redactor.redactString(value), maxChars);
}

function sanitizePreviewText(value: string, maxChars: number): string {
  const singleLine = Array.from(value, (char) => (hasControlCharacter(char) ? " " : char)).join("");
  return boundedChars(singleLine, Math.max(1, maxChars));
}

function redactJsonRecord(value: unknown, redactor: Redactor, depth: number): JsonValue {
  if (depth > MAX_JSON_DEPTH) {
    return "[MaxDepth]";
  }
  if (value === null || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "string") {
    return sanitizeStorageText(redactor, value, MAX_STORAGE_WRITE_STRING_CHARS);
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_STORAGE_VALUE_ITEMS)
      .map((item) => redactJsonRecord(item, redactor, depth + 1));
    if (value.length > MAX_STORAGE_VALUE_ITEMS) {
      items.push(`[+${value.length - MAX_STORAGE_VALUE_ITEMS} items]`);
    }
    return items;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    let entries: Array<[string, unknown]>;
    let total: number;
    try {
      entries = Object.entries(record);
      total = entries.length;
    } catch {
      return "[Unserializable]";
    }
    const result: Record<string, JsonValue> = {};
    for (const [key, item] of entries.slice(0, MAX_STORAGE_VALUE_ITEMS)) {
      const safeKey = sanitizeStorageText(redactor, key, 128);
      if (redactor.isSensitiveKey(key)) {
        result[safeKey] = REDACTED_TEXT;
        continue;
      }
      result[safeKey] = redactJsonRecord(item, redactor, depth + 1);
    }
    if (total > MAX_STORAGE_VALUE_ITEMS) {
      result["…"] = `[+${total - MAX_STORAGE_VALUE_ITEMS} keys]`;
    }
    return result;
  }
  return "[Unserializable]";
}

function looksLikeJsonContainer(value: string): boolean {
  const trimmed = value.trim();
  return (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  );
}

/** Redacts a storage string, including JSON-encoded containers without breaking valid JSON. */
function sanitizeStorageStringValue(
  raw: string,
  redactor: Redactor,
  maxStringChars: number,
): { value: string; redactedJson: boolean } {
  const whole = redactor.redactString(raw);
  if (
    raw.length <= Math.max(MAX_STORAGE_VALUE_STRING_CHARS * 2, 256) &&
    looksLikeJsonContainer(raw)
  ) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === "object") {
        const redacted = redactJsonRecord(parsed, redactor, 1);
        const serialized = JSON.stringify(redacted);
        if (typeof serialized === "string") {
          return { value: boundedChars(serialized, maxStringChars), redactedJson: true };
        }
      }
    } catch {
      // Not valid JSON; fall back to literal string redaction.
    }
  }
  return { value: boundedChars(whole, maxStringChars), redactedJson: false };
}

function sanitizeStoredValue(
  raw: JsonValue,
  valueType: StorageValueType,
  redactor: Redactor,
  maxBytes: number,
): { value: JsonValue; previewSource: string; truncated: boolean } {
  if (valueType === "string") {
    const rawString = typeof raw === "string" ? raw : String(raw);
    const maxChars = Math.min(MAX_STORAGE_VALUE_STRING_CHARS, Math.max(1, maxBytes));
    const { value } = sanitizeStorageStringValue(rawString, redactor, maxChars);
    const rawChars = Array.from(rawString).length;
    const truncated = rawChars > maxChars || utf8ByteLength(value) > maxBytes;
    const bounded = truncated ? boundedChars(value, Math.min(maxChars, maxBytes)) : value;
    return { value: bounded, previewSource: bounded, truncated };
  }
  if (valueType === "number") {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return { value: raw, previewSource: String(raw), truncated: false };
    }
    return { value: REDACTED_TEXT, previewSource: REDACTED_TEXT, truncated: false };
  }
  if (valueType === "boolean") {
    if (typeof raw === "boolean") {
      return { value: raw, previewSource: raw ? "true" : "false", truncated: false };
    }
    return { value: REDACTED_TEXT, previewSource: REDACTED_TEXT, truncated: false };
  }
  if (valueType === "buffer") {
    const encoded = typeof raw === "string" ? raw : "";
    const truncated = Array.from(encoded).length > maxBytes;
    return {
      value: truncated ? boundedChars(encoded, maxBytes) : encoded,
      previewSource: REDACTED_TEXT,
      truncated,
    };
  }
  const fallback =
    typeof raw === "string" ? raw : raw === null ? "null" : (JSON.stringify(raw) ?? "null");
  return {
    value: sanitizeStorageText(redactor, fallback, 128),
    previewSource: REDACTED_TEXT,
    truncated: false,
  };
}

function isJsonSource(value: JsonValue): JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(isJsonSource);
  }
  const result: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = isJsonSource(item);
  }
  return result;
}

function clampSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1_000_000_000, Math.max(0, Math.floor(value)));
}

function parseProviderConfig(
  config: StorageExtensionConfig,
  redactor: Redactor,
): ResolvedProvider[] {
  if (!Array.isArray(config.providers) || config.providers.length === 0) {
    throw new Error("A storage extension requires at least one registered provider.");
  }
  const seenProviderIds = new Set<string>();
  const resolved: ResolvedProvider[] = [];
  for (const provider of config.providers) {
    if (!provider || !PROVIDER_ID_PATTERN.test(provider.providerId)) {
      throw new Error("Every storage provider requires a valid providerId (1–64 id characters).");
    }
    if (seenProviderIds.has(provider.providerId)) {
      throw new Error(`Duplicate storage providerId "${provider.providerId}".`);
    }
    seenProviderIds.add(provider.providerId);
    const name = typeof provider.name === "string" ? provider.name.trim() : "";
    if (
      name.length === 0 ||
      Array.from(name).length > MAX_STORAGE_PROVIDER_NAME_CHARS ||
      !isSingleLine(name)
    ) {
      throw new Error(`Storage provider "${provider.providerId}" has an invalid display name.`);
    }
    if (!isAdapterKind(provider.adapter)) {
      throw new Error(`Storage provider "${provider.providerId}" has an invalid adapter.`);
    }
    if (
      !Array.isArray(provider.readableTypes) ||
      provider.readableTypes.length === 0 ||
      provider.readableTypes.some((type) => !isSupportedReadType(type)) ||
      new Set(provider.readableTypes).size !== provider.readableTypes.length
    ) {
      throw new Error(
        `Storage provider "${provider.providerId}" must declare unique readable data types.`,
      );
    }
    if (
      !Array.isArray(provider.writableTypes) ||
      provider.writableTypes.some((type) => !isWritableType(type)) ||
      new Set(provider.writableTypes).size !== provider.writableTypes.length
    ) {
      throw new Error(
        `Storage provider "${provider.providerId}" must declare unique writable data types.`,
      );
    }
    if (typeof provider.listKeys !== "function" || typeof provider.readEntry !== "function") {
      throw new Error(
        `Storage provider "${provider.providerId}" must expose listKeys and readEntry.`,
      );
    }
    const rawMutations = provider.mutations;
    const mutationsRequested = rawMutations?.enabled === true;
    const allowAdd = mutationsRequested && rawMutations?.allowAdd === true;
    const allowEdit = mutationsRequested && rawMutations?.allowEdit === true;
    const allowDelete = mutationsRequested && rawMutations?.allowDelete === true;
    const allowClear = mutationsRequested && rawMutations?.allowClear === true;
    const anyMutation = allowAdd || allowEdit || allowDelete || allowClear;
    if (mutationsRequested && !anyMutation) {
      throw new Error(
        `Storage provider "${provider.providerId}" enables mutations without any allowed operation.`,
      );
    }
    const allowedKeysRaw: string[] = [];
    if (mutationsRequested && Array.isArray(rawMutations?.allowedKeys)) {
      for (const key of rawMutations.allowedKeys) {
        if (typeof key !== "string" || !isValidKeyName(key)) {
          throw new Error(
            `Storage provider "${provider.providerId}" has an invalid allowed storage key.`,
          );
        }
        if (allowedKeysRaw.includes(key)) {
          continue;
        }
        if (allowedKeysRaw.length >= MAX_STORAGE_ALLOWED_KEYS) {
          throw new Error(
            `Storage provider "${provider.providerId}" exceeds ${MAX_STORAGE_ALLOWED_KEYS} allowed keys.`,
          );
        }
        allowedKeysRaw.push(key);
      }
    }
    const allowedTypesRaw: StorageWritableType[] = [];
    if (mutationsRequested && Array.isArray(rawMutations?.allowedValueTypes)) {
      for (const type of rawMutations.allowedValueTypes) {
        if (!isWritableType(type) || !provider.writableTypes.includes(type)) {
          throw new Error(
            `Storage provider "${provider.providerId}" has an invalid allowed value type.`,
          );
        }
        if (!allowedTypesRaw.includes(type)) {
          allowedTypesRaw.push(type);
        }
      }
    }
    const keyMutations = allowAdd || allowEdit || allowDelete;
    if ((keyMutations || allowAdd || allowEdit) && mutationsRequested) {
      if (keyMutations && allowedKeysRaw.length === 0) {
        throw new Error(
          `Storage provider "${provider.providerId}" enables key mutations without allowedKeys.`,
        );
      }
      if ((allowAdd || allowEdit) && allowedTypesRaw.length === 0) {
        throw new Error(
          `Storage provider "${provider.providerId}" enables writes without allowedValueTypes.`,
        );
      }
    }
    if (
      mutationsRequested &&
      (allowAdd || allowEdit) &&
      typeof provider.writeEntry !== "function"
    ) {
      throw new Error(
        `Storage provider "${provider.providerId}" enables writes without writeEntry.`,
      );
    }
    if (mutationsRequested && allowDelete && typeof provider.deleteEntry !== "function") {
      throw new Error(
        `Storage provider "${provider.providerId}" enables deletes without deleteEntry.`,
      );
    }
    if (mutationsRequested && allowClear && typeof provider.clearEntries !== "function") {
      throw new Error(
        `Storage provider "${provider.providerId}" enables clear without clearEntries.`,
      );
    }
    const sensitiveKeys: string[] = [];
    for (const candidate of provider.sensitivity?.sensitiveKeys ?? []) {
      if (typeof candidate !== "string" || candidate.trim().length === 0) {
        continue;
      }
      const normalized = candidate.trim().toLowerCase();
      if (!sensitiveKeys.includes(normalized)) {
        sensitiveKeys.push(normalized);
      }
    }
    const mutationsEnabled = mutationsRequested && anyMutation;
    const payload: StorageProviderPayload = {
      providerId: provider.providerId,
      name: sanitizeStorageText(redactor, name, MAX_STORAGE_PROVIDER_NAME_CHARS),
      adapter: provider.adapter,
      readableTypes: [...provider.readableTypes],
      writableTypes: [...provider.writableTypes],
      mutationsEnabled,
      allowedKeys: mutationsEnabled
        ? allowedKeysRaw.map((key) => sanitizeStorageText(redactor, key, MAX_STORAGE_KEY_CHARS))
        : [],
      canAdd: mutationsEnabled && allowAdd,
      canEdit: mutationsEnabled && allowEdit,
      canDelete: mutationsEnabled && allowDelete,
      canClear: mutationsEnabled && allowClear,
    };
    resolved.push({
      adapter: provider,
      providerId: provider.providerId,
      name: payload.name,
      adapterKind: provider.adapter,
      readableTypes: [...provider.readableTypes],
      writableTypes: [...provider.writableTypes],
      payload,
      allowedKeys: new Set(allowedKeysRaw),
      allowedValueTypes: new Set(allowedTypesRaw),
      allowAdd: payload.canAdd,
      allowEdit: payload.canEdit,
      allowDelete: payload.canDelete,
      allowClear: payload.canClear,
      mutationsEnabled,
      sensitiveKeys,
    });
  }
  return resolved;
}

function safeActionError(error: unknown, fallback: string, redactor: Redactor): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const singleLine = Array.from(raw, (char) => (hasControlCharacter(char) ? " " : char))
    .join("")
    .trim();
  const redacted = redactor.redactString(singleLine);
  return boundedChars(redacted.length > 0 ? redacted : fallback, MAX_STORAGE_ERROR_CHARS);
}

export function sanitizeStorageProviderPayload(
  input: StorageProviderPayload,
  redactor: Redactor,
): StorageProviderPayload | null {
  if (!input || !PROVIDER_ID_PATTERN.test(input.providerId)) {
    return null;
  }
  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  if (
    rawName.length === 0 ||
    Array.from(rawName).length > MAX_STORAGE_PROVIDER_NAME_CHARS ||
    !isSingleLine(rawName)
  ) {
    return null;
  }
  if (!isAdapterKind(input.adapter)) {
    return null;
  }
  if (
    !Array.isArray(input.readableTypes) ||
    input.readableTypes.length === 0 ||
    input.readableTypes.some((type) => !isSupportedReadType(type)) ||
    new Set(input.readableTypes).size !== input.readableTypes.length
  ) {
    return null;
  }
  if (
    !Array.isArray(input.writableTypes) ||
    input.writableTypes.some((type) => !isWritableType(type)) ||
    new Set(input.writableTypes).size !== input.writableTypes.length
  ) {
    return null;
  }
  const allowedKeys: string[] = [];
  for (const candidate of Array.isArray(input.allowedKeys) ? input.allowedKeys : []) {
    if (typeof candidate !== "string") {
      continue;
    }
    const key = sanitizeStorageText(redactor, candidate, MAX_STORAGE_KEY_CHARS);
    if (isValidKeyName(key) && !allowedKeys.includes(key)) {
      if (allowedKeys.length >= MAX_STORAGE_ALLOWED_KEYS) {
        break;
      }
      allowedKeys.push(key);
    }
  }
  const mutationsEnabled = Boolean(input.mutationsEnabled);
  const canAdd = mutationsEnabled && Boolean(input.canAdd);
  const canEdit = mutationsEnabled && Boolean(input.canEdit);
  const canDelete = mutationsEnabled && Boolean(input.canDelete);
  const canClear = mutationsEnabled && Boolean(input.canClear);
  const anyMutation = canAdd || canEdit || canDelete || canClear;
  if (mutationsEnabled !== anyMutation) {
    return null;
  }
  const keyMutations = canAdd || canEdit || canDelete;
  if (
    (keyMutations && allowedKeys.length === 0) ||
    ((canAdd || canEdit) && input.writableTypes.length === 0)
  ) {
    return null;
  }
  return {
    providerId: input.providerId,
    name: sanitizeStorageText(redactor, rawName, MAX_STORAGE_PROVIDER_NAME_CHARS),
    adapter: input.adapter,
    readableTypes: [...input.readableTypes],
    writableTypes: [...input.writableTypes],
    mutationsEnabled,
    allowedKeys,
    canAdd,
    canEdit,
    canDelete,
    canClear,
  };
}

export function sanitizeStorageKeyRow(
  input: StorageKeyRow,
  redactor: Redactor,
  maxPreviewChars = DEFAULT_PREVIEW_CHARS,
): StorageKeyRow | null {
  if (!input || typeof input.key !== "string") {
    return null;
  }
  const key = sanitizeStorageText(redactor, input.key, MAX_STORAGE_KEY_CHARS);
  if (!isValidKeyName(key)) {
    return null;
  }
  const valueType: StorageValueType = isValueType(input.type) ? input.type : "unsupported";
  const reason: StorageUnsupportedReason | undefined =
    valueType === "unsupported"
      ? isUnsupportedReason(input.unsupportedReason)
        ? input.unsupportedReason
        : "unsupported_type"
      : undefined;
  const masked = Boolean(input.masked);
  const previewText = masked
    ? REDACTED_TEXT
    : sanitizePreviewText(
        typeof input.preview === "string" ? redactor.redactString(input.preview) : "",
        Math.min(MAX_STORAGE_PREVIEW_CHARS, Math.max(1, maxPreviewChars)),
      );
  return {
    key,
    type: valueType,
    sizeBytes: clampSize(input.sizeBytes),
    preview: previewText,
    masked,
    truncated: Boolean(input.truncated),
    ...(reason ? { unsupportedReason: reason } : {}),
  };
}

function sanitizeDetailValue(
  raw: JsonValue,
  valueType: StorageValueType,
  redactor: Redactor,
  maxBytes: number,
): { value: JsonValue; truncated: boolean } {
  if (valueType === "string" || valueType === "buffer" || valueType === "unsupported") {
    const sanitized = sanitizeStoredValue(raw, valueType, redactor, maxBytes);
    return { value: sanitized.value, truncated: sanitized.truncated };
  }
  if (valueType === "number" || valueType === "boolean") {
    const sanitized = sanitizeStoredValue(raw, valueType, redactor, maxBytes);
    return { value: sanitized.value, truncated: sanitized.truncated };
  }
  const redacted = redactJsonRecord(raw, redactor, 0);
  const serialized = JSON.stringify(redacted);
  if (serialized !== undefined && utf8ByteLength(serialized) > maxBytes) {
    return {
      value: `[Storage value truncated: exceeded ${maxBytes} bytes]`,
      truncated: true,
    };
  }
  return { value: isJsonSource(redacted), truncated: false };
}

export function sanitizeStorageValueDetail(
  input: StorageValueDetail,
  redactor: Redactor,
  maxBytes = DEFAULT_VALUE_BYTES,
  maxPreviewChars = DEFAULT_PREVIEW_CHARS,
): StorageValueDetail | null {
  const row = sanitizeStorageKeyRow(input, redactor, maxPreviewChars);
  if (!row) {
    return null;
  }
  const sanitized = sanitizeDetailValue(input.value, row.type, redactor, maxBytes);
  if (row.masked) {
    return {
      ...row,
      preview: REDACTED_TEXT,
      value: REDACTED_TEXT,
      truncated: row.truncated,
    };
  }
  return {
    ...row,
    value: sanitized.value,
    truncated: row.truncated || sanitized.truncated,
  };
}

export function sanitizeStorageListPage(
  input: StorageListPage,
  redactor: Redactor,
  maxPreviewChars = DEFAULT_PREVIEW_CHARS,
): StorageListPage | null {
  if (!input || !PROVIDER_ID_PATTERN.test(input.providerId) || !Array.isArray(input.keys)) {
    return null;
  }
  const keys: StorageKeyRow[] = [];
  for (const candidate of input.keys.slice(0, MAX_STORAGE_PAGE_LIMIT)) {
    const row = sanitizeStorageKeyRow(candidate, redactor, maxPreviewChars);
    if (row) {
      keys.push(row);
    }
  }
  const hasMore = Boolean(input.hasMore);
  const nextOffset = hasMore
    ? clampInteger(input.nextOffset, 0, 0, MAX_STORAGE_KEY_OFFSET)
    : undefined;
  return {
    providerId: input.providerId,
    keys,
    totalKeys: clampSize(input.totalKeys),
    matchedKeys: clampSize(input.matchedKeys),
    scannedKeys: clampSize(input.scannedKeys),
    hasMore,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
    keysTruncated: Boolean(input.keysTruncated),
    refreshedAtMs: Math.max(1, Math.floor(Number(input.refreshedAtMs) || Date.now())),
  };
}

function unsupportedEntry(reason: StorageUnsupportedReason, sizeBytes = 0): StorageAdapterEntry {
  return {
    type: "unsupported",
    value: "[Unsupported storage value]",
    sizeBytes,
    unsupportedReason: reason,
  };
}

/**
 * Creates the shared first-party storage extension. Adapter packages
 * (`@reactocrown/mmkv`, `@reactocrown/async-storage`) supply explicit provider
 * descriptors; values are fetched lazily, masked and bounded before leaving the
 * application. Mutations remain disabled unless a provider explicitly opts in.
 */
export function createStorageExtension(config: StorageExtensionConfig): ReactoCrownExtension {
  const name =
    typeof config.name === "string" && config.name.trim().length > 0
      ? config.name.trim()
      : "storage-inspector";
  if (name.length > 64 || hasControlCharacter(name)) {
    throw new Error("A storage extension name must be 1–64 printable characters.");
  }
  const redactor = createRedactor({
    fields: config.redaction?.fields,
    headers: config.redaction?.headers,
    queryParams: config.redaction?.queryParams,
    secrets: config.redaction?.secrets,
    builtInDefaults: config.redaction?.builtInDefaults === true,
  });
  const applyRedactionPolicy = (policy: ExtensionRedactionPolicy): void => {
    redactor.configure({
      fields: [...(config.redaction?.fields ?? []), ...policy.fields],
      headers: [...(config.redaction?.headers ?? []), ...policy.headers],
      queryParams: [...(config.redaction?.queryParams ?? []), ...policy.queryParams],
      secrets: config.redaction?.secrets,
      builtInDefaults: config.redaction?.builtInDefaults === true || policy.builtInDefaults,
    });
  };
  const providers = parseProviderConfig(config, redactor);
  const maxKeysScanned = clampInteger(
    config.maxKeysScanned,
    DEFAULT_KEYS_SCANNED,
    MAX_KEYS_SCANNED_FLOOR,
    MAX_KEYS_SCANNED_CEILING,
  );
  const maxValueBytes = clampInteger(
    config.maxValueBytes,
    DEFAULT_VALUE_BYTES,
    MAX_VALUE_BYTES_FLOOR,
    MAX_VALUE_BYTES_CEILING,
  );
  const previewChars = Math.min(
    MAX_STORAGE_PREVIEW_CHARS,
    clampInteger(config.previewChars, DEFAULT_PREVIEW_CHARS, PREVIEW_CHARS_FLOOR, 4096),
  );
  let disposed = false;
  let unsubscribeRedaction: (() => void) | null = null;

  const findProvider = (providerId: string): ResolvedProvider | null =>
    providers.find((provider) => provider.providerId === providerId) ?? null;

  const publishProviders = (context: ExtensionContext): void => {
    if (disposed) {
      return;
    }
    for (const provider of providers) {
      context.publish({ type: "storage.provider", payload: provider.payload });
    }
  };

  const captureRow = async (
    provider: ResolvedProvider,
    originalKey: string,
    maxBytes: number,
  ): Promise<{ row: StorageKeyRow; entry: StorageAdapterEntry } | null> => {
    let entry: StorageAdapterEntry | null;
    try {
      entry = await provider.adapter.readEntry(originalKey, { maxBytes });
    } catch {
      const fallback = unsupportedEntry("read_error");
      return {
        entry: fallback,
        row: {
          key: sanitizeStorageText(redactor, originalKey, MAX_STORAGE_KEY_CHARS),
          type: "unsupported",
          sizeBytes: 0,
          preview: "[Unreadable]",
          masked: false,
          truncated: false,
          unsupportedReason: "read_error",
        },
      };
    }
    if (!entry) {
      return null;
    }
    const sanitizedKey = sanitizeStorageText(redactor, originalKey, MAX_STORAGE_KEY_CHARS);
    if (!isValidKeyName(sanitizedKey)) {
      return null;
    }
    const sensitive = isSensitiveStorageKey(redactor, provider.sensitiveKeys, originalKey);
    let valueType: StorageValueType = isValueType(entry.type) ? entry.type : "unsupported";
    let unsupportedReason: StorageUnsupportedReason | undefined;
    if (valueType !== "unsupported" && !provider.readableTypes.includes(valueType)) {
      valueType = "unsupported";
      unsupportedReason = "unsupported_type";
    }
    if (valueType === "unsupported") {
      unsupportedReason =
        isUnsupportedReason(entry.unsupportedReason) && entry.unsupportedReason
          ? entry.unsupportedReason
          : (unsupportedReason ?? "unsupported_type");
      const sizeBytes = clampSize(entry.sizeBytes);
      return {
        entry: { ...entry, type: "unsupported", unsupportedReason },
        row: {
          key: sanitizedKey,
          type: "unsupported",
          sizeBytes,
          preview: "[Unsupported storage value]",
          masked: sensitive,
          truncated: Boolean(entry.truncated),
          unsupportedReason,
        },
      };
    }
    const sizeBytes = clampSize(entry.sizeBytes);
    if (sensitive) {
      // Never inspect or emit the raw value of a sensitive storage key.
      return {
        entry: {
          type: valueType,
          value: REDACTED_TEXT,
          sizeBytes,
          truncated: Boolean(entry.truncated),
        },
        row: {
          key: sanitizedKey,
          type: valueType,
          sizeBytes,
          preview: REDACTED_TEXT,
          masked: true,
          truncated: Boolean(entry.truncated),
        },
      };
    }
    const sanitized = sanitizeStoredValue(entry.value, valueType, redactor, maxBytes);
    const preview =
      valueType === "string"
        ? sanitizePreviewText(String(sanitized.value), previewChars)
        : valueType === "buffer"
          ? sanitizePreviewText(`[buffer ${sizeBytes} bytes]`, previewChars)
          : sanitizePreviewText(sanitized.previewSource, previewChars);
    return {
      entry: {
        type: valueType,
        value: sanitized.value,
        sizeBytes,
        truncated: Boolean(entry.truncated) || sanitized.truncated,
      },
      row: {
        key: sanitizedKey,
        type: valueType,
        sizeBytes,
        preview,
        masked: false,
        truncated: Boolean(entry.truncated) || sanitized.truncated,
      },
    };
  };

  const handleList = async (
    payload: Extract<ExtensionActionRequest, { type: "storage.list" }>["payload"],
  ): Promise<ExtensionActionOutcome> => {
    const provider = findProvider(payload.providerId);
    if (!provider) {
      return { ok: false, error: "Storage provider was not found." };
    }
    let allKeys: string[];
    try {
      const raw = await provider.adapter.listKeys();
      if (!Array.isArray(raw)) {
        return { ok: false, error: "The storage adapter returned an invalid key list." };
      }
      allKeys = raw
        .filter((key): key is string => typeof key === "string" && isValidKeyName(key))
        .map((key) => sanitizeStorageText(redactor, key, MAX_STORAGE_KEY_CHARS))
        .filter((key) => isValidKeyName(key));
    } catch {
      return { ok: false, error: "Storage keys could not be listed." };
    }
    const uniqueKeys = Array.from(new Set(allKeys)).sort((a, b) => {
      const lowerA = a.toLowerCase();
      const lowerB = b.toLowerCase();
      if (lowerA < lowerB) return -1;
      if (lowerA > lowerB) return 1;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    const totalKeys = uniqueKeys.length;
    const scannedKeys = uniqueKeys.slice(0, maxKeysScanned);
    const keysTruncated = totalKeys > scannedKeys.length;
    const search = payload.search?.trim().toLowerCase() ?? "";
    const matched =
      search.length > 0
        ? scannedKeys.filter((key) => key.toLowerCase().includes(search))
        : scannedKeys;
    const offset = clampInteger(payload.offset, 0, 0, MAX_STORAGE_KEY_OFFSET);
    const limit = clampInteger(payload.limit, DEFAULT_PAGE_LIMIT, 1, MAX_STORAGE_PAGE_LIMIT);
    const pageKeys = matched.slice(offset, offset + limit);
    const rows: StorageKeyRow[] = [];
    for (const key of pageKeys) {
      const captured = await captureRow(provider, key, LIST_READ_BYTES);
      if (captured) {
        rows.push(captured.row);
      }
    }
    const consumed = offset + pageKeys.length;
    const hasMore = consumed < matched.length;
    const page: StorageListPage = {
      providerId: provider.providerId,
      keys: rows,
      totalKeys,
      matchedKeys: matched.length,
      scannedKeys: scannedKeys.length,
      hasMore,
      ...(hasMore ? { nextOffset: consumed } : {}),
      keysTruncated,
      refreshedAtMs: Date.now(),
    };
    return { ok: true, list: page };
  };

  const handleGet = async (
    payload: Extract<ExtensionActionRequest, { type: "storage.get" }>["payload"],
  ): Promise<ExtensionActionOutcome> => {
    if (disposed) {
      return { ok: false, error: "Storage inspection has been disposed." };
    }
    const provider = findProvider(payload.providerId);
    if (!provider) {
      return { ok: false, error: "Storage provider was not found." };
    }
    if (!isValidKeyName(payload.key)) {
      return { ok: false, error: "Storage key is invalid." };
    }
    const captured = await captureRow(provider, payload.key, maxValueBytes);
    if (!captured) {
      return { ok: false, error: "Storage key was not found." };
    }
    const detailValue = captured.entry.value;
    const sanitized = sanitizeDetailValue(detailValue, captured.row.type, redactor, maxValueBytes);
    const item: StorageValueDetail = {
      ...captured.row,
      value: captured.row.masked ? REDACTED_TEXT : sanitized.value,
      truncated: captured.row.truncated || sanitized.truncated,
    };
    return { ok: true, item };
  };

  const authorizeKeyMutation = (
    provider: ResolvedProvider,
    key: string,
  ): { ok: true; originalKey: string } | { ok: false; error: string } => {
    if (!provider.mutationsEnabled) {
      return { ok: false, error: "Storage mutations are disabled for this provider." };
    }
    if (!isValidKeyName(key)) {
      return { ok: false, error: "Storage key is invalid." };
    }
    if (isSensitiveStorageKeyGuard(redactor, provider.sensitiveKeys, key)) {
      return { ok: false, error: "Sensitive storage keys cannot be modified." };
    }
    if (!provider.allowedKeys.has(key)) {
      return { ok: false, error: "This storage key is not in the provider allowlist." };
    }
    return { ok: true, originalKey: key };
  };

  const handleMutate = async (
    payload: Extract<ExtensionActionRequest, { type: "storage.mutate" }>["payload"],
  ): Promise<ExtensionActionOutcome> => {
    if (disposed) {
      return { ok: false, error: "Storage inspection has been disposed." };
    }
    const provider = findProvider(payload.providerId);
    if (!provider) {
      return { ok: false, error: "Storage provider was not found." };
    }
    const operation: StorageOperation = payload.operation;
    if (!(STORAGE_OPERATIONS as readonly string[]).includes(operation)) {
      return { ok: false, error: "Unsupported storage operation." };
    }
    if (operation === "clear") {
      if (!provider.mutationsEnabled) {
        return { ok: false, error: "Storage mutations are disabled for this provider." };
      }
      if (!provider.allowClear) {
        return { ok: false, error: "Clearing storage is disabled for this provider." };
      }
      try {
        await provider.adapter.clearEntries?.();
      } catch (error) {
        return {
          ok: false,
          error: safeActionError(error, "Storage could not be cleared.", redactor),
        };
      }
      return { ok: true, changed: true };
    }
    if (typeof payload.key !== "string") {
      return { ok: false, error: "Storage key is required." };
    }
    const authorized = authorizeKeyMutation(provider, payload.key);
    if (!authorized.ok) {
      return { ok: false, error: authorized.error };
    }
    if (operation === "delete") {
      if (!provider.allowDelete) {
        return { ok: false, error: "Deleting storage keys is disabled for this provider." };
      }
      let existing: StorageAdapterEntry | null;
      try {
        existing = await provider.adapter.readEntry(authorized.originalKey, { maxBytes: 64 });
      } catch (error) {
        return {
          ok: false,
          error: safeActionError(error, "Storage value could not be read.", redactor),
        };
      }
      if (!existing) {
        return { ok: false, error: "Storage key was not found." };
      }
      try {
        await provider.adapter.deleteEntry?.(authorized.originalKey);
      } catch (error) {
        return {
          ok: false,
          error: safeActionError(error, "Storage key could not be deleted.", redactor),
        };
      }
      return { ok: true, changed: true };
    }
    if (operation !== "add" && operation !== "edit") {
      return { ok: false, error: "Unsupported storage operation." };
    }
    if (operation === "add" && !provider.allowAdd) {
      return { ok: false, error: "Adding storage keys is disabled for this provider." };
    }
    if (operation === "edit" && !provider.allowEdit) {
      return { ok: false, error: "Editing storage keys is disabled for this provider." };
    }
    if (!payload.valueType || !isWritableType(payload.valueType)) {
      return { ok: false, error: "Storage value type is invalid." };
    }
    if (!provider.writableTypes.includes(payload.valueType)) {
      return { ok: false, error: "This storage adapter cannot write that value type." };
    }
    if (!provider.allowedValueTypes.has(payload.valueType)) {
      return { ok: false, error: "This storage value type is not in the provider allowlist." };
    }
    const value = payload.value;
    const validValue =
      payload.valueType === "string"
        ? typeof value === "string" &&
          Array.from(value).length <= MAX_STORAGE_WRITE_STRING_CHARS &&
          utf8ByteLength(value) <= MAX_WRITE_BYTES
        : payload.valueType === "number"
          ? typeof value === "number" && Number.isFinite(value)
          : typeof value === "boolean";
    if (!validValue) {
      return { ok: false, error: "Storage value does not match the declared value type." };
    }
    let existing: StorageAdapterEntry | null;
    try {
      existing = await provider.adapter.readEntry(authorized.originalKey, { maxBytes: 64 });
    } catch (error) {
      return {
        ok: false,
        error: safeActionError(error, "Storage value could not be read.", redactor),
      };
    }
    if (operation === "add" && existing) {
      return { ok: false, error: "Storage key already exists." };
    }
    if (operation === "edit") {
      if (!existing) {
        return { ok: false, error: "Storage key was not found." };
      }
      if (existing.type !== payload.valueType) {
        return { ok: false, error: "Editing must preserve the existing storage value type." };
      }
    }
    try {
      await provider.adapter.writeEntry?.(
        authorized.originalKey,
        payload.valueType,
        value as JsonValue,
      );
    } catch (error) {
      return {
        ok: false,
        error: safeActionError(error, "Storage value could not be saved.", redactor),
      };
    }
    return { ok: true, changed: true };
  };

  const handleAction = async (action: ExtensionActionRequest): Promise<ExtensionActionOutcome> => {
    if (action.type === "storage.list") {
      return handleList(action.payload);
    }
    if (action.type === "storage.get") {
      return handleGet(action.payload);
    }
    if (action.type === "storage.mutate") {
      return handleMutate(action.payload);
    }
    return { ok: false, error: "Unsupported storage action." };
  };

  return {
    name,
    capabilities: ["storage"],
    actions: ["storage.list", "storage.get", "storage.mutate"],
    start(context) {
      if (!disposed) {
        if (typeof context.redaction === "function") {
          applyRedactionPolicy(context.redaction());
        }
        unsubscribeRedaction =
          typeof context.onRedactionChange === "function"
            ? context.onRedactionChange(applyRedactionPolicy)
            : null;
        publishProviders(context);
      }
      return () => {
        disposed = true;
        unsubscribeRedaction?.();
        unsubscribeRedaction = null;
      };
    },
    stop() {
      disposed = true;
      unsubscribeRedaction?.();
      unsubscribeRedaction = null;
    },
    onConnect(context) {
      if (!disposed) {
        if (typeof context.redaction === "function") {
          applyRedactionPolicy(context.redaction());
        }
        publishProviders(context);
      }
    },
    handleAction(action) {
      return handleAction(action);
    },
  };
}

export type {
  StorageAdapter,
  StorageKeyRow,
  StorageListPage,
  StorageValueDetail,
  StorageValueType,
  StorageWritableType,
};

export { MAX_STORAGE_ERROR_CHARS, MAX_STORAGE_PAGE_LIMIT, MAX_STORAGE_SEARCH_CHARS };

// Keep the client response builder's import surface small and explicit.
export function buildStorageErrorMessage(
  error: unknown,
  fallback: string,
  redactor: Redactor,
): string {
  return safeActionError(error, fallback, redactor);
}
