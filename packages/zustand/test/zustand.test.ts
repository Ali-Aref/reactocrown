import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type ServerMessage,
} from "@reactocrown/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { create } from "zustand";
import {
  createReactoCrown,
  type ReactoCrownClient,
  type ReactoCrownConfig,
  type Transport,
  type TransportFactory,
} from "@reactocrown/core";
import { createZustandStateExtension, type ZustandStoreConfig } from "../src/index";

interface FakeTransport {
  transport: Transport;
  sent: string[];
  open(): void;
  receive(message: ServerMessage): void;
}

function createFakeFactory(): { factory: TransportFactory; transports: FakeTransport[] } {
  const transports: FakeTransport[] = [];
  return {
    transports,
    factory: () => {
      const sent: string[] = [];
      const transport: Transport = {
        connect: () => undefined,
        send: (data: string) => {
          sent.push(data);
        },
        close: () => undefined,
      };
      transports.push({
        transport,
        sent,
        open: () => transport.onOpen?.(),
        receive: (message) => transport.onMessage?.(serializeServerMessage(message)),
      });
      return transport;
    },
  };
}

function welcome(): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.welcome",
    id: "welcome-1",
    timestamp: Date.now(),
    payload: {
      sessionId: "sess_state_1",
      protocolVersion: PROTOCOL_VERSION,
      server: { name: "ReactoCrown", version: "0.1.0" },
      heartbeatIntervalMs: 15000,
      heartbeatTimeoutMs: 45000,
      maxFrameBytes: 256 * 1024,
      maxBatchEvents: 100,
      maxQueueEvents: 500,
      resume: false,
      capabilities: ["logs", "state"],
    },
  };
}

function stateEditMessage(
  requestId: string,
  storeId: string,
  path: string,
  value: string | number | boolean | null,
  expectedRevision?: number,
): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.state_edit",
    id: requestId,
    timestamp: Date.now(),
    payload: {
      requestId,
      storeId,
      path,
      value,
      ...(expectedRevision === undefined ? {} : { expectedRevision }),
    },
  };
}

function stateResyncMessage(requestId: string, storeId?: string): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.state_resync",
    id: requestId,
    timestamp: Date.now(),
    payload: { requestId, ...(storeId === undefined ? {} : { storeId }) },
  };
}

interface TestState {
  profile: {
    displayName: string;
    role: string;
    preferences: { theme: string };
  };
  sequence: number;
  apiToken: string;
  flags: { sync: boolean; demo: boolean };
  rotateName: () => void;
  bump: () => void;
  toggleSync: () => void;
  rotateToken: () => void;
}

function createTestStore(initialDisplayName = "Initial Developer") {
  return create<TestState>()((set) => ({
    profile: {
      displayName: initialDisplayName,
      role: "developer",
      preferences: { theme: "dark" },
    },
    sequence: 0,
    apiToken: "raw-api-token-secret",
    flags: { sync: false, demo: true },
    rotateName: () =>
      set((state) => ({
        profile: {
          ...state.profile,
          displayName: `Developer ${state.sequence + 1}`,
        },
        sequence: state.sequence + 1,
      })),
    bump: () => set((state) => ({ sequence: state.sequence + 1 })),
    toggleSync: () =>
      set((state) => ({
        flags: { ...state.flags, sync: !state.flags.sync },
        sequence: state.sequence + 1,
      })),
    rotateToken: () =>
      set((state) => ({
        apiToken: `raw-api-token-secret-${state.sequence + 1}`,
        sequence: state.sequence + 1,
      })),
  }));
}

interface TestStoreWithSensitive extends TestState {
  checkout: { sessionSecret: string; step: string };
}

function createCartStore() {
  return create<TestStoreWithSensitive>()((set) => ({
    profile: {
      displayName: "Cart Owner",
      role: "shopper",
      preferences: { theme: "light" },
    },
    checkout: { sessionSecret: "raw-cart-session-secret", step: "cart" },
    sequence: 0,
    apiToken: "unused",
    flags: { sync: false, demo: true },
    rotateName: () => undefined,
    bump: () => set((state) => ({ sequence: state.sequence + 1 })),
    toggleSync: () => undefined,
    rotateToken: () =>
      set((state) => ({
        checkout: {
          ...state.checkout,
          sessionSecret: `raw-cart-session-secret-${state.sequence + 1}`,
        },
      })),
  }));
}

