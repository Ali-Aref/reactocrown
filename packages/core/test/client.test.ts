import {
  PROTOCOL_VERSION,
  parseClientMessage,
  parseServerMessage,
  serializeServerMessage,
  type ServerMessage,
} from "@reactocrown/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createReactoCrown,
  createRedactor,
  isLoopbackWebSocketUrl,
  ReactoCrownError,
  safeSerialize,
  truncateChars,
  type ReactoCrownConfig,
  type ReactoCrownExtension,
  type Transport,
  type TransportCloseEvent,
  type TransportFactory,
} from "../src/index";

interface FakeTransport {
  transport: Transport;
  open(): void;
  receive(message: string | ServerMessage): void;
  serverClose(code?: number, reason?: string): void;
  fail(error: unknown): void;
  sent: string[];
  closed: boolean;
  closeEvents: TransportCloseEvent[];
}

function createFakeTransport(): FakeTransport {
  const fake: FakeTransport = {
    sent: [],
    closed: false,
    closeEvents: [],
    transport: {
      connect: () => undefined,
      send: (data: string) => {
        if (fake.closed) {
          throw new Error("transport closed");
        }
        fake.sent.push(data);
      },
      close: (code?: number, reason?: string) => {
        fake.closed = true;
        fake.closeEvents.push({ code: code ?? 1000, reason: reason ?? "" });
      },
    },
    open: () => fake.transport.onOpen?.(),
    receive: (message) => {
      const data = typeof message === "string" ? message : serializeServerMessage(message);
      fake.transport.onMessage?.(data);
    },
    serverClose: (code = 1006, reason = "") => {
      fake.closed = true;
      fake.transport.onClose?.({ code, reason });
    },
    fail: (error) => fake.transport.onError?.(error),
  };
  return fake;
}

function createFakeFactory(): { factory: TransportFactory; transports: FakeTransport[] } {
  const transports: FakeTransport[] = [];
  return {
    transports,
    factory: () => {
      const fake = createFakeTransport();
      transports.push(fake);
      return fake.transport;
    },
  };
}

function welcome(
  overrides: Partial<Extract<ServerMessage, { type: "control.welcome" }>["payload"]> = {},
): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.welcome",
    id: "welcome-1",
    timestamp: Date.now(),
    payload: {
      sessionId: "sess_test_1",
      protocolVersion: PROTOCOL_VERSION,
      server: { name: "ReactoCrown", version: "0.1.0" },
      heartbeatIntervalMs: 15000,
      heartbeatTimeoutMs: 45000,
      maxFrameBytes: 256 * 1024,
      maxBatchEvents: 100,
      maxQueueEvents: 500,
      resume: false,
      capabilities: ["logs"],
      ...overrides,
    },
  };
}

function rejected(
  code: Extract<ServerMessage, { type: "control.rejected" }>["payload"]["code"],
  message: string,
): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.rejected",
    id: "rej-1",
    timestamp: Date.now(),
    payload: { code, message },
  };
}

const TOKEN = "rc_test_pairing_credential";

function baseConfig(overrides: Partial<ReactoCrownConfig> = {}): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: TOKEN,
    client: {
      name: "@reactocrown/react-native",
      version: "0.1.0",
      platform: "android",
      deviceName: "Pixel 8",
      appName: "ReactoCrown Playground",
    },
    capabilities: ["logs"],
    redaction: { builtInDefaults: true },
    reconnect: { enabled: true, minDelayMs: 500, maxDelayMs: 4000, maxAttempts: 3, jitter: 0 },
    ...overrides,
  };
}

async function connectWithFake(
  client: ReturnType<typeof createReactoCrown>,
  transports: FakeTransport[],
): Promise<FakeTransport> {
  const promise = client.connect();
  const fake = transports[transports.length - 1];
  if (!fake) {
    throw new Error("transport was not created");
  }
  fake.open();
  fake.receive(welcome());
  await promise;
  return fake;
}

