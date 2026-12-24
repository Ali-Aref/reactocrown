import AsyncStorage from "@react-native-async-storage/async-storage";
import { createStorageExtension, type ReactoCrownExtension } from "@reactocrown/core";
import { createAsyncStorageProvider } from "@reactocrown/async-storage";
import { createMmkvStorageProvider } from "@reactocrown/mmkv";
import { createMMKV } from "react-native-mmkv";

export const PLAYGROUND_MMKV_PROVIDER_ID = "playground-mmkv";
export const PLAYGROUND_ASYNC_PROVIDER_ID = "playground-async-storage";

export const PLAYGROUND_MMKV_KEYS = {
  welcome: "playground.welcome",
  retryCount: "playground.retryCount",
  darkMode: "playground.darkMode",
  config: "playground.config",
  note: "playground.note",
  apiToken: "playground.apiToken",
  large: "playground.large",
  binary: "playground.binary",
  extra: "playground.extra",
} as const;

export const PLAYGROUND_ASYNC_KEYS = {
  profile: "@playground/profile",
  note: "@playground/note",
  password: "@playground/password",
  large: "@playground/large",
} as const;

export const PLAYGROUND_MMKV_MUTATION_KEYS = [
  PLAYGROUND_MMKV_KEYS.note,
  PLAYGROUND_MMKV_KEYS.retryCount,
  PLAYGROUND_MMKV_KEYS.darkMode,
  PLAYGROUND_MMKV_KEYS.extra,
] as const;

type PlaygroundMmkv = ReturnType<typeof createMMKV>;

let mmkvInstance: PlaygroundMmkv | null = null;
let seedSequence = 0;

function getPlaygroundMmkv(): PlaygroundMmkv {
  if (!mmkvInstance) {
    // One explicitly named instance; no unrelated MMKV stores are registered.
    mmkvInstance = createMMKV({ id: "playground-mmkv" });
  }
  return mmkvInstance;
}

function largeSyntheticValue(prefix: string, repeat: number): string {
  return `${prefix} · ${Array.from(
    { length: repeat },
    (_, index) => `synthetic-segment-${String(index + 1).padStart(4, "0")}`,
  ).join(" ")}`;
}

function binarySample(): ArrayBuffer {
  const bytes = new Uint8Array(64);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = index;
  }
  return bytes.buffer;
}

/**
 * Populates synthetic keys in the explicitly registered MMKV instance and the
 * default AsyncStorage implementation. Only fictional values are used.
 */
export async function seedPlaygroundStorage(options: { force?: boolean } = {}): Promise<void> {
  const mmkv = getPlaygroundMmkv();
  const force = options.force === true;
  seedSequence += force ? 1 : 0;
  const suffix = seedSequence > 0 ? ` #${seedSequence}` : "";

  const seedMmkv = (key: string, write: () => void) => {
    if (force || !mmkv.contains(key)) {
      write();
    }
  };

  seedMmkv(PLAYGROUND_MMKV_KEYS.welcome, () =>
    mmkv.set(
      PLAYGROUND_MMKV_KEYS.welcome,
      "Synthetic ReactoCrown playground profile stored in MMKV",
    ),
  );
  seedMmkv(PLAYGROUND_MMKV_KEYS.retryCount, () => mmkv.set(PLAYGROUND_MMKV_KEYS.retryCount, 3));
  seedMmkv(PLAYGROUND_MMKV_KEYS.darkMode, () => mmkv.set(PLAYGROUND_MMKV_KEYS.darkMode, true));
  seedMmkv(PLAYGROUND_MMKV_KEYS.config, () =>
    mmkv.set(
      PLAYGROUND_MMKV_KEYS.config,
      JSON.stringify({
        currency: "USD",
        expressCheckout: true,
        theme: "dark",
        synthetic: true,
        nested: { refreshSeconds: 30, flags: ["logs", "network", "storage"] },
      }),
    ),
  );
  seedMmkv(PLAYGROUND_MMKV_KEYS.note, () =>
    mmkv.set(PLAYGROUND_MMKV_KEYS.note, `Editable synthetic note${suffix}`),
  );
  seedMmkv(PLAYGROUND_MMKV_KEYS.apiToken, () =>
    mmkv.set(PLAYGROUND_MMKV_KEYS.apiToken, `synthetic-mmkv-api-token-secret${suffix}`),
  );
  seedMmkv(PLAYGROUND_MMKV_KEYS.large, () =>
    mmkv.set(PLAYGROUND_MMKV_KEYS.large, largeSyntheticValue("Synthetic large MMKV value", 900)),
  );
  seedMmkv(PLAYGROUND_MMKV_KEYS.binary, () =>
    mmkv.set(PLAYGROUND_MMKV_KEYS.binary, binarySample()),
  );

  const seedAsync = async (key: string, value: string) => {
    if (force) {
      await AsyncStorage.setItem(key, value);
      return;
    }
    const existing = await AsyncStorage.getItem(key);
    if (existing === null) {
      await AsyncStorage.setItem(key, value);
    }
  };
  await seedAsync(
    PLAYGROUND_ASYNC_KEYS.profile,
    JSON.stringify({
      displayName: "Synthetic Tester",
      roles: ["developer"],
      darkMode: true,
      synthetic: true,
    }),
  );
  await seedAsync(PLAYGROUND_ASYNC_KEYS.note, `Synthetic AsyncStorage note${suffix}`);
  await seedAsync(PLAYGROUND_ASYNC_KEYS.password, `synthetic-async-password-secret${suffix}`);
  await seedAsync(
    PLAYGROUND_ASYNC_KEYS.large,
    largeSyntheticValue("Synthetic large AsyncStorage payload", 650),
  );
}