function baseClientConfig(transportFactory: TransportFactory): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_state_test_pairing_token",
    client: { name: "@reactocrown/react-native", version: "0.1.0", platform: "android" },
    consoleCapture: false,
    networkCapture: false,
    reconnect: { enabled: false },
    random: () => 0.5,
    transportFactory,
  };
}

async function connectWithExtension(
  extension: ReturnType<typeof createZustandStateExtension>,
): Promise<{
  client: ReactoCrownClient;
  transport: FakeTransport;
  unregister: () => void;
}> {
  const { factory, transports } = createFakeFactory();
  const client = createReactoCrown(baseClientConfig(factory));
  const unregister = client.use(extension);
  const connectPromise = client.connect();
  await Promise.resolve();
  const transport = transports[0];
  if (!transport) {
    throw new Error("transport not created");
  }
  transport.open();
  transport.receive(welcome());
  await connectPromise;
  return { client, transport, unregister };
}

interface ParsedSent {
  events: Array<Record<string, unknown>>;
  results: Extract<ReturnType<typeof parseClientMessage>, { type: "control.state_edit_result" }>[];
  hello?: Extract<ReturnType<typeof parseClientMessage>, { type: "control.hello" }>;
}

function parseSent(sent: readonly string[]): ParsedSent {
  const parsed: ParsedSent = { events: [], results: [] };
  for (const frame of sent) {
    const message = parseClientMessage(frame);
    if (message.type === "event.batch") {
      for (const event of message.payload.events) {
        parsed.events.push(event as unknown as Record<string, unknown>);
      }
    } else if (message.type === "control.state_edit_result") {
      parsed.results.push(message);
    } else if (message.type === "control.hello") {
      parsed.hello = message;
    }
  }
  return parsed;
}

function stateEvents(
  sent: readonly string[],
  type?: "state.snapshot" | "state.update",
): Array<{ type: string; payload: Record<string, unknown> }> {
  return parseSent(sent)
    .events.filter(
      (event) =>
        typeof event.type === "string" &&
        event.type.startsWith("state.") &&
        (type === undefined || event.type === type),
    )
    .map((event) => ({
      type: event.type as string,
      payload: event.payload as Record<string, unknown>,
    }));
}

async function settle(client: ReactoCrownClient): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await client.flush();
}

const extensionsToClean: ReactoCrownClient[] = [];

afterEach(() => {
  for (const client of extensionsToClean.splice(0)) {
    client.disconnect();
  }
});

function makeExtension(
  store: ReturnType<typeof createTestStore> | ReturnType<typeof createCartStore>,
  overrides: Partial<ZustandStoreConfig> = {},
) {
  return createZustandStateExtension({
    name: "test-zustand-state",
    stores: [
      {
        storeId: "profile-store",
        name: "Profile Store",
        store,
        sensitivePaths: ["apiToken", "checkout.sessionSecret"],
        edits: {
          enabled: true,
          allowedPaths: ["profile.displayName"],
          validate: ({ value }) =>
            value === "blocked-by-validator" ? "Rejected by store validator." : null,
        },
        ...overrides,
      },
    ],
  });
}