describe("redaction and safe serialization", () => {
  it("masks sensitive keys recursively, including headers, tokens, passwords and PINs", () => {
    const redactor = createRedactor({
      fields: ["customerEmail"],
      headers: ["X-Custom-Auth"],
      secrets: ["rc_secret_value"],
    });
    const value = safeSerialize(
      {
        authorization: "Bearer abc123",
        Cookie: "session=secret",
        nested: {
          password: "hunter2",
          PIN: "1234",
          customerEmail: "customer@example.test",
          xCustomAuth: "header-secret",
          safe: "visible",
        },
        url: "http://demo.invalid/?token=abc&safe=1&pin=9999",
        note: "sent Bearer abc123 and rc_secret_value password=hunter2",
        list: [{ access_token: "t0k" }, "plain"],
      },
      { redactor },
    );
    const encoded = JSON.stringify(value);
    for (const secret of [
      "abc123",
      "session=secret",
      "hunter2",
      "1234",
      "customer@example.test",
      "header-secret",
      "t0k",
      "rc_secret_value",
      "9999",
    ]) {
      expect(encoded).not.toContain(secret);
    }
    expect(encoded).toContain("visible");
    expect(encoded).toContain("[redacted]");
    expect(encoded).toContain("safe=1");
  });

  it("sanitizes malformed and oversized redaction configuration safely", () => {
    const malformed = {
      fields: [" customerEmail ", "customerEmail", 42, "bad\nfield", "x".repeat(100)],
      headers: "not-an-array",
      queryParams: null,
      secrets: ["", "valid-secret", null],
    } as unknown as Parameters<typeof createRedactor>[0];
    const redactor = createRedactor(malformed);
    const value = safeSerialize(
      {
        customerEmail: "customer@example.test",
        validSecret: "valid-secret",
        safe: "visible",
      },
      { redactor },
    );
    const encoded = JSON.stringify(value);
    expect(encoded).not.toContain("customer@example.test");
    expect(encoded).not.toContain("valid-secret");
    expect(encoded).toContain("visible");

    const manyFields = Array.from({ length: 500 }, (_, index) => `field${index}`);
    const bounded = createRedactor({
      fields: manyFields,
      secrets: Array.from({ length: 500 }, (_, index) => `secret-${index}`),
    });
    expect(bounded.isSensitiveKey("field0")).toBe(true);
    expect(bounded.isSensitiveKey("field80")).toBe(false);
    expect(bounded.redactString("secret-0 secret-80")).toContain("[redacted]");
  });

  it("handles circular references, deep nesting, errors, large values and throwing getters", () => {
    const circular: Record<string, unknown> = { name: "root" };
    circular.self = circular;
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let index = 0; index < 20; index += 1) {
      const next: Record<string, unknown> = {};
      cursor.child = next;
      cursor = next;
    }
    const hostile = {
      get boom(): string {
        throw new Error("getter should not run");
      },
      big: 10n,
      fn: () => undefined,
      undef: undefined,
      date: new Date("2026-01-01T00:00:00.000Z"),
    };
    const result = safeSerialize(
      {
        circular,
        deep,
        error: new Error("failed with rc_secret_token"),
        long: "x".repeat(5000),
        hostile,
        items: Array.from({ length: 80 }, (_, index) => index),
      },
      {
        redactor: createRedactor({ secrets: ["rc_secret_token"] }),
        maxStringChars: 64,
        maxArrayItems: 10,
      },
    );
    const encoded = JSON.stringify(result);
    expect(encoded).toContain("[Circular]");
    expect(encoded).toContain("[MaxDepth]");
    expect(encoded).toContain("[Function]");
    expect(encoded).toContain("[undefined]");
    expect(encoded).toContain("[redacted]");
    expect(encoded).not.toContain("rc_secret_token");
    expect(encoded).not.toContain("getter should not run");
    expect(encoded).toContain("[+70 items]");
    expect(truncateChars("abcdef", 3)).toBe("abc…[truncated]");
    const huge = safeSerialize({ nested: "y".repeat(5000) }, { maxBytes: 128 });
    expect(typeof huge).toBe("string");
    expect(String(huge)).toContain("truncated");
  });

  it("enforces loopback-only websocket URLs", () => {
    expect(isLoopbackWebSocketUrl("ws://127.0.0.1:9090")).toBe(true);
    expect(isLoopbackWebSocketUrl("ws://localhost:9090/ws")).toBe(true);
    expect(isLoopbackWebSocketUrl("ws://[::1]:9090")).toBe(true);
    expect(isLoopbackWebSocketUrl("ws://192.168.1.31:9090")).toBe(false);
    expect(isLoopbackWebSocketUrl("wss://example.test")).toBe(false);
    expect(isLoopbackWebSocketUrl("http://127.0.0.1:9090")).toBe(false);
    expect(isLoopbackWebSocketUrl("ws://user:pass@127.0.0.1:9090")).toBe(false);
    expect(() => createReactoCrown({ url: "ws://192.168.1.5:9090", token: TOKEN })).toThrow(
      /loopback/i,
    );
  });
});

