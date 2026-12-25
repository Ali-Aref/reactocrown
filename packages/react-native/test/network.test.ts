import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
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

type XhrOutcome = "load" | "error" | "abort" | "timeout";

interface FakeXhrResponse {
  outcome?: XhrOutcome;
  status?: number;
  statusText?: string;
  body?: string;
  headers?: string;
}

function defaultXhrResponse(): FakeXhrResponse {
  return {
    outcome: "load",
    status: 200,
    statusText: "OK",
    body: '{"ok":true,"token":"fake-response-secret"}',
    headers:
      "content-type: application/json\r\ncontent-length: 42\r\nset-cookie: session=fake-cookie-secret\r\n",
  };
}

class FakeXMLHttpRequest {
  static instances: FakeXMLHttpRequest[] = [];
  static responder: (xhr: FakeXMLHttpRequest) => FakeXhrResponse = defaultXhrResponse;

  readyState = 0;
  status = 0;
  statusText = "";
  responseText = "";
  response: unknown = "";
  responseType = "";
  responseURL = "";
  method = "";
  url = "";
  requestHeaders: Record<string, string> = {};
  sentBody: unknown = null;
  responseHeaders = "";
  onreadystatechange: ((event?: unknown) => void) | null = null;
  onloadend: ((event?: unknown) => void) | null = null;
  onload: ((event?: unknown) => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;
  onabort: ((event?: unknown) => void) | null = null;
  ontimeout: ((event?: unknown) => void) | null = null;
  upload = {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  private listeners = new Map<string, Set<(event?: unknown) => void>>();

  constructor() {
    FakeXMLHttpRequest.instances.push(this);
  }

  open(method: string, url: string | URL): void {
    this.method = method;
    this.url = String(url);
    this.readyState = 1;
  }

  setRequestHeader(name: string, value: string): void {
    this.requestHeaders[name] = value;
  }

  getAllResponseHeaders(): string {
    return this.responseHeaders;
  }

  addEventListener(type: string, listener: (event?: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event?: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private dispatch(type: string): void {
    const event = { type, target: this, currentTarget: this };
    for (const listener of Array.from(this.listeners.get(type) ?? [])) {
      listener(event);
    }
    const handler = (this as unknown as Record<string, unknown>)[`on${type}`];
    if (typeof handler === "function") {
      (handler as (event: unknown) => void).call(this, event);
    }
  }

  send(body?: unknown): void {
    this.sentBody = body ?? null;
    const spec = FakeXMLHttpRequest.responder(this);
    if (spec.outcome === "load") {
      queueMicrotask(() => {
        this.readyState = 4;
        this.status = spec.status ?? 200;
        this.statusText = spec.statusText ?? "OK";
        this.responseHeaders = spec.headers ?? "";
        this.responseText = spec.body ?? "";
        this.response =
          this.responseType === "json"
            ? (JSON.parse(this.responseText) as unknown)
            : this.responseText;
        this.dispatch("readystatechange");
        this.dispatch("load");
        this.dispatch("loadend");
      });
      return;
    }
    const outcome = spec.outcome ?? "error";
    queueMicrotask(() => {
      this.readyState = 4;
      this.status = 0;
      this.dispatch(outcome);
      this.dispatch("loadend");
    });
  }
}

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
    id: "welcome-native-net",
    timestamp: Date.now(),
    payload: {
      sessionId: "sess_native_net",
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

async function connectClient(config: ReactoCrownConfig): Promise<{
  client: ReturnType<typeof createReactoCrown>;
  transport: FakeTransport;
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
  return { client, transport };
}

function baseConfig(overrides: Partial<ReactoCrownConfig> = {}): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_native_net_token",
    consoleCapture: false,
    networkCapture: {
      enabled: true,
      captureRequestBodies: true,
      captureResponseBodies: true,
    },
    redaction: { builtInDefaults: true },
    reconnect: { enabled: false },
    ...overrides,
  };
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

const originalXhr = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
const originalFetch = globalThis.fetch;

function installFakeXhr(): void {
  FakeXMLHttpRequest.instances = [];
  FakeXMLHttpRequest.responder = defaultXhrResponse;
  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FakeXMLHttpRequest;
}

describe("@reactocrown/react-native XHR and Axios network capture", () => {
  beforeEach(() => {
    resetNetworkCaptureForTests();
    installFakeXhr();
  });

  afterEach(() => {
    resetNetworkCaptureForTests();
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = originalXhr;
    globalThis.fetch = originalFetch;
  });

  it("captures XHR responses, aborts and timeouts while preserving app events", async () => {
    const { client, transport } = await connectClient(baseConfig());
    let appLoaded = false;
    const xhr = new XMLHttpRequest();
    xhr.addEventListener("load", () => {
      appLoaded = true;
    });
    xhr.open("POST", "http://127.0.0.1:7070/v1/tasks?token=xhr-query-secret");
    xhr.setRequestHeader("Authorization", "Bearer xhr-auth-secret");
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.send(JSON.stringify({ title: "Synthetic XHR", password: "xhr-body-secret" }));
    await flushMicrotasks();
    expect(appLoaded).toBe(true);
    expect(xhr.status).toBe(200);
    expect(xhr.responseText).toContain("fake-response-secret");

    FakeXMLHttpRequest.responder = () => ({ outcome: "abort" });
    const aborted = new XMLHttpRequest();
    aborted.open("GET", "http://127.0.0.1:7070/v1/timeout");
    aborted.send();
    await flushMicrotasks();

    FakeXMLHttpRequest.responder = () => ({ outcome: "timeout" });
    const timedOut = new XMLHttpRequest();
    timedOut.open("GET", "http://127.0.0.1:7070/v1/slow");
    timedOut.send();
    await flushMicrotasks();
    await client.flush();

    const starts = networkEvents(transport.sent, "network.start");
    const completes = networkEvents(transport.sent, "network.complete");
    const cancels = networkEvents(transport.sent, "network.cancel");
    const failures = networkEvents(transport.sent, "network.failure");
    expect(starts).toHaveLength(3);
    expect(completes).toHaveLength(1);
    expect(cancels).toHaveLength(1);
    expect(failures).toHaveLength(1);

    const startPayload = starts[0]!.payload as Record<string, unknown>;
    expect(startPayload.transport).toBe("xhr");
    expect(startPayload.method).toBe("POST");
    expect(startPayload.url).toContain("token=[redacted]");
    expect(startPayload.requestHeaders).toMatchObject({
      Authorization: "[redacted]",
    });
    expect(JSON.stringify(startPayload.requestBody)).toContain("[redacted]");
    const completePayload = completes[0]!.payload as Record<string, unknown>;
    expect(completePayload.status).toBe(200);
    expect(completePayload.requestId).toBe(startPayload.requestId);
    expect(JSON.stringify(completePayload.responseBody)).toContain("[redacted]");
    expect(JSON.stringify(completePayload.responseBody)).toContain("ok");
    const cancelPayload = cancels[0]!.payload as Record<string, unknown>;
    expect(cancelPayload.requestId).toBe((starts[1]!.payload as Record<string, unknown>).requestId);
    const failurePayload = failures[0]!.payload as Record<string, unknown>;
    expect(failurePayload.requestId).toBe(
      (starts[2]!.payload as Record<string, unknown>).requestId,
    );
    expect(failurePayload.timedOut).toBe(true);

    const eventJson = JSON.stringify(collectEvents(transport.sent));
    expect(eventJson).not.toContain("xhr-query-secret");
    expect(eventJson).not.toContain("xhr-auth-secret");
    expect(eventJson).not.toContain("xhr-body-secret");
    expect(eventJson).not.toContain("fake-response-secret");
    expect(eventJson).not.toContain("fake-cookie-secret");
    client.disconnect();
  });

  it("does not double-capture fetch implemented on top of XMLHttpRequest", async () => {
    const fakeFetchOverXhr = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(init?.method ?? "GET", String(input), true);
        xhr.onload = () => {
          resolve(
            new Response(xhr.responseText, { status: xhr.status, statusText: xhr.statusText }),
          );
        };
        xhr.onerror = () => reject(new Error("network error"));
        xhr.send(init?.body ?? null);
      });
    };
    globalThis.fetch = fakeFetchOverXhr as typeof fetch;
    const { client, transport } = await connectClient(baseConfig());

    const response = await globalThis.fetch("http://127.0.0.1:7070/v1/tasks", {
      method: "GET",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    await flushMicrotasks();
    await client.flush();

    const starts = networkEvents(transport.sent, "network.start");
    const completes = networkEvents(transport.sent, "network.complete");
    expect(starts).toHaveLength(1);
    expect(completes).toHaveLength(1);
    expect((starts[0]!.payload as Record<string, unknown>).transport).toBe("fetch");
    expect(
      networkEvents(transport.sent).every((event) => {
        const payload = event.payload as Record<string, unknown>;
        return payload.requestId !== undefined;
      }),
    ).toBe(true);
    client.disconnect();
  });

  it("captures Axios requests through its XHR adapter exactly once", async () => {
    FakeXMLHttpRequest.responder = () => ({
      outcome: "load",
      status: 201,
      statusText: "Created",
      body: '{"ok":true,"token":"axios-response-secret","note":"visible"}',
      headers:
        "content-type: application/json\r\ncontent-length: 52\r\nset-cookie: session=axios-cookie-secret\r\n",
    });
    const { client, transport } = await connectClient(baseConfig());
    const { default: axios } = await import("axios");
    const instance = axios.create({ adapter: "xhr" });

    const response = await instance.post(
      "http://127.0.0.1:7070/v1/tasks?token=axios-query-secret",
      { title: "Axios synthetic", password: "axios-body-secret" },
      {
        headers: {
          Authorization: "Bearer axios-auth-secret",
          "Content-Type": "application/json",
        },
      },
    );
    expect(response.status).toBe(201);
    expect(response.data).toEqual({
      ok: true,
      token: "axios-response-secret",
      note: "visible",
    });
    await flushMicrotasks();
    await client.flush();

    const starts = networkEvents(transport.sent, "network.start");
    const completes = networkEvents(transport.sent, "network.complete");
    expect(starts).toHaveLength(1);
    expect(completes).toHaveLength(1);
    const startPayload = starts[0]!.payload as Record<string, unknown>;
    expect(startPayload.transport).toBe("xhr");
    expect(startPayload.method).toBe("POST");
    expect(startPayload.url).toContain("token=[redacted]");
    const completePayload = completes[0]!.payload as Record<string, unknown>;
    expect(completePayload.requestId).toBe(startPayload.requestId);
    expect(completePayload.status).toBe(201);
    const eventJson = JSON.stringify(collectEvents(transport.sent));
    expect(eventJson).not.toContain("axios-query-secret");
    expect(eventJson).not.toContain("axios-auth-secret");
    expect(eventJson).not.toContain("axios-body-secret");
    expect(eventJson).not.toContain("axios-response-secret");
    expect(eventJson).not.toContain("axios-cookie-secret");
    expect(eventJson).toContain("visible");
    client.disconnect();
  });
});
