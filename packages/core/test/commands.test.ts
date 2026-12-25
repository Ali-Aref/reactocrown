import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type CommandDescriptor,
  type ServerMessage,
} from "@reactocrown/protocol";
import { describe, expect, it } from "vitest";
import {
  createReactoCrown,
  validateCommandParams,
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
      const fake: FakeTransport = {
        sent: [],
        transport: {
          connect: () => undefined,
          send: (data: string) => {
            fake.sent.push(data);
          },
          close: () => undefined,
        },
        open: () => fake.transport.onOpen?.(),
        receive: (message) => fake.transport.onMessage?.(serializeServerMessage(message)),
      };
      transports.push(fake);
      return fake.transport;
    },
  };
}

function welcome(sessionId = "sess_commands_1"): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.welcome",
    id: "welcome-1",
    timestamp: Date.now(),
    payload: {
      sessionId,
      protocolVersion: PROTOCOL_VERSION,
      server: { name: "ReactoCrown", version: "0.1.0" },
      heartbeatIntervalMs: 15_000,
      heartbeatTimeoutMs: 45_000,
      maxFrameBytes: 256 * 1024,
      maxBatchEvents: 100,
      maxQueueEvents: 500,
      resume: false,
      capabilities: ["logs"],
    },
  };
}

function baseConfig(overrides: Partial<ReactoCrownConfig> = {}): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_test_pairing_credential",
    client: { name: "@reactocrown/react-native", version: "0.1.0" },
    capabilities: ["logs"],
    redaction: { builtInDefaults: true },
    reconnect: { enabled: false },
    batching: { intervalMs: 0, maxEvents: 100, maxBytes: 64 * 1024 },
    ...overrides,
  };
}

async function connect(client: ReturnType<typeof createReactoCrown>, transports: FakeTransport[]) {
  const connecting = client.connect();
  const fake = transports[transports.length - 1]!;
  fake.open();
  fake.receive(welcome());
  await connecting;
  return fake;
}

function sentMessages(fake: FakeTransport) {
  return fake.sent.map((raw) => parseClientMessage(raw));
}

