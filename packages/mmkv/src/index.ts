import {
  createStorageExtension,
  type ReactoCrownExtension,
  type RedactionConfig,
  type StorageAdapterEntry,
  type StorageExtensionConfig,
  type StorageProviderAdapter,
  type StorageProviderMutations,
  type StorageProviderSensitivity,
  type StorageReadOptions,
  type StorageWritableType,
} from "@reactocrown/core";
import { utf8ByteLength, type JsonValue } from "@reactocrown/protocol";

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Structural subset of a react-native-mmkv instance used by the adapter. */
export interface MmkvStorageLike {
  getAllKeys(): string[];
  contains(key: string): boolean;
  getString(key: string): string | undefined;
  getNumber(key: string): number | undefined;
  getBoolean(key: string): boolean | undefined;
  getBuffer?(key: string): ArrayBuffer | undefined;
  set(key: string, value: string | number | boolean | ArrayBuffer): void;
  /** react-native-mmkv v3 uses delete; v4 renamed it to remove. */
  delete?(key: string): void;
  remove?(key: string): void;
  clearAll(): void;
}

export interface MmkvStorageProviderConfig {
  providerId: string;
  name?: string;
  instance: MmkvStorageLike;
  sensitivity?: StorageProviderSensitivity;
  mutations?: StorageProviderMutations;
}

export interface MmkvStorageExtensionConfig {
  extensionName?: string;
  redaction?: RedactionConfig;
  maxKeysScanned?: number;
  maxValueBytes?: number;
  previewChars?: number;
  provider: MmkvStorageProviderConfig;
}

function utf8CharBytes(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

function sliceUtf8Bytes(value: string, maxBytes: number): { text: string; truncated: boolean } {
  const limit = Math.max(1, Math.floor(maxBytes));
  let used = 0;
  let text = "";
  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0;
    const bytes = utf8CharBytes(codePoint);
    if (used + bytes > limit) {
      return { text, truncated: true };
    }
    used += bytes;
    text += char;
  }
  return { text, truncated: false };
}

function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64_ALPHABET[first >> 2] ?? "";
    output += BASE64_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >> 4)] ?? "";
    output +=
      second === undefined
        ? "="
        : (BASE64_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >> 6)] ?? "");
    output += third === undefined ? "=" : (BASE64_ALPHABET[third & 0x3f] ?? "");
  }
  return output;
}

function tryRead<T>(reader: () => T | undefined): T | undefined {
  try {
    return reader();
  } catch {
    return undefined;
  }
}

function readEntry(
  instance: MmkvStorageLike,
  key: string,
  options: StorageReadOptions,
): StorageAdapterEntry | null {
  let exists = false;
  try {
    exists = typeof instance.contains === "function" ? instance.contains(key) : true;
  } catch {
    exists = true;
  }
  if (!exists) {
    return null;
  }
  const stringValue = tryRead(() => instance.getString(key));
  if (typeof stringValue === "string") {
    const totalBytes = utf8ByteLength(stringValue);
    const sliced = sliceUtf8Bytes(stringValue, options.maxBytes);
    return {
      type: "string",
      value: sliced.text,
      sizeBytes: totalBytes,
      truncated: sliced.truncated || totalBytes > options.maxBytes,
    };
  }
  const numberValue = tryRead(() => instance.getNumber(key));
  if (typeof numberValue === "number" && Number.isFinite(numberValue)) {
    const sizeBytes = utf8ByteLength(String(numberValue));
    return {
      type: "number",
      value: numberValue,
      sizeBytes,
      truncated: false,
    };
  }
  const booleanValue = tryRead(() => instance.getBoolean(key));
  if (typeof booleanValue === "boolean") {
    return {
      type: "boolean",
      value: booleanValue,
      sizeBytes: booleanValue ? 4 : 5,
      truncated: false,
    };
  }
  if (typeof instance.getBuffer === "function") {
    const bufferValue = tryRead(() => instance.getBuffer?.(key));
    if (bufferValue instanceof ArrayBuffer) {
      const bytes = new Uint8Array(bufferValue);
      const prefix = bytes.slice(0, Math.max(1, Math.floor(options.maxBytes)));
      return {
        type: "buffer",
        value: encodeBase64(prefix),
        sizeBytes: bytes.byteLength,
        truncated: bytes.byteLength > prefix.byteLength,
      };
    }
  }
  return {
    type: "unsupported",
    value: "[Unsupported storage value]",
    sizeBytes: 0,
    unsupportedReason: "unsupported_type",
  };
}

/**
 * Wraps one explicitly supplied MMKV instance as a ReactoCrown storage
 * provider. No other MMKV instance or store is touched.
 */
export function createMmkvStorageProvider(
  config: MmkvStorageProviderConfig,
): StorageProviderAdapter {
  const { instance } = config;
  if (
    !instance ||
    typeof instance.getAllKeys !== "function" ||
    typeof instance.getString !== "function" ||
    typeof instance.set !== "function" ||
    (typeof instance.remove !== "function" && typeof instance.delete !== "function") ||
    typeof instance.clearAll !== "function"
  ) {
    throw new Error("An MMKV storage provider requires an actual MMKV instance.");
  }
  return {
    providerId: config.providerId,
    name: config.name ?? "MMKV",
    adapter: "mmkv",
    readableTypes: ["string", "number", "boolean", "buffer"],
    writableTypes: ["string", "number", "boolean"],
    sensitivity: config.sensitivity,
    mutations: config.mutations,
    listKeys() {
      return instance.getAllKeys();
    },
    readEntry(key, options) {
      return readEntry(instance, key, options);
    },
    writeEntry(key, type: StorageWritableType, value: JsonValue) {
      if (type === "string" && typeof value === "string") {
        instance.set(key, value);
        return;
      }
      if (type === "number" && typeof value === "number" && Number.isFinite(value)) {
        instance.set(key, value);
        return;
      }
      if (type === "boolean" && typeof value === "boolean") {
        instance.set(key, value);
        return;
      }
      throw new Error("MMKV can only store string, number or boolean values.");
    },
    deleteEntry(key) {
      if (typeof instance.remove === "function") {
        instance.remove(key);
      } else {
        instance.delete?.(key);
      }
    },
    clearEntries() {
      instance.clearAll();
    },
  };
}

export function createMmkvStorageExtension(
  config: MmkvStorageExtensionConfig,
): ReactoCrownExtension {
  const extensionConfig: StorageExtensionConfig = {
    name: config.extensionName ?? "mmkv-storage",
    providers: [createMmkvStorageProvider(config.provider)],
    ...(config.redaction ? { redaction: config.redaction } : {}),
    ...(config.maxKeysScanned !== undefined ? { maxKeysScanned: config.maxKeysScanned } : {}),
    ...(config.maxValueBytes !== undefined ? { maxValueBytes: config.maxValueBytes } : {}),
    ...(config.previewChars !== undefined ? { previewChars: config.previewChars } : {}),
  };
  return createStorageExtension(extensionConfig);
}
