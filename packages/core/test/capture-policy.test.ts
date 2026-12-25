import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type CapturePolicyPayload,
  type ServerMessage,
} from "@reactocrown/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createReactoCrown,
  resetNetworkCaptureForTests,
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
      const fake: FakeTransport = {
        transport,
        sent,
        open: () => transport.onOpen?.(),
        receive: (message) => transport.onMessage?.(serializeServerMessage(message)),
      };
      transports.push(fake);
      return transport;
    },
  };
}

function welcome(): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.welcome",
    id: "welcome-policy",
    timestamp: Date.now(),
    payload: {
      sessionId: "sess_policy_1",
      protocolVersion: PROTOCOL_VERSION,
      server: { name: "ReactoCrown", version: "0.1.0" },
      heartbeatIntervalMs: 15000,
      heartbeatTimeoutMs: 45000,
      maxFrameBytes: 256 * 1024,
      maxBatchEvents: 100,
      maxQueueEvents: 500,
      resume: false,
      capabilities: ["logs", "network"],
    },
  };
}

function policy(overrides: Partial<CapturePolicyPayload> = {}): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.capture_policy",
    id: "policy-1",
    timestamp: Date.now(),
    payload: {
      maxMessageChars: 300,
      maxQueueEvents: 2,
      maxPayloadBytes: 1024,
      redactionFields: ["remoteSecret"],
      redactionHeaders: ["x-tenant-secret"],
      redactionQueryParams: ["shareToken"],
      excludedEndpoints: ["/v1/health"],
      allowNetworkBodies: false,
      ...overrides,
    },
  };
}

function baseConfig(overrides: Partial<ReactoCrownConfig> = {}): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_test_policy_credential",
    client: {
      name: "@reactocrown/react-native",
      version: "0.1.0",
      platform: "android",
      deviceName: "Pixel 8",
    },
    consoleCapture: false,
    networkCapture: {
      enabled: true,
      captureRequestBodies: true,
      captureResponseBodies: true,
    },
    batching: { intervalMs: 60_000, maxEvents: 100, maxBytes: 64 * 1024 },
    reconnect: { enabled: false },
    random: () => 0.5,
    ...overrides,
  };
}

async function connected(config: ReactoCrownConfig) {
  const { factory, transports } = createFakeFactory();
  const client = createReactoCrown({ ...config, transportFactory: factory });
  const promise = client.connect();
  await Promise.resolve();
  const transport = transports[0];
  if (!transport) {
    throw new Error("transport not created");
  }
  transport.open();
  transport.receive(welcome());
  await promise;
  return { client, transport };
}

function collectEvents(sent: readonly string[]) {
  const events: Array<Record<string, unknown>> = [];
  for (const frame of sent) {
    const message = parseClientMessage(frame);
    if (message.type === "event.batch") {
      for (const event of message.payload.events) {
        events.push(event as unknown as Record<string, unknown>);
      }
    }
  }
  return events;
}