describe("@reactocrown/core custom commands", () => {
  it("validates registration and publishes a bounded registry snapshot", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(baseConfig({ transportFactory: factory }));
    expect(() =>
      client.registerCommand({
        id: "bad schema",
        name: "Bad",
        description: "Invalid id",
        handler: () => null,
      }),
    ).toThrow(/Command id/);
    expect(() =>
      client.registerCommand({
        id: "demo.badType",
        name: "Bad type",
        description: "Wrong parameter type",
        parameters: [{ name: "value", type: "object" as "string" }],
        handler: () => null,
      }),
    ).toThrow(/unsupported type/);
    expect(() =>
      client.registerCommand({
        id: "demo.badSelect",
        name: "Bad select",
        description: "Missing select options",
        parameters: [{ name: "scope", type: "select", options: [] }],
        handler: () => null,
      }),
    ).toThrow(/select options/);

    const fake = await connect(client, transports);
    const hello = sentMessages(fake).find((message) => message.type === "control.hello");
    expect(hello).toBeDefined();

    const teardown = client.registerCommand({
      id: "demo.echo",
      name: "Echo",
      description: "Echo a typed value",
      shortcut: "Ctrl+E",
      permissions: { mutating: true },
      parameters: [
        { name: "message", label: "Message", type: "string", required: true },
        { name: "enabled", label: "Enabled", type: "boolean" },
      ],
      handler: ({ message, enabled }) => ({ message, enabled }),
    });
    await client.flush();

    const batches = sentMessages(fake).filter((message) => message.type === "event.batch");
    const registryEvent = batches
      .flatMap((message) => (message.type === "event.batch" ? message.payload.events : []))
      .find((event) => event.type === "command.registry");
    expect(registryEvent).toBeDefined();
    if (registryEvent?.type === "command.registry") {
      expect(registryEvent.payload.commands).toHaveLength(1);
      expect(registryEvent.payload.commands[0]).toMatchObject({
        id: "demo.echo",
        destructive: false,
        mutating: true,
        shortcut: "Ctrl+E",
      });
      expect(registryEvent.payload.commands[0]?.parameters).toHaveLength(2);
    }

    expect(() =>
      client.registerCommand({
        id: "demo.echo",
        name: "Duplicate",
        description: "Duplicate id",
        handler: () => null,
      }),
    ).toThrow(/already registered/);

    teardown();
    teardown();
    await client.flush();
    const secondRegistry = sentMessages(fake)
      .filter((message) => message.type === "event.batch")
      .flatMap((message) => (message.type === "event.batch" ? message.payload.events : []))
      .filter((event) => event.type === "command.registry")
      .at(-1);
    expect(secondRegistry?.type === "command.registry" && secondRegistry.payload.commands).toEqual(
      [],
    );
    client.disconnect();
  });

  it("executes registered commands, validates params, redacts results and deduplicates request ids", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(baseConfig({ transportFactory: factory }));
    let calls = 0;
    client.registerCommand({
      id: "demo.echo",
      name: "Echo",
      description: "Echo a typed value",
      parameters: [
        { name: "message", label: "Message", type: "string", required: true },
        { name: "count", label: "Count", type: "number", required: true },
      ],
      handler: ({ message, count }) => {
        calls += 1;
        return {
          message,
          count,
          apiToken: "synthetic-api-token",
          nested: { password: "hunter2", safe: true },
        };
      },
    });
    const fake = await connect(client, transports);
    fake.sent.length = 0;

    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.command_request",
      id: "cmd-req-1",
      timestamp: Date.now(),
      payload: {
        requestId: "cmd-req-1",
        commandId: "demo.echo",
        params: { message: "hello", count: 2 },
      },
    });
    await Promise.resolve();
    const response = sentMessages(fake).find(
      (message) => message.type === "control.command_response",
    );
    expect(response?.type).toBe("control.command_response");
    if (response?.type === "control.command_response") {
      expect(response.payload).toMatchObject({
        requestId: "cmd-req-1",
        commandId: "demo.echo",
        ok: true,
        resultTruncated: false,
      });
      const encoded = JSON.stringify(response.payload.result);
      expect(encoded).toContain("hello");
      expect(encoded).not.toContain("synthetic-api-token");
      expect(encoded).not.toContain("hunter2");
      expect(encoded).toContain("[redacted]");
    }
    expect(calls).toBe(1);

    // Duplicate request id resends the cached response without re-executing.
    fake.receive({
      v: PROTOCOL_VERSION,
      type: "control.command_request",
      id: "cmd-req-1",
      timestamp: Date.now(),
      payload: {
        requestId: "cmd-req-1",
        commandId: "demo.echo",
        params: { message: "hello", count: 2 },
      },
    });
    await Promise.resolve();
    expect(calls).toBe(1);
    expect(
      sentMessages(fake).filter((message) => message.type === "control.command_response"),
    ).toHaveLength(2);
    client.disconnect();
  });

  it("rejects invalid input, unsupported ids and thrown errors safely", async () => {
    const { factory, transports } = createFakeFactory();
    const client = createReactoCrown(baseConfig({ transportFactory: factory }));
    client.registerCommand({
      id: "demo.one",
      name: "One",
      description: "Requires a select option",
      parameters: [
        { name: "scope", label: "Scope", type: "select", required: true, options: ["a", "b"] },
      ],
      handler: ({ scope }) => {
        if (scope === "b") {
          throw new Error("failed with password=hunter2 Bearer abc.def");
        }
        return { scope };
      },
    });
    const fake = await connect(client, transports);
    const send = (requestId: string, commandId: string, params: Record<string, unknown>) => {
      fake.receive({
        v: PROTOCOL_VERSION,
        type: "control.command_request",
        id: requestId,
        timestamp: Date.now(),
        payload: { requestId, commandId, params: params as never },
      });
    };
    send("req-invalid", "demo.one", { scope: "c" });
    send("req-missing", "unknown.command", {});
    send("req-throw", "demo.one", { scope: "b" });
    await Promise.resolve();
    const responses = sentMessages(fake)
      .filter((message) => message.type === "control.command_response")
      .map((message) => (message.type === "control.command_response" ? message.payload : null));
    expect(responses).toHaveLength(3);
    expect(responses[0]).toMatchObject({ ok: false });
    expect(responses[0]?.error).toMatch(/available options/);
    expect(responses[1]?.error).toMatch(/not registered/);
    expect(responses[2]?.ok).toBe(false);
    expect(responses[2]?.error).not.toContain("hunter2");
    expect(responses[2]?.error).not.toContain("abc.def");
    expect(responses[2]?.error).toContain("[redacted]");
    client.disconnect();
  });

  it("keeps disabled mode inert and validates parameter schemas directly", () => {
    const descriptor: CommandDescriptor = {
      id: "demo.test",
      name: "Test",
      description: "Test schema",
      destructive: false,
      mutating: false,
      parameters: [
        { name: "name", label: "Name", type: "string", required: true },
        { name: "count", label: "Count", type: "number", required: false },
        { name: "flag", label: "Flag", type: "boolean", required: false },
        { name: "scope", label: "Scope", type: "select", required: true, options: ["a", "b"] },
      ],
    };
    expect(validateCommandParams(descriptor, { name: "ok", scope: "a", count: 3 })).toEqual({
      ok: true,
      params: { name: "ok", count: 3, scope: "a" },
    });
    expect(validateCommandParams(descriptor, { name: "", scope: "a" }).ok).toBe(false);
    expect(validateCommandParams(descriptor, { name: "ok", scope: "z" }).ok).toBe(false);
    expect(validateCommandParams(descriptor, { name: "ok", scope: "a", extra: 1 }).ok).toBe(false);
    expect(validateCommandParams(descriptor, { name: "ok", scope: "a", count: "3" }).ok).toBe(
      false,
    );

    const originalDev = (globalThis as { __DEV__?: unknown }).__DEV__;
    (globalThis as { __DEV__?: unknown }).__DEV__ = false;
    try {
      const client = createReactoCrown(baseConfig());
      const unregister = client.registerCommand({
        id: "demo.disabled",
        name: "Disabled",
        description: "Should not register",
        handler: () => "never",
      });
      expect(() => unregister()).not.toThrow();
      expect(client.status.state).toBe("disabled");
    } finally {
      (globalThis as { __DEV__?: unknown }).__DEV__ = originalDev;
    }
  });
});
