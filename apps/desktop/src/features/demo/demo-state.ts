import type { JsonValue } from "@reactocrown/protocol";
import type {
  StateChangeRecord,
  StateStoreDetail,
  StateStoreSummary,
} from "@/features/state/state-types";

const DEMO_UPDATED_AT = Date.parse("2026-12-24T12:00:00.000Z");

const NON_SENSITIVE_SNAPSHOTS: JsonValue[] = [
  {
    checkout: {
      step: "payment",
      currency: "USD",
      expressCheckout: true,
    },
    cart: {
      items: [
        { sku: "demo-notebook", name: "Field notebook", quantity: 2, price: 12.5 },
        { sku: "demo-pen", name: "Fine-liner pen", quantity: 1, price: 4.25 },
      ],
      subtotal: 29.25,
      coupon: null,
    },
    password: "[redacted]",
    sessionToken: "[redacted]",
  },
  {
    profile: {
      displayName: "Demo Developer",
      role: "reviewer",
      preferences: { theme: "dark", compactTables: true, reduceMotion: false },
      recentProjects: ["demo-workspace", "fictional-shop"],
    },
    featureFlags: { newInspector: true, syntheticCheckout: true },
    apiSecret: "[redacted]",
  },
];

function snapshotBytes(snapshot: JsonValue): number {
  try {
    return JSON.stringify(snapshot).length;
  } catch {
    return 0;
  }
}

const DEMO_CHANGES: StateChangeRecord[][] = [
  [
    {
      revision: 4,
      path: "cart.items.0.quantity",
      kind: "set",
      previous: 1,
      current: 2,
      timestampMs: DEMO_UPDATED_AT - 1_500,
      receivedAtMs: DEMO_UPDATED_AT - 1_492,
    },
    {
      revision: 4,
      path: "checkout.step",
      kind: "set",
      previous: "cart",
      current: "payment",
      timestampMs: DEMO_UPDATED_AT - 1_400,
      receivedAtMs: DEMO_UPDATED_AT - 1_392,
    },
    {
      revision: 4,
      path: "cart.coupon",
      kind: "delete",
      previous: "DEMO-10",
      timestampMs: DEMO_UPDATED_AT - 1_300,
      receivedAtMs: DEMO_UPDATED_AT - 1_292,
    },
  ],
  [
    {
      revision: 2,
      path: "profile.displayName",
      kind: "set",
      previous: "New Developer",
      current: "Demo Developer",
      timestampMs: DEMO_UPDATED_AT - 800,
      receivedAtMs: DEMO_UPDATED_AT - 794,
    },
    {
      revision: 2,
      path: "featureFlags.syntheticCheckout",
      kind: "set",
      previous: false,
      current: true,
      timestampMs: DEMO_UPDATED_AT - 700,
      receivedAtMs: DEMO_UPDATED_AT - 692,
    },
  ],
];

/** Fictional, clearly isolated demo data for the State inspector. */
export const DEMO_STATE_STORES: readonly StateStoreDetail[] = [
  {
    sessionId: "demo-fixture",
    storeId: "demo-checkout-store",
    name: "Checkout Store",
    revision: 4,
    editable: false,
    allowedPaths: [],
    updateCount: 4,
    snapshotBytes: snapshotBytes(NON_SENSITIVE_SNAPSHOTS[0]!),
    snapshotTruncated: false,
    resyncRequired: false,
    updatedAtMs: DEMO_UPDATED_AT,
    changeCount: DEMO_CHANGES[0]!.length,
    snapshot: NON_SENSITIVE_SNAPSHOTS[0]!,
    changes: DEMO_CHANGES[0]!,
  },
  {
    sessionId: "demo-fixture",
    storeId: "demo-profile-store",
    name: "Profile Store",
    revision: 2,
    editable: false,
    allowedPaths: [],
    updateCount: 5,
    snapshotBytes: snapshotBytes(NON_SENSITIVE_SNAPSHOTS[1]!),
    snapshotTruncated: false,
    resyncRequired: false,
    updatedAtMs: DEMO_UPDATED_AT - 700,
    changeCount: DEMO_CHANGES[1]!.length,
    snapshot: NON_SENSITIVE_SNAPSHOTS[1]!,
    changes: DEMO_CHANGES[1]!,
  },
];

export const DEMO_STATE_STORE_SUMMARIES: readonly StateStoreSummary[] = DEMO_STATE_STORES.map(
  ({ snapshot: _snapshot, changes: _changes, ...summary }) => summary,
);