/** App-side updates so live inspection shows changed values from the app. */
export async function updatePlaygroundStorageValues(): Promise<void> {
  const mmkv = getPlaygroundMmkv();
  seedSequence += 1;
  mmkv.set(PLAYGROUND_MMKV_KEYS.note, `Editable synthetic note #${seedSequence}`);
  mmkv.set(PLAYGROUND_MMKV_KEYS.retryCount, 3 + (seedSequence % 5));
  mmkv.set(PLAYGROUND_MMKV_KEYS.darkMode, seedSequence % 2 === 0);
  await AsyncStorage.setItem(
    PLAYGROUND_ASYNC_KEYS.note,
    `Synthetic AsyncStorage note #${seedSequence}`,
  );
}

export async function rotatePlaygroundStorageSecrets(): Promise<void> {
  const mmkv = getPlaygroundMmkv();
  seedSequence += 1;
  mmkv.set(PLAYGROUND_MMKV_KEYS.apiToken, `synthetic-mmkv-api-token-secret-${seedSequence}`);
  await AsyncStorage.setItem(
    PLAYGROUND_ASYNC_KEYS.password,
    `synthetic-async-password-secret-${seedSequence}`,
  );
}

export function addPlaygroundStorageExtraKey(): string {
  const mmkv = getPlaygroundMmkv();
  seedSequence += 1;
  const value = `Synthetic extra key value #${seedSequence}`;
  mmkv.set(PLAYGROUND_MMKV_KEYS.extra, value);
  return value;
}

export interface PlaygroundStorageExtensionOptions {
  /** Mutations stay disabled unless explicitly enabled on the next connect. */
  mutationsEnabled: boolean;
}

/**
 * Registers the actual playground MMKV instance plus the default AsyncStorage
 * implementation. Only the MMKV provider can opt into allowlisted mutations
 * for synthetic playground keys; AsyncStorage remains read-only.
 */
export function createPlaygroundStorageExtension(
  options: PlaygroundStorageExtensionOptions,
): ReactoCrownExtension {
  const mmkv = getPlaygroundMmkv();
  const mmkvProvider = createMmkvStorageProvider({
    providerId: PLAYGROUND_MMKV_PROVIDER_ID,
    name: "Playground MMKV",
    instance: mmkv,
    sensitivity: { sensitiveKeys: ["apiToken", "password", "secret"] },
    mutations: {
      enabled: options.mutationsEnabled,
      allowedKeys: [...PLAYGROUND_MMKV_MUTATION_KEYS],
      allowedValueTypes: ["string", "number", "boolean"],
      allowAdd: true,
      allowEdit: true,
      allowDelete: true,
      allowClear: true,
    },
  });
  const asyncProvider = createAsyncStorageProvider({
    providerId: PLAYGROUND_ASYNC_PROVIDER_ID,
    name: "AsyncStorage (default)",
    storage: AsyncStorage,
    sensitivity: { sensitiveKeys: ["password", "token", "secret"] },
  });
  return createStorageExtension({
    name: "playground-storage",
    providers: [mmkvProvider, asyncProvider],
    redaction: { fields: ["customerEmail"] },
  });
}
