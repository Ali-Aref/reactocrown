import type { JsonValue } from "@reactocrown/protocol";

export type StateChangeKind = "set" | "delete";

export interface StateStoreSummary {
  sessionId: string;
  storeId: string;
  name: string;
  revision: number;
  editable: boolean;
  allowedPaths: string[];
  updateCount: number;
  snapshotBytes: number;
  snapshotTruncated: boolean;
  resyncRequired: boolean;
  updatedAtMs: number;
  changeCount: number;
}

export interface StateChangeRecord {
  revision: number;
  path: string;
  kind: StateChangeKind;
  previous?: JsonValue;
  current?: JsonValue;
  timestampMs: number;
  receivedAtMs: number;
}

export interface StateStoreDetail extends StateStoreSummary {
  snapshot: JsonValue;
  changes: StateChangeRecord[];
}

export interface StateEditResult {
  requestId: string;
  storeId: string;
  path: string;
  ok: boolean;
  error?: string;
  revision?: number;
}