describe("disabled mode", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { __DEV__?: unknown }).__DEV__;
  });

  it("is completely inert when enabled is false", async () => {
    const { factory, transports } = createFakeFactory();
    const start = vi.fn();
    const client = createReactoCrown({
      ...baseConfig({ enabled: false, transportFactory: factory }),
    });
    const cleanup = client.use({ name: "ext", start });
    client.info("should not queue");
    client.error("should not capture");
    await client.connect();
    await client.flush();
    expect(transports).toHaveLength(0);
    expect(start).not.toHaveBeenCalled();
    expect(client.status.state).toBe("disabled");
    expect(client.status.queueSize).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    cleanup();
    client.disconnect();
    expect(transports).toHaveLength(0);
  });

  it("is inert when __DEV__ is false even if config asks to connect", async () => {
    (globalThis as { __DEV__?: unknown }).__DEV__ = false;
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown({
      ...baseConfig({ enabled: true, transportFactory: factory }),
    });
    client.info("production message");
    await client.connect();
    expect(transports).toHaveLength(0);
    expect(client.status.state).toBe("disabled");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not validate loopback URL while disabled", () => {
    const client = createReactoCrown({
      url: "not-a-url",
      token: "",
      enabled: false,
    });
    expect(client.status.state).toBe("disabled");
  });

  it("leaves console, fetch and WebSocket globals untouched in production-disabled mode", async () => {
    (globalThis as { __DEV__?: unknown }).__DEV__ = false;
    const originalFetch = globalThis.fetch;
    const originalConsoleLog = console.log;
    const socketCalls: unknown[] = [];
    class SocketSpy {
      constructor(...args: unknown[]) {
        socketCalls.push(args);
      }
    }
    const originalSocket = (globalThis as { WebSocket?: unknown }).WebSocket;
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      writable: true,
      value: SocketSpy,
    });
    try {
      const client = createReactoCrown({
        ...baseConfig({
          enabled: true,
          consoleCapture: true,
          networkCapture: true,
        }),
      });
      client.log("error", "production message");
      await client.connect();
      await client.flush();
      expect(socketCalls).toHaveLength(0);
      expect(globalThis.fetch).toBe(originalFetch);
      expect(console.log).toBe(originalConsoleLog);
      expect(client.status.state).toBe("disabled");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      if (originalSocket === undefined) {
        Reflect.deleteProperty(globalThis, "WebSocket");
      } else {
        Object.defineProperty(globalThis, "WebSocket", {
          configurable: true,
          writable: true,
          value: originalSocket,
        });
      }
    }
  });
});

