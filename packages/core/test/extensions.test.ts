import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type ServerMessage,
} from "@reactocrown/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createReactoCrown,
  type ExtensionContext,
  type ExtensionActionRequest,
  type ReactoCrownConfig,
  type Transport,
  type TransportFactory,
} from "../src/index";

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
      sessionId: "sess_ext_1",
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

function baseConfig(factory: TransportFactory, overrides: Partial<ReactoCrownConfig> = {}) {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_extension_pairing_secret",
    client: { name: "@reactocrown/react-native", version: "0.1.0" },
    consoleCapture: false,
    networkCapture: false,
    redaction: { builtInDefaults: true },
    reconnect: { enabled: false },
    random: () => 0.5,
    transportFactory: factory,
    ...overrides,
  } satisfies ReactoCrownConfig;
}

async function connect(
  client: ReturnType<typeof createReactoCrown>,
  factoryResult: ReturnType<typeof createFakeFactory>,
) {
  const promise = client.connect();
  await Promise.resolve();
  const fake = factoryResult.transports[0];
  if (!fake) {
    throw new Error("transport not created");
  }
  fake.open();
  fake.receive(welcome());
  await promise;
  return fake;
}

const clients: ReturnType<typeof createReactoCrown>[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) {
    client.disconnect();
  }
  vi.restoreAllMocks();
});

