import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type ServerMessage,
} from "@reactocrown/protocol";
import { describe, expect, it } from "vitest";
import {
  createReactoCrown,
  createStorageExtension,
  type ExtensionActionOutcome,
  type ExtensionActionRequest,
  type ExtensionContext,
  type ReactoCrownConfig,
  type StorageAdapterEntry,
  type StorageProviderAdapter,
  type Transport,
  type TransportFactory,
} from "../src/index";

function memoryProvider(
  options: {
    providerId?: string;
    name?: string;
    values?: Record<string, unknown>;
    mutations?: StorageProviderAdapter["mutations"];
    sensitiveKeys?: string[];
  } = {},
): StorageProviderAdapter & {
  values: Map<string, unknown>;
  readCalls: string[];
  listCalls: number;
} {
  const values = new Map<string, unknown>(Object.entries(options.values ?? {}));
  const readCalls: string[] = [];
  const provider = {
    providerId: options.providerId ?? "provider-a",
    name: options.name ?? "Memory Storage",
    adapter: "mmkv" as const,
    readableTypes: ["string", "number", "boolean", "buffer"] as const,
    writableTypes: ["string", "number", "boolean"] as const,
    sensitivity: { sensitiveKeys: options.sensitiveKeys ?? [] },
    mutations: options.mutations,
    values,
    readCalls,
    listCalls: 0,
    listKeys(): string[] {
      provider.listCalls += 1;
      return Array.from(values.keys());
    },
    readEntry(key: string, readOptions: { maxBytes: number }): StorageAdapterEntry | null {
      readCalls.push(key);
      if (!values.has(key)) {
        return null;
      }
      const value = values.get(key);
      if (value instanceof ArrayBuffer) {
        return { type: "buffer", value: "AQID", sizeBytes: value.byteLength, truncated: false };
      }
      if (typeof value === "string") {
        const truncated = value.length > readOptions.maxBytes;
        return {
          type: "string",
          value: truncated ? value.slice(0, readOptions.maxBytes) : value,
          sizeBytes: value.length,
          truncated,
        };
      }
      if (typeof value === "number") {
        return { type: "number", value, sizeBytes: String(value).length, truncated: false };
      }
      if (typeof value === "boolean") {
        return { type: "boolean", value, sizeBytes: value ? 4 : 5, truncated: false };
      }
      if (value && typeof value === "object") {
        return { type: "json" as never, value: value as never, sizeBytes: 10, truncated: false };
      }
      return {
        type: "unsupported",
        value: "[Unsupported storage value]",
        sizeBytes: 0,
        unsupportedReason: "unsupported_type",
      };
    },
    writeEntry(key: string, _type: string, value: unknown) {
      values.set(key, value);
    },
    deleteEntry(key: string) {
      values.delete(key);
    },
    clearEntries() {
      values.clear();
    },
  };
  return provider as unknown as StorageProviderAdapter & {
    values: Map<string, unknown>;
    readCalls: string[];
    listCalls: number;
  };
}

function createFakeTransport(): {
  factory: TransportFactory;
  sent: string[];
  fake: { receive: (message: ServerMessage) => void; open: () => void };
} {
  const sent: string[] = [];
  let transport: Transport | null = null;
  return {
    sent,
    factory: () => {
      transport = {
        connect: () => undefined,
        send: (data: string) => sent.push(data),
        close: () => undefined,
      };
      return transport;
    },
    fake: {
      open: () => transport?.onOpen?.(),
      receive: (message) => transport?.onMessage?.(serializeServerMessage(message)),
    },
  };
}

function baseConfig(factory: TransportFactory): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_storage_pairing_secret",
    client: { name: "@reactocrown/react-native", version: "0.1.0" },
    consoleCapture: false,
    networkCapture: false,
    redaction: { builtInDefaults: true },
    reconnect: { enabled: false },
    random: () => 0.5,
    transportFactory: factory,
  };
}