describe("connection lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("performs the v1 handshake, redacts logs and batches events", async () => {
    const { factory, transports } = createFakeFactory();
    const statuses: string[] = [];
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        batching: { maxEvents: 2, maxBytes: 64 * 1024, intervalMs: 50 },
      }),
    );
    client.subscribe((status) => statuses.push(status.state));

    const connectPromise = client.connect();
    expect(transports).toHaveLength(1);
    const fake = transports[0]!;
    expect(fake.sent).toHaveLength(0);
    fake.open();
    expect(client.status.state).toBe("authenticating");
    expect(fake.sent).toHaveLength(1);
    const hello = parseClientMessage(fake.sent[0]!);
    expect(hello.type).toBe("control.hello");
    if (hello.type === "control.hello") {
      expect(hello.payload.protocolVersion).toBe(1);
      expect(hello.payload.pairingToken).toBe(TOKEN);
      expect(hello.payload.capabilities).toEqual(["logs"]);
      expect(hello.payload.client).toMatchObject({
        name: "@reactocrown/react-native",
        deviceName: "Pixel 8",
        appName: "ReactoCrown Playground",
      });
    }
    expect(fake.sent[0]).not.toContain("authorization");

    fake.receive(welcome());
    await connectPromise;
    expect(client.status).toMatchObject({
      state: "connected",
      sessionId: "sess_test_1",
      attempt: 0,
      lastError: null,
    });
    expect(client.status.server?.heartbeatIntervalMs).toBe(15000);
    expect(statuses).toContain("connecting");
    expect(statuses).toContain("authenticating");
    expect(statuses).toContain("connected");

    client.info(
      "Test message with rc_test_pairing_credential and Bearer looptoken",
      {
        authorization: "Bearer fake-auth",
        cookie: "sid=fake-cookie",
        password: "fake-password",
        pin: "4321",
        nested: { token: "fake-token", safe: "kept" },
      },
      "second arg",
    );
    // Below the batch count and below the timer: nothing sent yet.
    expect(fake.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(50);
    expect(fake.sent).toHaveLength(2);
    const batch = parseClientMessage(fake.sent[1]!);
    expect(batch.type).toBe("event.batch");
    if (batch.type === "event.batch") {
      expect(batch.payload.seq).toBe(1);
      expect(batch.payload.dropped).toBe(0);
      expect(batch.payload.events).toHaveLength(1);
      const event = batch.payload.events[0]!;
      expect(event.type).toBe("log.entry");
      if (event.type === "log.entry") {
        expect(event.payload.level).toBe("info");
        expect(event.payload.message).toContain("[redacted]");
        const argsEncoded = JSON.stringify(event.payload.args);
        for (const secret of [
          "fake-auth",
          "fake-cookie",
          "fake-password",
          "4321",
          "fake-token",
          TOKEN,
          "looptoken",
        ]) {
          expect(argsEncoded).not.toContain(secret);
          expect(event.payload.message).not.toContain(secret);
        }
        expect(argsEncoded).toContain("kept");
      }
    }
    expect(fake.sent.slice(1).join("\n")).not.toContain(TOKEN);

    client.error("render crashed");
    await vi.advanceTimersByTimeAsync(50);
    const errorBatch = parseClientMessage(fake.sent[fake.sent.length - 1]!);
    if (errorBatch.type === "event.batch") {
      const event = errorBatch.payload.events[0]!;
      expect(event.type).toBe("log.entry");
      if (event.type === "log.entry") {
        expect(event.payload.level).toBe("error");
        expect(event.payload.stack).toContain("render crashed");
      }
    }

    // Unknown server frames are ignored safely; ack/pong do not break connection.
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.ack",
      id: "ack-1",
      timestamp: Date.now(),
      payload: {
        ref: batch.id,
        seq: 1,
        accepted: 1,
        rejected: 0,
        duplicates: 0,
        dropped: 0,
      },
    });
    expect(client.status.state).toBe("connected");
    client.disconnect();
  });

  it("bounds the offline queue, reports dropped events and flushes after connect", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        queue: { maxEvents: 3, maxBytes: 64 * 1024, maxAgeMs: 60_000 },
        batching: { maxEvents: 2, maxBytes: 64 * 1024, intervalMs: 50 },
      }),
    );
    for (let index = 0; index < 5; index += 1) {
      client.info(`offline ${index}`);
    }
    expect(client.status.queueSize).toBe(3);
    expect(client.status.droppedEvents).toBe(2);
    expect(vi.getTimerCount()).toBe(0);

    const promise = client.connect();
    const fake = transports[0]!;
    fake.open();
    expect(fake.sent).toHaveLength(1);
    fake.receive(welcome());
    await promise;
    expect(fake.sent).toHaveLength(3);
    const first = parseClientMessage(fake.sent[1]!);
    const second = parseClientMessage(fake.sent[2]!);
    expect(first.type).toBe("event.batch");
    expect(second.type).toBe("event.batch");
    if (first.type === "event.batch" && second.type === "event.batch") {
      expect(first.payload.seq).toBe(1);
      expect(first.payload.dropped).toBe(2);
      expect(first.payload.events).toHaveLength(2);
      expect(second.payload.seq).toBe(2);
      expect(second.payload.dropped).toBe(0);
      expect(second.payload.events).toHaveLength(1);
      const messages = [...first.payload.events, ...second.payload.events].map((event) =>
        event.type === "log.entry" ? event.payload.message : "",
      );
      expect(messages).toEqual(["offline 2", "offline 3", "offline 4"]);
    }
    expect(client.status.droppedEvents).toBe(2);
    expect(client.status.queueSize).toBe(0);
    client.disconnect();
  });

  it("expires stale queued events instead of sending unbounded history", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        queue: { maxEvents: 10, maxBytes: 64 * 1024, maxAgeMs: 5000 },
      }),
    );
    client.info("stale event");
    await vi.advanceTimersByTimeAsync(6000);
    const promise = client.connect();
    const fake = transports[0]!;
    fake.open();
    fake.receive(welcome());
    await promise;
    const frames = fake.sent.slice(1).map((frame) => parseClientMessage(frame));
    expect(frames).toHaveLength(1);
    const loss = frames[0]!;
    expect(loss.type).toBe("event.batch");
    if (loss.type === "event.batch") {
      expect(loss.payload.events).toHaveLength(0);
      expect(loss.payload.dropped).toBe(1);
    }
    expect(client.status.droppedEvents).toBe(1);
    client.disconnect();
  });

  it("reconnects with jittered backoff and replays the bounded offline queue", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        reconnect: {
          enabled: true,
          minDelayMs: 500,
          maxDelayMs: 4000,
          maxAttempts: 3,
          jitter: 0.3,
        },
        random: () => 0.5,
        batching: { maxEvents: 50, maxBytes: 64 * 1024, intervalMs: 100 },
      }),
    );
    const initial = await connectWithFake(client, transports);
    expect(initial).toBe(transports[0]);
    expect(client.status.state).toBe("connected");

    // Derived delay for attempt 1 with base 500 and jitter 0.3 at random 0.5: 425 ms.
    transports[0]!.serverClose(1001, "server restarting");
    expect(client.status.state).toBe("reconnecting");
    expect(client.status.attempt).toBe(1);
    expect(client.status.reconnectDelayMs).toBe(425);
    expect(client.status.lastError).toContain("server restarting");

    client.info("queued during reconnect");
    expect(client.status.queueSize).toBe(1);
    await vi.advanceTimersByTimeAsync(424);
    expect(transports).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transports).toHaveLength(2);

    const second = transports[1]!;
    second.open();
    const hello = parseClientMessage(second.sent[0]!);
    expect(hello.type).toBe("control.hello");
    second.receive(welcome({ sessionId: "sess_test_2" }));
    expect(client.status.state).toBe("connected");
    expect(client.status.sessionId).toBe("sess_test_2");
    expect(second.sent.length).toBeGreaterThanOrEqual(2);
    const batch = parseClientMessage(second.sent[1]!);
    expect(batch.type).toBe("event.batch");
    if (batch.type === "event.batch") {
      expect(batch.payload.events).toHaveLength(1);
      const event = batch.payload.events[0]!;
      if (event.type === "log.entry") {
        expect(event.payload.message).toBe("queued during reconnect");
      }
    }
    client.disconnect();
  });

  it("stops after the configured reconnect attempts", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        reconnect: { enabled: true, minDelayMs: 100, maxDelayMs: 400, maxAttempts: 2, jitter: 0 },
      }),
    );
    const promise = client.connect();
    const rejection = promise.catch((error: unknown) => error);
    const first = transports[0]!;
    first.open();
    first.serverClose(1006, "socket hang up");
    expect(client.status.state).toBe("reconnecting");
    expect(client.status.attempt).toBe(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(transports).toHaveLength(2);
    const second = transports[1]!;
    second.open();
    second.fail(new Error("still down"));
    expect(client.status.state).toBe("error");
    expect(client.status.lastError).toContain("still down");
    expect(client.status.attempt).toBe(0);
    const error = await rejection;
    expect(error).toBeInstanceOf(ReactoCrownError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("treats unauthorized and unsupported protocol rejections as terminal", async () => {
    for (const variant of [
      { code: "unauthorized" as const, message: "Pairing credential was rejected." },
      { code: "unsupported_protocol" as const, message: "Unsupported protocol version 2." },
    ]) {
      const { factory, transports } = createFakeFactory();
      const client = createReactoCrown(baseConfig({ transportFactory: factory }));
      const promise = client.connect();
      const rejection = promise.catch((error: unknown) => error);
      const fake = transports[0]!;
      fake.open();
      client.info("queued before rejection");
      fake.receive(rejected(variant.code, variant.message));
      const error = await rejection;
      expect(error).toBeInstanceOf(ReactoCrownError);
      expect((error as ReactoCrownError).code).toBe(variant.code);
      expect((error as Error).message).toBe(variant.message);
      expect(client.status.state).toBe("rejected");
      expect(client.status.lastRejectionCode).toBe(variant.code);
      expect(client.status.queueSize).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(fake.closed).toBe(true);
      client.disconnect();
    }
  });

  it("rejects malformed server messages and invalid handshake frames safely", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(baseConfig({ transportFactory: factory }));
    const promise = client.connect();
    const rejection = promise.catch((error: unknown) => error);
    const fake = transports[0]!;
    fake.open();
    fake.receive("this is not json");
    const error = await rejection;
    expect(error).toBeInstanceOf(ReactoCrownError);
    expect(client.status.state).toBe("error");
    expect(client.status.lastError).toContain("protocol v1");
    expect(fake.closed).toBe(true);
    client.disconnect();
  });

  it("enforces the handshake timeout", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        handshakeTimeoutMs: 1000,
        reconnect: { enabled: false, minDelayMs: 100, maxDelayMs: 100, maxAttempts: 1, jitter: 0 },
      }),
    );
    const promise = client.connect();
    const rejection = promise.catch((error: unknown) => error);
    const fake = transports[0]!;
    fake.open();
    await vi.advanceTimersByTimeAsync(1000);
    const error = await rejection;
    expect((error as Error).message).toBe("Handshake timed out.");
    expect(client.status.state).toBe("error");
    expect(fake.closed).toBe(true);
    client.disconnect();
  });

  it("handles duplicate connect calls and idempotent teardown", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(baseConfig({ transportFactory: factory }));
    const first = client.connect();
    const second = client.connect();
    expect(second).toBe(first);
    expect(transports).toHaveLength(1);
    const fake = transports[0]!;
    fake.open();
    fake.receive(welcome());
    await first;
    const again = client.connect();
    expect(transports).toHaveLength(1);
    await again;

    client.info("queued");
    client.disconnect();
    expect(fake.closed).toBe(true);
    expect(client.status.state).toBe("disconnected");
    expect(client.status.queueSize).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    const closeCount = fake.closeEvents.length;
    client.disconnect();
    expect(fake.closeEvents.length).toBe(closeCount);
    expect(fake.sent).toHaveLength(1);
  });

  it("rejects an empty pairing credential without opening a transport", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(baseConfig({ token: "   ", transportFactory: factory }));
    const error = await client.connect().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ReactoCrownError);
    expect((error as ReactoCrownError).code).toBe("invalid_handshake");
    expect(transports).toHaveLength(0);
    expect(client.status.state).toBe("rejected");
  });

  it("sends heartbeats and reconnects after missed server responses", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(
      baseConfig({
        transportFactory: factory,
        reconnect: { enabled: true, minDelayMs: 100, maxDelayMs: 100, maxAttempts: 3, jitter: 0 },
      }),
    );
    const fake = await connectWithFake(client, transports);
    await vi.advanceTimersByTimeAsync(15000);
    const pings = fake.sent
      .slice(1)
      .map((frame) => parseClientMessage(frame))
      .filter((message) => message.type === "control.ping");
    expect(pings).toHaveLength(1);
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.pong",
      id: "pong-1",
      timestamp: Date.now(),
      payload: { ref: pings[0]!.id, nonce: "hb-1" },
    });
    await vi.advanceTimersByTimeAsync(15000);
    expect(client.status.state).toBe("connected");
    // Miss two consecutive pongs: the next heartbeat check fails over.
    await vi.advanceTimersByTimeAsync(30000);
    expect(client.status.state).toBe("reconnecting");
    expect(client.status.lastError).toContain("heartbeat");
    client.disconnect();
  });
});

