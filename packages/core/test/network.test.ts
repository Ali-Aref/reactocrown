import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type ServerMessage,
} from "@reactocrown/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    id: "welcome-1",
    timestamp: Date.now(),
    payload: {
      sessionId: "sess_network_1",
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

function baseConfig(overrides: Partial<ReactoCrownConfig> = {}): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_test_network_pairing",
    client: {
      name: "@reactocrown/react-native",
      version: "0.1.0",
      platform: "android",
      deviceName: "Pixel 8",
      appName: "ReactoCrown Playground",
    },
    consoleCapture: false,
    networkCapture: true,
    redaction: { builtInDefaults: true },
    reconnect: { enabled: false },
    random: () => 0.5,
    ...overrides,
  };
}

async function connectClient(config: ReactoCrownConfig): Promise<{
  client: ReturnType<typeof createReactoCrown>;
  transport: FakeTransport;
  factory: TransportFactory;
}> {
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
  return { client, transport, factory };
}

function collectEvents(sent: readonly string[]): Array<Record<string, unknown>> {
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

function networkEvents(sent: readonly string[], type?: string): Array<Record<string, unknown>> {
  return collectEvents(sent).filter(
    (event) =>
      typeof event.type === "string" &&
      event.type.startsWith("network.") &&
      (type === undefined || event.type === type),
  );
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const originalFetch = globalThis.fetch;

describe("@reactocrown/core network capture", () => {
  beforeEach(() => {
    resetNetworkCaptureForTests();
  });

  afterEach(() => {
    resetNetworkCaptureForTests();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("captures sanitized fetch headers and bodies by default, preserves app behavior and tears down", async () => {
    const responseBody = { ok: true, password: "app-password", safe: "visible" };
    const originalResponse = new Response(JSON.stringify(responseBody), {
      status: 200,
      statusText: "OK",
      headers: {
        "content-type": "application/json",
        "content-length": "52",
        "set-cookie": "session=secret-cookie",
        "x-request-id": "req-header-1",
      },
    });
    const originalPromise = Promise.resolve(originalResponse);
    const fakeFetch = vi.fn(() => originalPromise);
    globalThis.fetch = fakeFetch as unknown as typeof fetch;

    const { client, transport } = await connectClient(baseConfig());

    const returned = globalThis.fetch("http://127.0.0.1:7070/v1/tasks?token=secret-query&page=2", {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-auth-token",
        "Content-Type": "application/json",
        "X-Trace": "visible-trace",
      },
      body: JSON.stringify({ title: "Synthetic", password: "secret-body-password" }),
    });
    expect(returned).toBe(originalPromise);
    const response = await returned;
    expect(response).toBe(originalResponse);
    expect(await response.json()).toEqual(responseBody);
    await flushMicrotasks();
    await client.flush();

    const frames = transport.sent;
    const hello = parseClientMessage(frames[0]!);
    expect(hello.type).toBe("control.hello");
    if (hello.type === "control.hello") {
      expect(hello.payload.capabilities).toEqual(["logs", "network"]);
    }

    const starts = networkEvents(frames, "network.start");
    const completes = networkEvents(frames, "network.complete");
    expect(starts).toHaveLength(1);
    expect(completes).toHaveLength(1);
    const startPayload = starts[0]!.payload as Record<string, unknown>;
    expect(startPayload.method).toBe("POST");
    expect(startPayload.transport).toBe("fetch");
    expect(startPayload.url).toContain("token=[redacted]");
    expect(startPayload.url).toContain("page=2");
    expect(startPayload.requestBodyOmitted).toBeUndefined();
    expect(startPayload.requestBody).toMatchObject({
      value: { title: "Synthetic", password: "[redacted]" },
    });
    expect(startPayload.requestHeaders).toMatchObject({
      Authorization: "[redacted]",
      "X-Trace": "visible-trace",
    });
    expect(startPayload.requestSizeBytes).toBeGreaterThan(0);

    const completePayload = completes[0]!.payload as Record<string, unknown>;
    expect(completePayload.requestId).toBe(startPayload.requestId);
    expect(completePayload.status).toBe(200);
    expect(completePayload.statusText).toBe("OK");
    expect(completePayload.responseBodyOmitted).toBeUndefined();
    expect(completePayload.responseBody).toMatchObject({
      value: { ok: true, password: "[redacted]", safe: "visible" },
    });
    expect(completePayload.responseSizeBytes).toBe(52);
    expect(completePayload.responseHeaders).toMatchObject({
      "set-cookie": "[redacted]",
      "x-request-id": "req-header-1",
    });
    expect(typeof completePayload.durationMs).toBe("number");

    const encodedEvents = JSON.stringify(collectEvents(frames));
    expect(encodedEvents).not.toContain("secret-query");
    expect(encodedEvents).not.toContain("secret-auth-token");
    expect(encodedEvents).not.toContain("secret-body-password");
    expect(encodedEvents).not.toContain("secret-cookie");
    expect(encodedEvents).not.toContain("rc_test_network_pairing");

    client.disconnect();
    expect(globalThis.fetch).toBe(fakeFetch);
    const before = networkEvents(transport.sent).length;
    await globalThis.fetch("http://127.0.0.1:7070/v1/after-disconnect");
    await flushMicrotasks();
    await client.flush();
    expect(networkEvents(transport.sent).length).toBe(before);
  });

  it("honors an explicit response body cap without affecting the app response", async () => {
    const smallBody = JSON.stringify({ ok: true, token: "response-secret", note: "visible" });
    const largeBody = "x".repeat(400);
    const fakeFetch = vi
      .fn()
      .mockImplementationOnce(
        async () =>
          new Response(smallBody, {
            status: 201,
            headers: {
              "content-type": "application/json",
              "content-length": String(smallBody.length),
            },
          }),
      )
      .mockImplementationOnce(
        async () =>
          new Response(largeBody, {
            status: 200,
            headers: {
              "content-type": "text/plain",
              "content-length": String(largeBody.length),
            },
          }),
      );
    globalThis.fetch = fakeFetch as unknown as typeof fetch;

    const { client, transport } = await connectClient(
      baseConfig({
        networkCapture: {
          enabled: true,
          maxRequestBodyBytes: 512,
          maxResponseBodyBytes: 96,
        },
      }),
    );

    const first = await globalThis.fetch("http://127.0.0.1:7070/v1/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Synthetic",
        password: "request-secret",
        nested: { ok: true },
      }),
    });
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual(JSON.parse(smallBody));

    const second = await globalThis.fetch("http://127.0.0.1:7070/v1/large");
    expect(second.status).toBe(200);
    expect(await second.text()).toBe(largeBody);

    await flushMicrotasks();
    await client.flush();

    const starts = networkEvents(transport.sent, "network.start");
    const completes = networkEvents(transport.sent, "network.complete");
    expect(starts).toHaveLength(2);
    expect(completes).toHaveLength(2);
    const firstStart = starts[0]!.payload as Record<string, unknown>;
    expect(firstStart.requestBody).toMatchObject({
      value: {
        title: "Synthetic",
        password: "[redacted]",
        nested: { ok: true },
      },
    });
    const firstComplete = completes[0]!.payload as Record<string, unknown>;
    expect(firstComplete.responseBody).toMatchObject({
      value: { ok: true, token: "[redacted]", note: "visible" },
    });
    const secondComplete = completes[1]!.payload as Record<string, unknown>;
    expect(secondComplete.responseBodyOmitted).toBe("too_large");
    expect(secondComplete.responseSizeBytes).toBe(400);

    const encoded = JSON.stringify(transport.sent);
    expect(encoded).not.toContain("request-secret");
    expect(encoded).not.toContain("response-secret");
    client.disconnect();
  });

  it("captures a complete response over 16 MiB and preserves metadata when it cannot fit on the wire", async () => {
    const fullBody = `${"x".repeat(17 * 1024 * 1024)}tail`;
    const oversizedEncodedBody = "\0".repeat(6 * 1024 * 1024);
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(fullBody))
      .mockResolvedValueOnce(new Response(oversizedEncodedBody, { status: 201 }));
    const { client, transport } = await connectClient(
      baseConfig({ redaction: { builtInDefaults: false } }),
    );

    const first = await fetch("http://127.0.0.1:7070/v1/full");
    expect((await first.text()) === fullBody).toBe(true);
    const second = await fetch("http://127.0.0.1:7070/v1/oversized");
    expect((await second.text()) === oversizedEncodedBody).toBe(true);
    await flushMicrotasks();
    await client.flush();

    const [full, oversized] = networkEvents(transport.sent, "network.complete");
    const fullPayload = full?.payload as { responseBody?: { value: unknown; truncated?: boolean } };
    expect(fullPayload?.responseBody?.value === fullBody).toBe(true);
    expect(fullPayload.responseBody?.truncated).toBeUndefined();
    expect(oversized?.payload).toMatchObject({
      status: 201,
      responseSizeBytes: oversizedEncodedBody.length,
      responseBodyOmitted: "too_large",
    });
    expect(oversized?.payload).not.toHaveProperty("responseBody");
    client.disconnect();
  });

  it("captures a bounded text/event-stream response without consuming the app response", async () => {
    const streamBody =
      'data: {"chunk":1,"synthetic":true}\n\ndata: {"chunk":2,"synthetic":true}\n\n';
    const originalResponse = new Response(streamBody, {
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8" },
    });
    const fakeFetch = vi.fn(async () => originalResponse);
    globalThis.fetch = fakeFetch as unknown as typeof fetch;

    const { client, transport } = await connectClient(
      baseConfig({
        networkCapture: { enabled: true, maxResponseBodyBytes: 256 },
      }),
    );

    const returned = await globalThis.fetch("http://127.0.0.1:7070/v1/stream");
    expect(returned).toBe(originalResponse);
    expect(await returned.text()).toBe(streamBody);
    await flushMicrotasks();
    await client.flush();

    const completes = networkEvents(transport.sent, "network.complete");
    expect(completes).toHaveLength(1);
    const payload = completes[0]!.payload as Record<string, unknown>;
    expect(payload.responseBodyOmitted).toBeUndefined();
    expect(payload.responseBody).toMatchObject({ value: streamBody });
    expect(payload.responseSizeBytes).toBe(streamBody.length);
    client.disconnect();
  });

  it("captures full bearer tokens, headers and large bodies without truncation by default", async () => {
    const token = `Bearer ${"t".repeat(5000)}`;
    const responseBody = {
      token: "s".repeat(5000),
      bigText: "x".repeat(60 * 1024),
      values: Array.from({ length: 120 }, (_, index) => index),
    };
    const rawResponse = JSON.stringify(responseBody);
    const requestBody = JSON.stringify({
      token: "q".repeat(5000),
      values: Array.from({ length: 120 }, (_, index) => index),
    });
    const longQuery = "u".repeat(3000);
    const fakeFetch = vi.fn(
      async () =>
        new Response(rawResponse, {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-length": String(rawResponse.length),
          },
        }),
    );
    globalThis.fetch = fakeFetch as unknown as typeof fetch;

    const { client, transport } = await connectClient(
      baseConfig({ redaction: { builtInDefaults: false } }),
    );
    const response = await globalThis.fetch(`http://127.0.0.1:7070/v1/tasks?note=${longQuery}`, {
      method: "POST",
      headers: { Authorization: token, "Content-Type": "application/json" },
      body: requestBody,
    });
    expect(await response.json()).toEqual(responseBody);
    await flushMicrotasks();
    await client.flush();

    const starts = networkEvents(transport.sent, "network.start");
    const completes = networkEvents(transport.sent, "network.complete");
    expect(starts).toHaveLength(1);
    expect(completes).toHaveLength(1);
    const startPayload = starts[0]!.payload as Record<string, unknown>;
    expect(startPayload.url).toContain(longQuery);
    expect((startPayload.requestHeaders as Record<string, string>)?.Authorization).toBe(token);
    expect(startPayload.requestBody).toMatchObject({ value: JSON.parse(requestBody) });
    expect((startPayload.requestBody as Record<string, unknown>).truncated).toBeUndefined();

    const completePayload = completes[0]!.payload as Record<string, unknown>;
    expect(completePayload.responseBodyOmitted).toBeUndefined();
    expect(completePayload.responseBody).toMatchObject({ value: responseBody });
    expect((completePayload.responseBody as Record<string, unknown>).truncated).toBeUndefined();
    client.disconnect();
  });

  it("maps fetch failures and aborts to correlated failure/cancel events", async () => {
    const abortError = Object.assign(new Error("The operation was aborted"), {
      name: "AbortError",
    });
    const networkError = new Error("Network request failed with token=secret-token");
    const fakeFetch = vi.fn().mockRejectedValueOnce(abortError).mockRejectedValueOnce(networkError);
    globalThis.fetch = fakeFetch as unknown as typeof fetch;

    const { client, transport } = await connectClient(baseConfig());

    await expect(globalThis.fetch("http://127.0.0.1:7070/v1/timeout")).rejects.toBe(abortError);
    await expect(globalThis.fetch("http://127.0.0.1:7070/v1/errors")).rejects.toBe(networkError);
    await flushMicrotasks();
    await client.flush();

    const starts = networkEvents(transport.sent, "network.start");
    const cancels = networkEvents(transport.sent, "network.cancel");
    const failures = networkEvents(transport.sent, "network.failure");
    expect(starts).toHaveLength(2);
    expect(cancels).toHaveLength(1);
    expect(failures).toHaveLength(1);
    const cancelPayload = cancels[0]!.payload as Record<string, unknown>;
    expect(cancelPayload.requestId).toBe((starts[0]!.payload as Record<string, unknown>).requestId);
    const failurePayload = failures[0]!.payload as Record<string, unknown>;
    expect(failurePayload.requestId).toBe(
      (starts[1]!.payload as Record<string, unknown>).requestId,
    );
    expect(failurePayload.errorMessage).toContain("[redacted]");
    expect(JSON.stringify(transport.sent)).not.toContain("secret-token");
    client.disconnect();
  });

  it("is completely inert when disabled", async () => {
    const fakeFetch = vi.fn(async () => new Response("ok", { status: 200 }));
    globalThis.fetch = fakeFetch as unknown as typeof fetch;
    const { client, transport } = await connectClient(baseConfig({ networkCapture: false }));
    expect(globalThis.fetch).toBe(fakeFetch);
    await globalThis.fetch("http://127.0.0.1:7070/v1/tasks");
    await flushMicrotasks();
    await client.flush();
    const hello = parseClientMessage(transport.sent[0]!);
    if (hello.type === "control.hello") {
      expect(hello.payload.capabilities).toEqual(["logs"]);
    }
    expect(networkEvents(transport.sent)).toHaveLength(0);
    client.disconnect();
  });
});