function action(
  type: "storage.list" | "storage.get" | "storage.mutate",
  payload: Record<string, unknown>,
): ExtensionActionRequest {
  return { type, payload } as unknown as ExtensionActionRequest;
}

function unwrapOk(outcome: ExtensionActionOutcome | undefined) {
  if (!outcome || !outcome.ok) {
    throw new Error(`expected ok outcome, got ${outcome ? outcome.error : "undefined"}`);
  }
  return outcome;
}

describe("createStorageExtension", () => {
  it("validates provider configuration and keeps mutations disabled by default", () => {
    expect(() => createStorageExtension({ providers: [] })).toThrow(/at least one/);
    expect(() =>
      createStorageExtension({
        providers: [memoryProvider({ providerId: "dup" }), memoryProvider({ providerId: "dup" })],
      }),
    ).toThrow(/Duplicate storage providerId/);
    expect(() =>
      createStorageExtension({
        providers: [
          memoryProvider({
            providerId: "bad-mutation",
            mutations: {
              enabled: true,
              allowAdd: true,
              allowedKeys: ["a"],
              allowedValueTypes: ["string"],
            },
          }),
        ],
      }),
    ).not.toThrow();
    const extension = createStorageExtension({
      providers: [
        memoryProvider({
          providerId: "ignored",
          mutations: { allowEdit: true, allowedKeys: ["a"], allowedValueTypes: ["string"] },
        }),
      ],
    });
    const published: unknown[] = [];
    const context = {
      clientInfo: { name: "test", version: "0.1.0" },
      capabilities: ["storage"],
      status: () => ({}),
      publish: (event: unknown) => {
        published.push(event);
        return "evt";
      },
      info: () => undefined,
    } as unknown as ExtensionContext;
    extension.start?.(context);
    expect(published).toHaveLength(1);
    const payload = (published[0] as { payload: Record<string, unknown> }).payload;
    expect(payload.mutationsEnabled).toBe(false);
    expect(payload.canEdit).toBe(false);
    expect(payload.allowedKeys).toEqual([]);
    expect(payload.readableTypes).toEqual(["string", "number", "boolean", "buffer"]);
  });

  it("lists keys lazily with pagination, search, masking, bounds and provider isolation", async () => {
    const values: Record<string, unknown> = {};
    for (let index = 0; index < 30; index += 1) {
      values[`key-${String(index).padStart(2, "0")}`] = `value-${index}`;
    }
    values["secret-token"] = "synthetic-secret-value";
    values["large"] = "x".repeat(5000);
    values["unsupported"] = { weird: true };
    values["flag"] = true;
    values["count"] = 42;
    values["data"] = new ArrayBuffer(4);
    const providerA = memoryProvider({ providerId: "provider-a", values });
    const providerB = memoryProvider({
      providerId: "provider-b",
      values: { "other-key": "other-value" },
    });
    const extension = createStorageExtension({
      providers: [providerA, providerB],
      redaction: { secrets: ["synthetic-literal-secret"], builtInDefaults: true },
    });
    const published: string[] = [];
    const context = {
      clientInfo: { name: "test", version: "0.1.0" },
      capabilities: ["storage"],
      status: () => ({}),
      publish: (event: { type: string }) => {
        published.push(event.type);
        return "evt";
      },
      info: () => undefined,
    } as unknown as ExtensionContext;
    extension.start?.(context);
    expect(published).toEqual(["storage.provider", "storage.provider"]);
    expect(providerA.listCalls).toBe(0);
    expect(providerA.readCalls).toEqual([]);

    const first = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", { requestId: "req-1", providerId: "provider-a", limit: 10 }),
        context,
      ),
    );
    expect(first.list?.providerId).toBe("provider-a");
    expect(first.list?.keys).toHaveLength(10);
    expect(first.list?.totalKeys).toBe(36);
    expect(first.list?.hasMore).toBe(true);
    expect(first.list?.nextOffset).toBe(10);
    expect(providerA.readCalls).toHaveLength(10);
    expect(providerA.readCalls).not.toContain("other-key");

    const search = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", { requestId: "req-2", providerId: "provider-a", search: "key-1" }),
        context,
      ),
    );
    expect(search.list?.matchedKeys).toBe(10);
    expect(search.list?.keys.every((row) => row.key.startsWith("key-1"))).toBe(true);

    const next = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", {
          requestId: "req-3",
          providerId: "provider-a",
          offset: 10,
          limit: 25,
        }),
        context,
      ),
    );
    expect(next.list?.keys).toHaveLength(25);
    expect(next.list?.hasMore).toBe(true);
    expect(next.list?.nextOffset).toBe(35);

    const all = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", {
          requestId: "req-4",
          providerId: "provider-a",
          limit: 50,
        }),
        context,
      ),
    );
    const byKey = new Map(all.list?.keys.map((row) => [row.key, row]));
    expect(byKey.get("secret-token")).toMatchObject({
      type: "string",
      masked: true,
      preview: "[redacted]",
      sizeBytes: 22,
    });
    expect(byKey.get("large")).toMatchObject({ type: "string", truncated: true, sizeBytes: 5000 });
    expect(byKey.get("unsupported")).toMatchObject({
      type: "unsupported",
      unsupportedReason: "unsupported_type",
    });
    expect(byKey.get("flag")).toMatchObject({ type: "boolean", preview: "true" });
    expect(byKey.get("count")).toMatchObject({ type: "number", preview: "42" });
    expect(byKey.get("data")).toMatchObject({ type: "buffer", preview: "[buffer 4 bytes]" });
    expect(JSON.stringify(all)).not.toContain("synthetic-secret-value");

    const isolated = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", { requestId: "req-5", providerId: "provider-b" }),
        context,
      ),
    );
    expect(isolated.list?.keys.map((row) => row.key)).toEqual(["other-key"]);
    const missing = await extension.handleAction?.(
      action("storage.list", { requestId: "req-6", providerId: "nope" }),
      context,
    );
    expect(missing).toEqual({ ok: false, error: "Storage provider was not found." });
  });

  it("fetches details lazily with redaction, masking, truncation and type preservation", async () => {
    const provider = memoryProvider({
      values: {
        note: "hello world",
        retry: 3,
        enabled: true,
        secretToken: "raw-secret-value",
        config: JSON.stringify({ user: "demo", password: "nested-secret", token: "abc" }),
        large: "y".repeat(40 * 1024),
        binary: new ArrayBuffer(8),
        weird: { unsupported: true },
      },
      sensitiveKeys: ["secret"],
    });
    const extension = createStorageExtension({
      providers: [provider],
      maxValueBytes: 32 * 1024,
      redaction: { secrets: ["literal-pairing-secret"], builtInDefaults: true },
    });
    const context = {
      clientInfo: { name: "test", version: "0.1.0" },
      capabilities: ["storage"],
      status: () => ({}),
      publish: () => "evt",
      info: () => undefined,
    } as unknown as ExtensionContext;
    extension.start?.(context);

    const stringDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-1", providerId: "provider-a", key: "note" }),
        context,
      ),
    );
    expect(stringDetail.item).toMatchObject({ key: "note", type: "string", value: "hello world" });

    const numberDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-2", providerId: "provider-a", key: "retry" }),
        context,
      ),
    );
    expect(numberDetail.item?.value).toBe(3);
    expect(typeof numberDetail.item?.value).toBe("number");

    const secretDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-3", providerId: "provider-a", key: "secretToken" }),
        context,
      ),
    );
    expect(secretDetail.item).toMatchObject({
      masked: true,
      value: "[redacted]",
      preview: "[redacted]",
    });
    expect(JSON.stringify(secretDetail)).not.toContain("raw-secret-value");

    const jsonDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-4", providerId: "provider-a", key: "config" }),
        context,
      ),
    );
    expect(String(jsonDetail.item?.value)).not.toContain("nested-secret");
    expect(String(jsonDetail.item?.value)).not.toContain('"abc"');
    expect(String(jsonDetail.item?.value)).toContain("[redacted]");

    const largeDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-5", providerId: "provider-a", key: "large" }),
        context,
      ),
    );
    expect(largeDetail.item?.truncated).toBe(true);
    expect(largeDetail.item?.sizeBytes).toBe(40 * 1024);

    const bufferDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-6", providerId: "provider-a", key: "binary" }),
        context,
      ),
    );
    expect(bufferDetail.item).toMatchObject({ type: "buffer", value: "AQID", sizeBytes: 8 });

    const unsupportedDetail = unwrapOk(
      await extension.handleAction?.(
        action("storage.get", { requestId: "get-7", providerId: "provider-a", key: "weird" }),
        context,
      ),
    );
    expect(unsupportedDetail.item).toMatchObject({
      type: "unsupported",
      unsupportedReason: "unsupported_type",
    });

    const missing = await extension.handleAction?.(
      action("storage.get", { requestId: "get-8", providerId: "provider-a", key: "missing" }),
      context,
    );
    expect(missing).toEqual({ ok: false, error: "Storage key was not found." });
  });

  it("rejects mutations by default and enforces allowlists, types, sensitive keys and provider isolation", async () => {
    const mutable = memoryProvider({
      providerId: "mutable",
      values: { note: "initial", count: 1, secretToken: "secret", existing: "yes" },
      mutations: {
        enabled: true,
        allowedKeys: ["note", "count", "new-key", "delete-me", "secretToken"],
        allowedValueTypes: ["string", "number"],
        allowAdd: true,
        allowEdit: true,
        allowDelete: true,
        allowClear: true,
      },
    });
    const readOnly = memoryProvider({
      providerId: "read-only",
      values: { untouched: "value" },
    });
    const disabled = memoryProvider({
      providerId: "disabled",
      values: { note: "initial" },
      mutations: {
        enabled: false,
        allowEdit: true,
        allowedKeys: ["note"],
        allowedValueTypes: ["string"],
      },
    });
    const extension = createStorageExtension({
      providers: [mutable, readOnly, disabled],
    });
    const context = {
      clientInfo: { name: "test", version: "0.1.0" },
      capabilities: ["storage"],
      status: () => ({}),
      publish: () => "evt",
      info: () => undefined,
    } as unknown as ExtensionContext;
    extension.start?.(context);
    expect(
      await extension.handleAction?.(
        action("storage.mutate", {
          providerId: "disabled",
          operation: "edit",
          key: "note",
          valueType: "string",
          value: "new",
        }),
        context,
      ),
    ).toEqual({ ok: false, error: "Storage mutations are disabled for this provider." });
    expect(disabled.values.get("note")).toBe("initial");
    expect(
      await extension.handleAction?.(
        action("storage.mutate", {
          providerId: "disabled",
          operation: "clear",
        }),
        context,
      ),
    ).toEqual({ ok: false, error: "Storage mutations are disabled for this provider." });
    expect(disabled.values.get("note")).toBe("initial");

    const enabled = extension;
    const enabledContext = context;
    const mutateEnabled = (payload: Record<string, unknown>) =>
      enabled.handleAction?.(
        action("storage.mutate", { providerId: "mutable", ...payload }),
        enabledContext,
      );

    expect(
      await mutateEnabled({
        operation: "edit",
        key: "note",
        valueType: "string",
        value: "updated",
      }),
    ).toEqual({
      ok: true,
      changed: true,
    });
    expect(mutable.values.get("note")).toBe("updated");
    expect(
      await mutateEnabled({ operation: "add", key: "new-key", valueType: "number", value: 7 }),
    ).toEqual({
      ok: true,
      changed: true,
    });
    expect(mutable.values.get("new-key")).toBe(7);
    expect(
      await mutateEnabled({ operation: "add", key: "new-key", valueType: "number", value: 8 }),
    ).toEqual({
      ok: false,
      error: "Storage key already exists.",
    });
    expect(
      await mutateEnabled({ operation: "edit", key: "note", valueType: "number", value: 8 }),
    ).toEqual({
      ok: false,
      error: "Editing must preserve the existing storage value type.",
    });
    expect(
      await mutateEnabled({
        operation: "edit",
        key: "existing",
        valueType: "boolean",
        value: true,
      }),
    ).toEqual({
      ok: false,
      error: "This storage key is not in the provider allowlist.",
    });
    expect(
      await mutateEnabled({
        operation: "edit",
        key: "secretToken",
        valueType: "string",
        value: "x",
      }),
    ).toEqual({
      ok: false,
      error: "Sensitive storage keys cannot be modified.",
    });
    expect(await mutateEnabled({ operation: "delete", key: "note" })).toEqual({
      ok: true,
      changed: true,
    });
    expect(mutable.values.has("note")).toBe(false);
    expect(
      await enabled.handleAction?.(
        action("storage.mutate", { providerId: "read-only", operation: "clear" }),
        enabledContext,
      ),
    ).toEqual({ ok: false, error: "Storage mutations are disabled for this provider." });
    expect(await mutateEnabled({ operation: "clear" })).toEqual({ ok: true, changed: true });
    expect(mutable.values.size).toBe(0);
    expect(readOnly.values.get("untouched")).toBe("value");
  });

  it("publishes metadata on connect and routes correlated responses through the client", async () => {
    const provider = memoryProvider({
      providerId: "provider-client",
      name: "Client Storage",
      values: { visible: "value", apiToken: "synthetic-client-secret" },
      sensitiveKeys: ["token"],
    });
    const { factory, sent, fake } = createFakeTransport();
    const client = createReactoCrown(baseConfig(factory));
    const unregister = client.use(
      createStorageExtension({
        name: "storage-test",
        providers: [provider],
      }),
    );
    const connectPromise = client.connect();
    await Promise.resolve();
    fake.open();
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.welcome",
      id: "welcome-1",
      timestamp: Date.now(),
      payload: {
        sessionId: "sess_storage_1",
        protocolVersion: PROTOCOL_VERSION,
        server: { name: "ReactoCrown", version: "0.1.0" },
        heartbeatIntervalMs: 15000,
        heartbeatTimeoutMs: 45000,
        maxFrameBytes: 256 * 1024,
        maxBatchEvents: 100,
        maxQueueEvents: 500,
        resume: false,
        capabilities: ["logs", "storage"],
      },
    });
    await connectPromise;
    const hello = parseClientMessage(sent[0]!);
    expect(hello.type).toBe("control.hello");
    if (hello.type === "control.hello") {
      expect(hello.payload.capabilities).toContain("storage");
    }
    await client.flush();
    const publishedEvents = sent
      .slice(1)
      .flatMap((frame) => {
        const message = parseClientMessage(frame);
        return message.type === "event.batch" ? message.payload.events : [];
      })
      .filter((event) => event.type === "storage.provider");
    expect(publishedEvents.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(publishedEvents)).not.toContain("synthetic-client-secret");

    const before = sent.length;
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.storage_request",
      id: "req-list",
      timestamp: Date.now(),
      payload: { requestId: "req-list", providerId: "provider-client", operation: "list" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const responseFrame = sent
      .slice(before)
      .map((frame) => parseClientMessage(frame))
      .find((message) => message.type === "control.storage_response");
    expect(responseFrame?.type).toBe("control.storage_response");
    if (responseFrame?.type === "control.storage_response") {
      expect(responseFrame.payload.ok).toBe(true);
      expect(responseFrame.payload.list?.keys.map((row) => row.key).sort()).toEqual([
        "apiToken",
        "visible",
      ]);
      const masked = responseFrame.payload.list?.keys.find((row) => row.key === "apiToken");
      expect(masked?.masked).toBe(true);
      expect(JSON.stringify(responseFrame)).not.toContain("synthetic-client-secret");
      expect(JSON.stringify(responseFrame)).not.toContain("rc_storage_pairing_secret");
    }

    // Unknown provider produces a correlated safe error.
    const errorBefore = sent.length;
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.storage_request",
      id: "req-missing",
      timestamp: Date.now(),
      payload: { requestId: "req-missing", providerId: "missing", operation: "get", key: "x" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const errorResponse = sent
      .slice(errorBefore)
      .map((frame) => parseClientMessage(frame))
      .find((message) => message.type === "control.storage_response");
    expect(errorResponse?.type).toBe("control.storage_response");
    if (errorResponse?.type === "control.storage_response") {
      expect(errorResponse.payload).toMatchObject({
        requestId: "req-missing",
        providerId: "missing",
        operation: "get",
        ok: false,
        error: "Storage provider was not found.",
      });
    }
    unregister();
    client.disconnect();
  });

  it("returns an unsupported error when no storage extension is registered", async () => {
    const { factory, sent, fake } = createFakeTransport();
    const client = createReactoCrown(baseConfig(factory));
    const connectPromise = client.connect();
    await Promise.resolve();
    fake.open();
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.welcome",
      id: "welcome-2",
      timestamp: Date.now(),
      payload: {
        sessionId: "sess_storage_2",
        protocolVersion: PROTOCOL_VERSION,
        server: { name: "ReactoCrown", version: "0.1.0" },
        heartbeatIntervalMs: 15000,
        heartbeatTimeoutMs: 45000,
        maxFrameBytes: 256 * 1024,
        maxBatchEvents: 100,
        maxQueueEvents: 500,
        resume: false,
        capabilities: ["logs"],
      },
    });
    await connectPromise;
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.storage_request",
      id: "req-clear",
      timestamp: Date.now(),
      payload: { requestId: "req-clear", providerId: "p", operation: "clear" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const response = sent
      .map((frame) => parseClientMessage(frame))
      .find((message) => message.type === "control.storage_response");
    expect(response?.type).toBe("control.storage_response");
    if (response?.type === "control.storage_response") {
      expect(response.payload.ok).toBe(false);
      expect(response.payload.error).toContain("not supported");
    }
    client.disconnect();
  });

  it("propagates reveal/redact capture policy to storage extension redaction", async () => {
    const provider = memoryProvider({
      providerId: "provider-policy",
      values: { apiToken: "raw-api-token", note: "plain" },
    });
    const extension = createStorageExtension({ providers: [provider] });
    type Policy = {
      builtInDefaults: boolean;
      fields: string[];
      headers: string[];
      queryParams: string[];
    };
    const state: { policy: Policy; listener: ((next: Policy) => void) | null } = {
      policy: { builtInDefaults: false, fields: [], headers: [], queryParams: [] },
      listener: null,
    };
    const context = {
      clientInfo: { name: "test", version: "0.1.0" },
      capabilities: ["storage"],
      status: () => ({}),
      publish: () => "evt",
      info: () => undefined,
      redaction: () => state.policy,
      onRedactionChange: (next: (value: Policy) => void) => {
        state.listener = next;
        return () => {
          state.listener = null;
        };
      },
    } as unknown as ExtensionContext;
    extension.start?.(context);

    const revealed = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", {
          requestId: "list-reveal",
          providerId: "provider-policy",
          operation: "list",
        }),
        context,
      ),
    );
    const revealedToken = revealed.list?.keys.find((row) => row.key === "apiToken");
    expect(revealedToken).toMatchObject({
      masked: false,
      preview: "raw-api-token",
    });

    state.policy = { builtInDefaults: true, fields: [], headers: [], queryParams: [] };
    state.listener?.(state.policy);
    const redacted = unwrapOk(
      await extension.handleAction?.(
        action("storage.list", {
          requestId: "list-redact",
          providerId: "provider-policy",
          operation: "list",
        }),
        context,
      ),
    );
    const redactedToken = redacted.list?.keys.find((row) => row.key === "apiToken");
    expect(redactedToken).toMatchObject({ masked: true, preview: "[redacted]" });
    expect(JSON.stringify(redacted)).not.toContain("raw-api-token");
  });
});
