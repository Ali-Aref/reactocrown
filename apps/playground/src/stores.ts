import { create } from "zustand";
import { createZustandStateExtension, type ReactoCrownExtension } from "@reactocrown/zustand";

export interface CartState {
  checkout: {
    step: string;
    coupon: string | null;
    sessionSecret: string;
  };
  items: Array<{ sku: string; name: string; quantity: number }>;
  total: number;
  password: string;
  sequence: number;
  incrementFirstItem: () => void;
  cycleStep: () => void;
  rotateSensitive: () => void;
}

const CHECKOUT_STEPS = ["cart", "shipping", "payment"] as const;

export const useCartStore = create<CartState>()((set) => ({
  checkout: {
    step: "cart",
    coupon: null,
    sessionSecret: "synthetic-cart-session-secret",
  },
  items: [
    { sku: "demo-notebook", name: "Synthetic field notebook", quantity: 1 },
    { sku: "demo-pen", name: "Synthetic pen", quantity: 2 },
  ],
  total: 28.5,
  password: "synthetic-cart-password",
  sequence: 0,
  incrementFirstItem: () =>
    set((state) => ({
      items: state.items.map((item, index) =>
        index === 0 ? { ...item, quantity: item.quantity + 1 } : item,
      ),
      total: Number((state.total + 12.5).toFixed(2)),
      sequence: state.sequence + 1,
    })),
  cycleStep: () =>
    set((state) => {
      const current = CHECKOUT_STEPS.indexOf(
        state.checkout.step as (typeof CHECKOUT_STEPS)[number],
      );
      const next = CHECKOUT_STEPS[(current + 1 + CHECKOUT_STEPS.length) % CHECKOUT_STEPS.length]!;
      return {
        checkout: { ...state.checkout, step: next },
        sequence: state.sequence + 1,
      };
    }),
  rotateSensitive: () =>
    set((state) => ({
      password: `synthetic-cart-password-${state.sequence + 1}`,
      checkout: {
        ...state.checkout,
        sessionSecret: `synthetic-cart-session-secret-${state.sequence + 1}`,
      },
      sequence: state.sequence + 1,
    })),
}));

export interface ProfileState {
  profile: {
    displayName: string;
    role: string;
    preferences: { theme: string; density: string };
  };
  flags: { experimentalSync: boolean; demoMode: boolean };
  apiToken: string;
  sequence: number;
  rotateDisplayName: () => void;
  toggleExperimentalSync: () => void;
  rotateToken: () => void;
}

export const useProfileStore = create<ProfileState>()((set) => ({
  profile: {
    displayName: "Playground Developer",
    role: "developer",
    preferences: { theme: "dark", density: "comfortable" },
  },
  flags: { experimentalSync: false, demoMode: true },
  apiToken: "synthetic-api-token",
  sequence: 0,
  rotateDisplayName: () =>
    set((state) => ({
      profile: {
        ...state.profile,
        displayName: `Playground Developer ${state.sequence + 1}`,
      },
      sequence: state.sequence + 1,
    })),
  toggleExperimentalSync: () =>
    set((state) => ({
      flags: {
        ...state.flags,
        experimentalSync: !state.flags.experimentalSync,
      },
      sequence: state.sequence + 1,
    })),
  rotateToken: () =>
    set((state) => ({
      apiToken: `synthetic-api-token-${state.sequence + 1}`,
      sequence: state.sequence + 1,
    })),
}));

/**
 * Registers both playground stores. Cart Store is read-only; Profile Store
 * explicitly enables only `profile.displayName` and rejects blank values.
 */
export function createPlaygroundStateExtension(): ReactoCrownExtension {
  return createZustandStateExtension({
    name: "playground-zustand-state",
    redaction: { fields: ["customerEmail"] },
    stores: [
      {
        storeId: "playground-cart",
        name: "Cart Store",
        store: useCartStore,
        sensitivePaths: ["checkout.sessionSecret"],
      },
      {
        storeId: "playground-profile",
        name: "Profile Store",
        store: useProfileStore,
        sensitivePaths: ["apiToken"],
        edits: {
          enabled: true,
          allowedPaths: ["profile.displayName"],
          validate: ({ value }) => {
            if (typeof value === "string" && value.trim().length === 0) {
              return "Display name cannot be blank.";
            }
            if (value === "blocked-by-validator") {
              return "Rejected by the playground store validator.";
            }
            return null;
          },
        },
      },
    ],
  });
}

/** Runs rapid synchronous updates in one tick to demonstrate coalescing. */
export function burstCartSequence(count: number): void {
  for (let index = 0; index < count; index += 1) {
    useCartStore.setState((state) => ({ sequence: state.sequence + 1 }));
  }
}
