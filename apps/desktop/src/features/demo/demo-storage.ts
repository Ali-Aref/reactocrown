import type {
  StorageKeyDetail,
  StorageKeyPage,
  StorageKeyRow,
  StorageProviderSummary,
} from "@/features/storage/storage-types";

const DEMO_TIME = Date.parse("2026-12-24T12:10:00.000Z");

const DEMO_PROVIDER_ROWS: StorageProviderSummary[] = [
  {
    sessionId: "demo-fixture",
    providerId: "demo-checkout-mmkv",
    name: "Checkout MMKV",
    adapter: "mmkv",
    readableTypes: ["string", "number", "boolean", "buffer"],
    writableTypes: ["string", "number", "boolean"],
    mutationsEnabled: false,
    allowedKeys: [],
    canAdd: false,
    canEdit: false,
    canDelete: false,
    canClear: false,
    totalKeys: 7,
    capturedKeys: 7,
    keysTruncated: false,
    refreshedAtMs: DEMO_TIME,
    updatedAtMs: DEMO_TIME,
  },
  {
    sessionId: "demo-fixture",
    providerId: "demo-async-storage",
    name: "AsyncStorage (demo)",
    adapter: "async-storage",
    readableTypes: ["string"],
    writableTypes: ["string"],
    mutationsEnabled: false,
    allowedKeys: [],
    canAdd: false,
    canEdit: false,
    canDelete: false,
    canClear: false,
    totalKeys: 4,
    capturedKeys: 4,
    keysTruncated: false,
    refreshedAtMs: DEMO_TIME,
    updatedAtMs: DEMO_TIME,
  },
];

const DEMO_DETAILS: Record<string, StorageKeyDetail[]> = {
  "demo-checkout-mmkv": [
    {
      key: "checkout.step",
      type: "string",
      sizeBytes: 7,
      preview: "payment",
      masked: false,
      truncated: false,
      value: "payment",
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.retryCount",
      type: "number",
      sizeBytes: 1,
      preview: "2",
      masked: false,
      truncated: false,
      value: 2,
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.featureFlag",
      type: "boolean",
      sizeBytes: 4,
      preview: "true",
      masked: false,
      truncated: false,
      value: true,
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.config",
      type: "string",
      sizeBytes: 74,
      preview: '{"currency":"USD","expressCheckout":true,"theme":"dark"}',
      masked: false,
      truncated: false,
      value: '{"currency":"USD","expressCheckout":true,"theme":"dark"}',
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.apiToken",
      type: "string",
      sizeBytes: 22,
      preview: "[redacted]",
      masked: true,
      truncated: false,
      value: "[redacted]",
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.largeDraft",
      type: "string",
      sizeBytes: 41200,
      preview: "Synthetic oversized draft fixture for bounded preview inspection…",
      masked: false,
      truncated: true,
      value: "Synthetic oversized draft fixture for bounded preview inspection…",
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.binary",
      type: "buffer",
      sizeBytes: 64,
      preview: "[buffer 64 bytes]",
      masked: false,
      truncated: false,
      value: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "checkout.unsupported",
      type: "unsupported",
      sizeBytes: 0,
      preview: "[Unsupported storage value]",
      masked: false,
      truncated: false,
      unsupportedReason: "unsupported_type",
      value: "[Unsupported storage value]",
      updatedAtMs: DEMO_TIME,
    },
  ],
  "demo-async-storage": [
    {
      key: "@demo/profile",
      type: "string",
      sizeBytes: 82,
      preview: '{"displayName":"Demo Developer","theme":"dark","synthetic":true}',
      masked: false,
      truncated: false,
      value: '{"displayName":"Demo Developer","theme":"dark","synthetic":true}',
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "@demo/note",
      type: "string",
      sizeBytes: 28,
      preview: "Fictional AsyncStorage note",
      masked: false,
      truncated: false,
      value: "Fictional AsyncStorage note",
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "@demo/password",
      type: "string",
      sizeBytes: 18,
      preview: "[redacted]",
      masked: true,
      truncated: false,
      value: "[redacted]",
      updatedAtMs: DEMO_TIME,
    },
    {
      key: "@demo/largePayload",
      type: "string",
      sizeBytes: 36000,
      preview: "Synthetic large AsyncStorage payload…",
      masked: false,
      truncated: true,
      value: "Synthetic large AsyncStorage payload…",
      updatedAtMs: DEMO_TIME,
    },
  ],
};

/** Fictional, clearly isolated demo data for the Storage inspector. */
export const DEMO_STORAGE_PROVIDERS: readonly StorageProviderSummary[] = DEMO_PROVIDER_ROWS.map(
  (provider) => ({
    ...provider,
    adapter: provider.adapter,
    readableTypes: [...provider.readableTypes],
    writableTypes: [...provider.writableTypes],
    allowedKeys: [...provider.allowedKeys],
  }),
);

function toRow(detail: StorageKeyDetail): StorageKeyRow {
  const { value: _value, updatedAtMs: _updatedAtMs, ...row } = detail;
  return row;
}

export function demoStoragePage(
  providerId: string,
  search: string,
  offset: number,
  limit: number,
): StorageKeyPage | null {
  const provider = DEMO_STORAGE_PROVIDERS.find((item) => item.providerId === providerId);
  const details = DEMO_DETAILS[providerId];
  if (!provider || !details) {
    return null;
  }
  const query = search.trim().toLowerCase();
  const matched = details.filter((item) => item.key.toLowerCase().includes(query));
  const page = matched.slice(offset, offset + limit).map(toRow);
  const hasMore = offset + page.length < matched.length;
  return {
    sessionId: "demo-fixture",
    providerId,
    keys: page,
    totalKeys: details.length,
    capturedKeys: details.length,
    matchedKeys: matched.length,
    hasMore,
    ...(hasMore ? { nextOffset: offset + page.length } : {}),
    keysTruncated: false,
    refreshedAtMs: provider.refreshedAtMs,
  };
}

export function demoStorageDetail(providerId: string, key: string): StorageKeyDetail | null {
  const detail = DEMO_DETAILS[providerId]?.find((item) => item.key === key);
  if (!detail) {
    return null;
  }
  return { ...detail, value: detail.value };
}