describe("server capture policy", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetNetworkCaptureForTests();
  });

  afterEach(() => {
    resetNetworkCaptureForTests();
    globalThis.fetch = originalFetch;
  });

  it("narrows log length, queue bounds and adds redaction without widening client capture", async () => {
    const { client, transport } = await connected(baseConfig());
    transport.receive(policy({ revealSensitiveValues: false }));

    client.info(
      `remoteSecret=hidden ${"x".repeat(500)} shareToken=query-secret customerEmail=visible`,
      { remoteSecret: "hidden-arg", customerEmail: "visible-arg", safe: "ok" },
    );
    client.flush();
    const logs = collectEvents(transport.sent).filter((event) => event.type === "log.entry");
    expect(logs.length).toBe(1);
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain("hidden");
    expect(serialized).not.toContain("query-secret");
    expect(serialized).toContain("visible");
    expect(serialized).toContain("[redacted]");
    const message = (logs[0]?.payload as { message: string }).message;
    expect(Array.from(message).length).toBeLessThanOrEqual(300);

    client.info("second");
    client.info("third");
    client.info("fourth");
    expect(client.status.queueSize).toBeLessThanOrEqual(2);
    expect(client.status.droppedEvents).toBeGreaterThanOrEqual(1);
    client.disconnect();
  });

  it("keeps a stricter client queue even if the server policy is larger", async () => {
    const { client, transport } = await connected(
      baseConfig({ queue: { maxEvents: 1, maxBytes: 1024 } }),
    );
    transport.receive(policy({ maxQueueEvents: 500 }));
    client.info("one");
    client.info("two");
    expect(client.status.queueSize).toBeLessThanOrEqual(1);
    expect(client.status.droppedEvents).toBeGreaterThanOrEqual(1);
    expect(client.status.server?.maxQueueEvents).toBe(500);
    client.disconnect();
  });

  it("drops excluded endpoints and forces network bodies off", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      return new Response(JSON.stringify({ ok: true, path: url }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const { client, transport } = await connected(baseConfig());
    transport.receive(policy());

    await fetch("http://127.0.0.1:7070/v1/health", {
      method: "POST",
      body: JSON.stringify({ password: "app-only" }),
      headers: { "content-type": "application/json", "x-tenant-secret": "header-secret" },
    });
    await fetch("http://127.0.0.1:7070/v1/tasks?shareToken=query-secret", {
      method: "POST",
      body: JSON.stringify({ customerEmail: "not-masked", note: "keep" }),
      headers: { "content-type": "application/json", "x-tenant-secret": "header-secret" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    client.flush();

    const events = collectEvents(transport.sent);
    const starts = events.filter((event) => event.type === "network.start");
    expect(starts).toHaveLength(1);
    const start = starts[0]!.payload as {
      url: string;
      requestHeaders?: Record<string, string>;
      requestBodyOmitted?: string;
      requestBody?: unknown;
    };
    expect(start.url).toContain("/v1/tasks");
    expect(start.url).not.toContain("query-secret");
    expect(start.requestHeaders?.["x-tenant-secret"]).toBe("[redacted]");
    expect(start.requestBodyOmitted).toBe("capture_disabled");
    expect(start.requestBody).toBeUndefined();

    const completes = events.filter((event) => event.type === "network.complete");
    expect(completes).toHaveLength(1);
    const complete = completes[0]!.payload as { responseBodyOmitted?: string };
    expect(complete.responseBodyOmitted).toBe("capture_disabled");
    client.disconnect();
  });

  it("reveals sensitive values by default and keeps the pairing credential masked", async () => {
    const { client, transport } = await connected(baseConfig());
    const token = "rc_test_policy_credential";
    client.info(`password=synthetic-password token=${token} remoteSecret=synthetic-remote`, {
      password: "raw-password",
      customerEmail: "raw@example.invalid",
      safe: "ok",
    });
    client.flush();
    const logs = collectEvents(transport.sent).filter((event) => event.type === "log.entry");
    expect(logs).toHaveLength(1);
    const serialized = JSON.stringify(logs);
    expect(serialized).toContain("synthetic-password");
    expect(serialized).toContain("synthetic-remote");
    expect(serialized).toContain("raw-password");
    expect(serialized).toContain("raw@example.invalid");
    expect(serialized).not.toContain(token);
    expect(serialized).toContain("token=[redacted]");
    client.disconnect();
  });

  it("honors explicit SDK redaction even while the server reveals sensitive values", async () => {
    const { client, transport } = await connected(
      baseConfig({
        redaction: {
          fields: ["customerEmail"],
          headers: ["x-keep-secret"],
          queryParams: ["keepToken"],
          secrets: ["explicit-secret"],
        },
      }),
    );
    transport.receive(policy({ revealSensitiveValues: true }));
    client.info("explicit-secret customerEmail=secret@example.invalid password=visible-password", {
      customerEmail: "hidden-email",
      password: "visible-password",
    });
    client.flush();
    const logs = collectEvents(transport.sent).filter((event) => event.type === "log.entry");
    expect(logs).toHaveLength(1);
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain("explicit-secret");
    expect(serialized).not.toContain("secret@example.invalid");
    expect(serialized).not.toContain("hidden-email");
    expect(serialized).toContain("visible-password");
    expect(serialized).toContain("[redacted]");
    client.disconnect();
  });

  it("notifies first-party extensions when capture redaction policy changes", async () => {
    const { client, transport } = await connected(baseConfig());
    const updates: Array<{ builtInDefaults: boolean; fields: string[] }> = [];
    client.use({
      name: "policy-observer",
      start(context) {
        const record = (policy: ReturnType<typeof context.redaction>) => {
          updates.push({ builtInDefaults: policy.builtInDefaults, fields: [...policy.fields] });
        };
        record(context.redaction());
        const unsubscribe = context.onRedactionChange(record);
        return () => unsubscribe();
      },
    });
    transport.receive(policy({ revealSensitiveValues: false }));
    transport.receive(policy({ revealSensitiveValues: true }));
    expect(updates[0]).toEqual({ builtInDefaults: false, fields: [] });
    expect(updates[1]).toEqual({ builtInDefaults: true, fields: ["remoteSecret"] });
    expect(updates[2]).toEqual({ builtInDefaults: false, fields: [] });
    client.disconnect();
  });

  it("toggles response to capture policy updates live", async () => {
    const { client, transport } = await connected(baseConfig());
    transport.receive(policy({ revealSensitiveValues: true }));
    client.info("password=live-visible-secret");
    client.flush();
    transport.receive(policy({ revealSensitiveValues: false }));
    client.info("password=live-hidden-secret");
    client.flush();
    const logs = collectEvents(transport.sent).filter((event) => event.type === "log.entry");
    const encoded = JSON.stringify(logs);
    expect(encoded).toContain("live-visible-secret");
    expect(encoded).not.toContain("live-hidden-secret");
    expect(encoded).toContain("password=[redacted]");
    client.disconnect();
  });
});
