import type { JsonValue } from "@reactocrown/protocol";

export interface StorageProviderSummary {
  sessionId: string;
  providerId: string;
  name: string;
  adapter: string;
  readableTypes: string[];
  writableTypes: string[];
  mutationsEnabled: boolean;
  allowedKeys: string[];
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canClear: boolean;
  totalKeys: number;
  capturedKeys: number;
  keysTruncated: boolean;
  refreshedAtMs: number;
  updatedAtMs: number;
}

export interface StorageKeyRow {
  key: string;
  type: "string" | "number" | "boolean" | "buffer" | "unsupported";
  sizeBytes: number;
  preview: string;
  masked: boolean;
  truncated: boolean;
  unsupportedReason?: string;
}

export interface StorageKeyPage {
  sessionId: string;
  providerId: string;
  keys: StorageKeyRow[];
  totalKeys: number;
  capturedKeys: number;
  matchedKeys: number;
  hasMore: boolean;
  nextOffset?: number;
  keysTruncated: boolean;
  refreshedAtMs: number;
}

export interface StorageKeyDetail extends StorageKeyRow {
  value: JsonValue | null;
  updatedAtMs: number;
}

export type StorageMutationOperation = "add" | "edit" | "delete" | "clear";
export type StorageWriteType = "string" | "number" | "boolean";

export interface StorageMutationResult {
  providerId: string;
  operation: StorageMutationOperation;
  changed: boolean;
}

export interface ExportStorageResult {
  sessionId: string;
  path: string;
  providerCount: number;
  keyCount: number;
  bytes: number;
  truncated: boolean;
  exportedAtMs: number;
}