describe("@reactocrown/zustand state extension", () => {
  it("publishes redacted snapshots, advertises capability and coalesces rapid updates", async () => {
    const cart = createCartStore();
    const profile = createTestStore();
    const extension = createZustandStateExtension({
      name: "test-zustand-state",
      redaction: { fields: ["customerEmail"], builtInDefaults: true },
      stores: [
        {
          storeId: "cart-store",
          name: "Cart Store",
          store: cart,
          sensitivePaths: ["checkout.sessionSecret"],
        },
        {
          storeId: "profile-store",
          name: "Profile Store",
          store: profile,
          sensitivePaths: ["apiToken"],
          edits: { enabled: true, allowedPaths: ["profile.displayName"] },
        },
      ],
    });
    const { client, transport } = await connectWithExtension(extension);
    extensionsToClean.push(client);
    await settle(client);

    const parsed = parseSent(transport.sent);
    expect(parsed.hello?.payload.capabilities).toContain("state");
    const encodedEvents = JSON.stringify(parseSent(transport.sent).events);
    expect(encodedEvents).not.toContain("raw-cart-session-secret");
    expect(encodedEvents).not.toContain("raw-api-token-secret");
    expect(encodedEvents).not.toContain("rc_state_test_pairing_token");

    const snapshots = stateEvents(transport.sent, "state.snapshot");
    const cartSnapshot = snapshots.find((event) => event.payload.storeId === "cart-store");
    expect(cartSnapshot?.payload).toMatchObject({
      storeId: "cart-store",
      name: "Cart Store",
      editable: false,
      truncated: false,
    });
    expect(cartSnapshot?.payload.allowedPaths).toBeUndefined();
    const cartValue = cartSnapshot?.payload.snapshot as {
      checkout: { sessionSecret: string };
      apiToken: string;
    };
    expect(cartValue.checkout.sessionSecret).toBe("[redacted]");

    const profileSnapshot = snapshots.find((event) => event.payload.storeId === "profile-store");
    expect(profileSnapshot?.payload).toMatchObject({
      storeId: "profile-store",
      editable: true,
      allowedPaths: ["profile.displayName"],
    });
    expect((profileSnapshot?.payload.snapshot as { apiToken: string }).apiToken).toBe("[redacted]");

    const before = transport.sent.length;
    for (let index = 0; index < 15; index += 1) {
      cart.setState((state) => ({ sequence: state.sequence + 1 }));
    }
    await settle(client);
    const newFrames = transport.sent.slice(before);
    const updates = stateEvents(newFrames, "state.update");
    expect(updates).toHaveLength(1);
    expect(updates[0]?.payload.storeId).toBe("cart-store");
    expect(updates[0]?.payload.changes).toEqual([
      { path: "sequence", kind: "set", previous: 0, value: 15 },
    ]);
    const allCartSnapshots = stateEvents(transport.sent, "state.snapshot").filter(
      (event) => event.payload.storeId === "cart-store",
    );
    const lastSnapshotRevision = allCartSnapshots[allCartSnapshots.length - 1]?.payload
      .revision as number;
    expect(updates[0]?.payload.revision).toBe(lastSnapshotRevision + 1);

    // Rotating masked sensitive values does not leak them or emit noisy diffs.
    const beforeSecrets = transport.sent.length;
    cart.getState().rotateToken();
    await settle(client);
    const secretFrames = transport.sent.slice(beforeSecrets);
    expect(JSON.stringify(secretFrames)).not.toContain("raw-cart-session-secret");
    expect(secretFrames).toHaveLength(0);

    // Nested changes and deletions are represented as path diffs.
    const beforeNested = transport.sent.length;
    cart.setState((state) => ({
      checkout: { ...state.checkout, step: "payment" },
    }));
    await settle(client);
    const nestedUpdate = stateEvents(transport.sent.slice(beforeNested), "state.update")[0];
    expect(nestedUpdate?.payload.changes).toEqual([
      { path: "checkout.step", kind: "set", previous: "cart", value: "payment" },
    ]);

    // Reconnect sends fresh snapshots rather than only stale queued updates.
    const beforeResync = transport.sent.length;
    transport.receive(stateResyncMessage("resync-1", "profile-store"));
    await settle(client);
    const resyncSnapshots = stateEvents(transport.sent.slice(beforeResync), "state.snapshot");
    expect(resyncSnapshots).toHaveLength(1);
    expect(resyncSnapshots[0]?.payload.storeId).toBe("profile-store");
    const resyncRevision = resyncSnapshots[0]?.payload.revision as number;
    expect(resyncRevision).toBeGreaterThan(profileSnapshot?.payload.revision as number);
  });

  it("falls back to a replacement snapshot when a diff exceeds change bounds", async () => {
    const store = createTestStore();
    const extension = createZustandStateExtension({
      name: "bounded-diff-state",
      stores: [
        {
          storeId: "profile-store",
          name: "Profile Store",
          store,
          maxChangesPerUpdate: 1,
          sensitivePaths: ["apiToken"],
        },
      ],
    });
    const { client, transport } = await connectWithExtension(extension);
    extensionsToClean.push(client);
    await settle(client);
    const before = transport.sent.length;
    store.setState((state) => ({
      profile: { ...state.profile, displayName: "Bounded", role: "reviewer" },
      flags: { ...state.flags, sync: true },
    }));
    await settle(client);
    const frames = transport.sent.slice(before);
    expect(stateEvents(frames, "state.update")).toHaveLength(0);
    const replacement = stateEvents(frames, "state.snapshot");
    expect(replacement).toHaveLength(1);
    expect(replacement[0]?.payload.storeId).toBe("profile-store");
    expect((replacement[0]?.payload.snapshot as TestState).profile.displayName).toBe("Bounded");
  });

  it("applies only allowlisted edits and returns bounded results without losing actions", async () => {
    const store = createTestStore();
    const extension = makeExtension(store);
    const { client, transport } = await connectWithExtension(extension);
    extensionsToClean.push(client);
    await settle(client);
    const before = transport.sent.length;
    const latestSnapshot = stateEvents(transport.sent, "state.snapshot").at(-1);
    const revision = latestSnapshot?.payload.revision as number;
    transport.receive(
      stateEditMessage("edit-1", "profile-store", "profile.displayName", "Edited Name", revision),
    );
    await settle(client);

    expect(store.getState().profile.displayName).toBe("Edited Name");
    expect(typeof store.getState().rotateName).toBe("function");
    expect(store.getState().profile.preferences).toEqual({ theme: "dark" });
    const frames = transport.sent.slice(before);
    const results = parseSent(frames).results;
    expect(results).toHaveLength(1);
    expect(results[0]?.payload).toMatchObject({
      requestId: "edit-1",
      storeId: "profile-store",
      path: "profile.displayName",
      ok: true,
    });
    expect(results[0]?.payload.revision).toBe(revision + 1);
    const update = stateEvents(frames, "state.update")[0];
    expect(update?.payload.changes).toEqual([
      {
        path: "profile.displayName",
        kind: "set",
        previous: "Initial Developer",
        value: "Edited Name",
      },
    ]);
    // Batch with the state.update is sent before the correlated control result.
    const firstResultIndex = frames.findIndex(
      (frame) => parseClientMessage(frame).type === "control.state_edit_result",
    );
    const updateIndex = frames.findIndex((frame) => {
      const message = parseClientMessage(frame);
      return (
        message.type === "event.batch" &&
        message.payload.events.some((event) => event.type === "state.update")
      );
    });
    expect(updateIndex).toBeGreaterThanOrEqual(0);
    expect(updateIndex).toBeLessThan(firstResultIndex);
  });

  it("rejects disabled, disallowed, sensitive, stale, invalid and validator-failing edits", async () => {
    const cart = createCartStore();
    const profile = createTestStore();
    const extension = createZustandStateExtension({
      name: "guarded-state",
      stores: [
        { storeId: "cart-store", name: "Cart Store", store: cart, sensitivePaths: ["apiToken"] },
        {
          storeId: "profile-store",
          name: "Profile Store",
          store: profile,
          sensitivePaths: ["apiToken"],
          edits: {
            enabled: true,
            allowedPaths: ["profile.displayName", "apiToken"],
            validate: ({ value }) =>
              value === "blocked-by-validator" ? "Rejected by store validator." : null,
          },
        },
      ],
    });
    const { client, transport } = await connectWithExtension(extension);
    extensionsToClean.push(client);
    await settle(client);
    const snapshot = stateEvents(transport.sent, "state.snapshot")
      .filter((event) => event.payload.storeId === "profile-store")
      .at(-1);
    const revision = snapshot?.payload.revision as number;
    expect(revision).toBeGreaterThan(1);

    const cases: Array<{
      requestId: string;
      message: ServerMessage;
      expected: string;
    }> = [
      {
        requestId: "edit-disabled-store",
        message: stateEditMessage("edit-disabled-store", "cart-store", "sequence", 5, 1),
        expected: "disabled",
      },
      {
        requestId: "edit-not-allowlisted",
        message: stateEditMessage(
          "edit-not-allowlisted",
          "profile-store",
          "profile.role",
          "admin",
          revision,
        ),
        expected: "not editable",
      },
      {
        requestId: "edit-sensitive",
        message: stateEditMessage(
          "edit-sensitive",
          "profile-store",
          "apiToken",
          "new-token",
          revision,
        ),
        expected: "Sensitive",
      },
      {
        requestId: "edit-wrong-type",
        message: stateEditMessage(
          "edit-wrong-type",
          "profile-store",
          "profile.displayName",
          42,
          revision,
        ),
        expected: "type",
      },
      {
        requestId: "edit-stale",
        message: stateEditMessage(
          "edit-stale",
          "profile-store",
          "profile.displayName",
          "Stale",
          revision - 1,
        ),
        expected: "changed since",
      },
      {
        requestId: "edit-validator",
        message: stateEditMessage(
          "edit-validator",
          "profile-store",
          "profile.displayName",
          "blocked-by-validator",
          revision,
        ),
        expected: "validator",
      },
      {
        requestId: "edit-missing-store",
        message: stateEditMessage(
          "edit-missing-store",
          "missing-store",
          "profile.displayName",
          "Nope",
          revision,
        ),
        expected: "not found",
      },
    ];

    const before = transport.sent.length;
    for (const item of cases) {
      transport.receive(item.message);
    }
    await settle(client);
    expect(profile.getState().profile.displayName).toBe("Initial Developer");
    expect(cart.getState().sequence).toBe(0);
    const results = parseSent(transport.sent.slice(before)).results;
    expect(results).toHaveLength(cases.length);
    for (const item of cases) {
      const result = results.find((entry) => entry.payload.requestId === item.requestId);
      expect(result?.payload.ok, item.requestId).toBe(false);
      expect(result?.payload.error?.toLowerCase(), item.requestId).toContain(
        item.expected.toLowerCase(),
      );
      expect(result?.payload.error?.length ?? 0).toBeLessThanOrEqual(256);
    }
    // Rejected edits must not publish state updates.
    expect(stateEvents(transport.sent.slice(before), "state.update")).toHaveLength(0);
    expect(JSON.stringify(transport.sent)).not.toContain("raw-api-token-secret");
  });

  it("stops publishing and unsubscribes every store on teardown", async () => {
    const one = createTestStore();
    const two = createCartStore();
    const extension = createZustandStateExtension({
      name: "teardown-state",
      stores: [
        { storeId: "one", name: "One", store: one },
        { storeId: "two", name: "Two", store: two },
      ],
    });
    const { client, transport, unregister } = await connectWithExtension(extension);
    extensionsToClean.push(client);
    await settle(client);
    expect(stateEvents(transport.sent, "state.snapshot")).toHaveLength(4);

    unregister();
    unregister();
    const before = transport.sent.length;
    one.getState().bump();
    two.setState((state) => ({ sequence: state.sequence + 5 }));
    await settle(client);
    expect(transport.sent.slice(before)).toHaveLength(0);

    // Server action after teardown is rejected as unsupported, not executed.
    transport.receive(
      stateEditMessage("edit-after-teardown", "one", "profile.displayName", "Nope"),
    );
    await settle(client);
    const results = parseSent(transport.sent.slice(before)).results;
    expect(results).toHaveLength(1);
    expect(results[0]?.payload).toMatchObject({
      requestId: "edit-after-teardown",
      ok: false,
    });
    expect(one.getState().profile.displayName).toBe("Initial Developer");
  });

  it("rejects invalid developer configuration early", () => {
    const store = createTestStore();
    expect(() =>
      createZustandStateExtension({
        stores: [{ storeId: "bad id!", name: "Bad", store }],
      }),
    ).toThrow(/storeId/);
    expect(() =>
      createZustandStateExtension({
        stores: [
          { storeId: "same", name: "One", store },
          { storeId: "same", name: "Two", store },
        ],
      }),
    ).toThrow(/Duplicate/);
    expect(() =>
      createZustandStateExtension({
        stores: [
          {
            storeId: "edit-no-paths",
            name: "Edits",
            store,
            edits: { enabled: true, allowedPaths: [] },
          },
        ],
      }),
    ).toThrow(/allowedPaths/);
    expect(() =>
      createZustandStateExtension({
        stores: [
          {
            storeId: "bad-path",
            name: "Bad Path",
            store,
            sensitivePaths: ["a..b"],
          },
        ],
      }),
    ).toThrow(/invalid state path/);
    expect(() =>
      createZustandStateExtension({
        stores: [
          {
            storeId: "too-many-paths",
            name: "Too Many",
            store,
            edits: {
              enabled: true,
              allowedPaths: Array.from({ length: 20 }, (_, index) => `profile.p${index}`),
            },
          },
        ],
      }),
    ).toThrow(/exceeds/);
  });
});