describe("@reactocrown/core extension lifecycle", () => {
  it("validates registration, contributes capabilities and isolates start errors", async () => {
    const factoryResult = createFakeFactory();
    const client = createReactoCrown(baseConfig(factoryResult.factory));
    clients.push(client);
    const start = vi.fn(() => undefined);
    const unregister = client.use({
      name: "state-ext",
      capabilities: ["state"],
      start,
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(() => client.use({ name: "state-ext" })).toThrow(/already registered/);
    expect(() => client.use({ name: "bad-cap", capabilities: ["unknown" as never] })).toThrow(
      /unknown capability/,
    );
    expect(() =>
      client.use({
        name: "bad-action",
        actions: ["unknown" as never],
        handleAction: () => ({ ok: true }),
      }),
    ).toThrow(/unknown action/);
    expect(() => client.use({ name: "missing-handler", actions: ["state.edit"] })).toThrow(
      /handleAction/,
    );
    const failing = vi.fn(() => {
      throw new Error("boom");
    });
    expect(() => client.use({ name: "failing", start: failing })).not.toThrow();
    unregister();
    unregister();
    client.use({ name: "cap-ext", capabilities: ["state"] });

    const fake = await connect(client, factoryResult);
    const hello = parseClientMessage(fake.sent[0]!);
    expect(hello.type).toBe("control.hello");
    if (hello.type === "control.hello") {
      expect(hello.payload.capabilities).toContain("state");
    }
  });

  it("rejects duplicate action ownership and supports re-registration safely", async () => {
    const factoryResult = createFakeFactory();
    const client = createReactoCrown(baseConfig(factoryResult.factory));
    clients.push(client);
    const first = client.use({
      name: "first",
      actions: ["state.resync"],
      handleAction: () => ({ ok: true }),
    });
    expect(() =>
      client.use({
        name: "second",
        actions: ["state.resync"],
        handleAction: () => ({ ok: true }),
      }),
    ).toThrow(/already registered by extension/);

    first();
    const replacementStart = vi.fn(() => undefined);
    const replacement = client.use({
      name: "first",
      start: replacementStart,
    });
    // Calling the old unregister again must not tear down the new registration.
    first();
    expect(replacementStart).toHaveBeenCalledTimes(1);
    replacement();
  });

  it("tears down async start results even when stopped before resolution", async () => {
    const factoryResult = createFakeFactory();
    const client = createReactoCrown(baseConfig(factoryResult.factory));
    clients.push(client);
    let resolveStart!: (teardown: () => void) => void;
    const lateTeardown = vi.fn();
    const unregister = client.use({
      name: "async-ext",
      start: () =>
        new Promise<void | (() => void)>((resolve) => {
          resolveStart = resolve;
        }),
    });
    unregister();
    resolveStart(lateTeardown);
    await Promise.resolve();
    await Promise.resolve();
    expect(lateTeardown).toHaveBeenCalledTimes(1);
  });

  it("keeps disabled mode completely inert for extensions", async () => {
    const factoryResult = createFakeFactory();
    const client = createReactoCrown(baseConfig(factoryResult.factory, { enabled: false }));
    const start = vi.fn();
    const handleAction = vi.fn();
    const unregister = client.use({
      name: "disabled-ext",
      capabilities: ["state"],
      actions: ["state.edit"],
      start,
      handleAction,
    });
    unregister();
    await client.connect();
    expect(start).not.toHaveBeenCalled();
    expect(handleAction).not.toHaveBeenCalled();
    expect(factoryResult.transports).toHaveLength(0);
  });

  it("sanitizes published state events and routes server actions to handlers", async () => {
    const factoryResult = createFakeFactory();
    const client = createReactoCrown(baseConfig(factoryResult.factory));
    clients.push(client);
    let capturedContext: ExtensionContext | null = null;
    const actions: ExtensionActionRequest[] = [];
    client.use({
      name: "publisher",
      capabilities: ["state"],
      actions: ["state.edit", "state.resync"],
      start(context) {
        capturedContext = context;
      },
      handleAction(action) {
        actions.push(action);
        if (action.type === "state.edit" && action.payload.path === "blocked") {
          return { ok: false, error: "blocked\nby policy with rc_extension_pairing_secret" };
        }
        return { ok: true, revision: 3 };
      },
    });
    const fake = await connect(client, factoryResult);
    const context = capturedContext as unknown as ExtensionContext;
    expect(context).toBeDefined();
    expect(context.capabilities).toContain("state");
    const snapshotId = context.publish({
      type: "state.snapshot",
      payload: {
        storeId: "store-1",
        name: "Store 1",
        revision: 1,
        snapshot: {
          password: "synthetic-password",
          note: "contains rc_extension_pairing_secret literal",
          nested: { visible: true },
        },
        editable: true,
        allowedPaths: ["nested.visible"],
      },
    });
    expect(snapshotId).not.toBeNull();
    expect(
      context.publish({
        type: "state.snapshot",
        payload: { storeId: "bad id!", name: "Bad", revision: 1, snapshot: null },
      }),
    ).toBeNull();
    expect(
      context.publish({
        type: "state.update",
        payload: {
          storeId: "store-1",
          revision: 2,
          changes: [{ path: "nested.visible", kind: "set", value: false, previous: true }],
        },
      }),
    ).not.toBeNull();
    await client.flush();
    const stateFrames = fake.sent
      .slice(1)
      .flatMap((frame) => {
        const message = parseClientMessage(frame);
        return message.type === "event.batch" ? message.payload.events : [];
      })
      .filter((event) => event.type.startsWith("state."));
    expect(stateFrames).toHaveLength(2);
    const encoded = JSON.stringify(stateFrames);
    expect(encoded).not.toContain("synthetic-password");
    expect(encoded).not.toContain("rc_extension_pairing_secret");
    expect(encoded).toContain("[redacted]");

    const before = fake.sent.length;
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.state_edit",
      id: "edit-1",
      timestamp: Date.now(),
      payload: {
        requestId: "edit-1",
        storeId: "store-1",
        path: "blocked",
        value: "x",
      },
    });
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.state_resync",
      id: "resync-1",
      timestamp: Date.now(),
      payload: { requestId: "resync-1" },
    });
    await Promise.resolve();
    expect(actions.map((action) => action.type)).toEqual(["state.edit", "state.resync"]);
    const results = fake.sent
      .slice(before)
      .map((frame) => parseClientMessage(frame))
      .filter((message) => message.type === "control.state_edit_result");
    expect(results).toHaveLength(1);
    if (results[0]?.type === "control.state_edit_result") {
      expect(results[0].payload.ok).toBe(false);
      expect(results[0].payload.error).not.toContain("\n");
      expect(results[0].payload.error).not.toContain("rc_extension_pairing_secret");
    }
  });

  it("returns an unsupported error when no extension owns an edit action", async () => {
    const factoryResult = createFakeFactory();
    const client = createReactoCrown(baseConfig(factoryResult.factory));
    clients.push(client);
    const fake = await connect(client, factoryResult);
    const before = fake.sent.length;
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.state_edit",
      id: "edit-missing-handler",
      timestamp: Date.now(),
      payload: {
        requestId: "edit-missing-handler",
        storeId: "store-1",
        path: "profile.displayName",
        value: "New",
      },
    });
    const results = fake.sent
      .slice(before)
      .map((frame) => parseClientMessage(frame))
      .filter((message) => message.type === "control.state_edit_result");
    expect(results).toHaveLength(1);
    if (results[0]?.type === "control.state_edit_result") {
      expect(results[0].payload.ok).toBe(false);
      expect(results[0].payload.error).toContain("not supported");
    }
  });
});