describe("extensions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("registers capabilities, publishes redacted events and tears down cleanly", async () => {
    const { factory, transports } = createFakeFactory();
    const cleanup = vi.fn();
    let seenContext: Parameters<NonNullable<ReactoCrownExtension["start"]>>[0] | null = null;
    const extension: ReactoCrownExtension = {
      name: "fake-publisher",
      capabilities: ["network"],
      start(context) {
        seenContext = context;
        return cleanup;
      },
    };
    const client = createReactoCrown(baseConfig({ transportFactory: factory }));
    const dispose = client.use(extension);
    expect(() => client.use(extension)).toThrow(/already registered/);

    const promise = client.connect();
    const fake = transports[0]!;
    fake.open();
    const hello = parseClientMessage(fake.sent[0]!);
    expect(hello.type).toBe("control.hello");
    if (hello.type === "control.hello") {
      expect(hello.payload.capabilities).toEqual(["logs", "network"]);
    }
    fake.receive(welcome());
    await promise;

    expect(seenContext).not.toBeNull();
    seenContext!.publish({
      type: "log.entry",
      payload: {
        level: "warning",
        message: "from extension with rc_test_pairing_credential",
        args: [{ cookie: "secret-cookie", ok: true }],
      },
    });
    await vi.advanceTimersByTimeAsync(250);
    const batch = parseClientMessage(fake.sent[1]!);
    expect(batch.type).toBe("event.batch");
    if (batch.type === "event.batch") {
      const event = batch.payload.events[0]!;
      expect(event.type).toBe("log.entry");
      if (event.type === "log.entry") {
        expect(event.payload.message).toContain("[redacted]");
        expect(JSON.stringify(event.payload.args)).not.toContain("secret-cookie");
      }
    }
    dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
    // Disposing twice is a safe no-op.
    dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
    // The extension name can be re-registered after teardown.
    const disposeAgain = client.use({ name: "fake-publisher", stop: vi.fn() });
    disposeAgain();
    client.disconnect();
  });

  it("isolates extension start errors", () => {
    const client = createReactoCrown(baseConfig());
    const dispose = client.use({
      name: "broken",
      start() {
        throw new Error("boom");
      },
    });
    expect(() => dispose()).not.toThrow();
    expect(() => client.use({ name: "" })).toThrow(/non-empty name/);
    client.disconnect();
  });
});

describe("protocol parsing helpers", () => {
  it("round-trips server fixtures through the TS parser", () => {
    const message: ServerMessage = welcome();
    const raw = serializeServerMessage(message);
    expect(parseServerMessage(raw)).toEqual(message);
  });
});
