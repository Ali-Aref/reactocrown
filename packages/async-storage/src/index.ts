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
} from "@reactocrown/core";
import { utf8ByteLength } from "@reactocrown/protocol";

/** Structural subset of @react-native-async-storage/async-storage. */
export interface AsyncStorageLike {
  getAllKeys(): Promise<readonly string[]>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clear(): Promise<void>;
}

export interface AsyncStorageProviderConfig {
  providerId: string;
  name?: string;
  storage: AsyncStorageLike;
  sensitivity?: StorageProviderSensitivity;
  mutations?: StorageProviderMutations;
}

export interface AsyncStorageExtensionConfig {
  extensionName?: string;
  redaction?: RedactionConfig;
  maxKeysScanned?: number;
  maxValueBytes?: number;
  previewChars?: number;
  provider: AsyncStorageProviderConfig;
}

function sliceUtf8Bytes(value: string, maxBytes: number): { text: string; truncated: boolean } {
  const limit = Math.max(1, Math.floor(maxBytes));
  let used = 0;
  let text = "";
  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0;
    const bytes = codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
    if (used + bytes > limit) {
      return { text, truncated: true };
    }
    used += bytes;
    text += char;
  }
  return { text, truncated: false };
}

async function readEntry(
  storage: AsyncStorageLike,
  key: string,
  options: StorageReadOptions,
): Promise<StorageAdapterEntry | null> {
  const value = await storage.getItem(key);
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    return {
      type: "unsupported",
      value: "[Unsupported storage value]",
      sizeBytes: 0,
      unsupportedReason: "unsupported_type",
    };
  }
  const totalBytes = utf8ByteLength(value);
  const sliced = sliceUtf8Bytes(value, options.maxBytes);
  return {
    type: "string",
    value: sliced.text,
    sizeBytes: totalBytes,
    truncated: sliced.truncated || totalBytes > options.maxBytes,
  };
}

/**
 * Wraps one explicitly supplied AsyncStorage implementation (for example the
 * default AsyncStorage export). It never reads other storage providers.
 */
export function createAsyncStorageProvider(
  config: AsyncStorageProviderConfig,
): StorageProviderAdapter {
  const { storage } = config;
  if (
    !storage ||
    typeof storage.getAllKeys !== "function" ||
    typeof storage.getItem !== "function" ||
    typeof storage.setItem !== "function" ||
    typeof storage.removeItem !== "function" ||
    typeof storage.clear !== "function"
  ) {
    throw new Error("An AsyncStorage provider requires an actual AsyncStorage instance.");
  }
  return {
    providerId: config.providerId,
    name: config.name ?? "AsyncStorage",
    adapter: "async-storage",
    readableTypes: ["string"],
    writableTypes: ["string"],
    sensitivity: config.sensitivity,
    mutations: config.mutations,
    async listKeys() {
      const keys = await storage.getAllKeys();
      return Array.from(keys);
    },
    readEntry(key, options) {
      return readEntry(storage, key, options);
    },
    async writeEntry(key, type, value) {
      if (type !== "string" || typeof value !== "string") {
        throw new Error("AsyncStorage can only store string values.");
      }
      await storage.setItem(key, value);
    },
    async deleteEntry(key) {
      await storage.removeItem(key);
    },
    async clearEntries() {
      await storage.clear();
    },
  };
}

export function createAsyncStorageExtension(
  config: AsyncStorageExtensionConfig,
): ReactoCrownExtension {
  const extensionConfig: StorageExtensionConfig = {
    name: config.extensionName ?? "async-storage",
    providers: [createAsyncStorageProvider(config.provider)],
    ...(config.redaction ? { redaction: config.redaction } : {}),
    ...(config.maxKeysScanned !== undefined ? { maxKeysScanned: config.maxKeysScanned } : {}),
    ...(config.maxValueBytes !== undefined ? { maxValueBytes: config.maxValueBytes } : {}),
    ...(config.previewChars !== undefined ? { previewChars: config.previewChars } : {}),
  };
  return createStorageExtension(extensionConfig);
}
