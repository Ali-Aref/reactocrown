import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
} from "@reactocrown/protocol";
import { describe, expect, it, vi } from "vitest";
import { WebSocketTransport, type Transport } from "../src/index";
import { createReactoCrown } from "../src/index";

function fakeTransport(): {
  transport: Transport;
  sent: string[];
  open: () => void;
  receive: (data: string) => void;
} {
  const sent: string[] = [];
  const transport: Transport = {
    connect: () => undefined,
    send: (data: string) => {
      sent.push(data);
    },
    close: () => undefined,
  };
  return {
    transport,
    sent,
    open: () => transport.onOpen?.(),
    receive: (data: string) => transport.onMessage?.(data),
  };
}

describe("@reactocrown/react-native", () => {
  it("fills React Native device metadata and merges overrides", async () => {
    let created: ReturnType<typeof fakeTransport> | null = null;
    const client = createReactoCrown({
      url: "ws://127.0.0.1:9090",
      token: "rc_native_token",
      client: { deviceName: "Pixel 10a", appName: "ReactoCrown Playground" },
      transportFactory: () => {
        created = fakeTransport();
        return created.transport;
      },
      reconnect: { enabled: false },
    });
    const promise = client.connect();
    expect(created).not.toBeNull();
    created!.open();
    const hello = parseClientMessage(created!.sent[0]!);
    expect(hello.type).toBe("control.hello");
    if (hello.type === "control.hello") {
      expect(hello.payload.client).toMatchObject({
        name: "@reactocrown/react-native",
        version: "0.1.0",
        platform: "android",
        osVersion: "36",
        deviceName: "Pixel 10a",
        appName: "ReactoCrown Playground",
      });
      expect(hello.payload.pairingToken).toBe("rc_native_token");
    }
    created!.receive(
      serializeServerMessage({
        v: PROTOCOL_VERSION,
        type: "control.welcome",
        id: "welcome-1",
        timestamp: Date.now(),
        payload: {
          sessionId: "sess_native_1",
          protocolVersion: 1,
          server: { name: "ReactoCrown", version: "0.1.0" },
          heartbeatIntervalMs: 15000,
          heartbeatTimeoutMs: 45000,
          maxFrameBytes: 256 * 1024,
          maxBatchEvents: 100,
          maxQueueEvents: 500,
          resume: false,
          capabilities: ["logs"],
        },
      }),
    );
    await promise;
    expect(client.status.state).toBe("connected");
    client.info("hello from native");
    await client.flush();
    expect(created!.sent).toHaveLength(2);
    const batch = parseClientMessage(created!.sent[1]!);
    expect(batch.type).toBe("event.batch");
    client.disconnect();
  });

  it("stays inert when disabled at the entry point", async () => {
    const factory = vi.fn();
    const client = createReactoCrown({
      url: "ws://127.0.0.1:9090",
      token: "rc_native_token",
      enabled: false,
      transportFactory: factory,
    });
    client.info("should not leave the app");
    await client.connect();
    expect(factory).not.toHaveBeenCalled();
    expect(client.status.state).toBe("disabled");
  });
});

describe("WebSocketTransport", () => {
  it("bridges to the standard WebSocket API and ignores stale sockets", () => {
    class FakeWebSocket {
      static instances: FakeWebSocket[] = [];
      readyState = 0;
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onclose: ((event: { code: number; reason: string }) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      sent: string[] = [];
      closed: Array<[number | undefined, string | undefined]> = [];
      constructor(public url: string) {
        FakeWebSocket.instances.push(this);
      }
      send(data: string) {
        this.sent.push(data);
      }
      close(code?: number, reason?: string) {
        this.closed.push([code, reason]);
      }
    }
    const original = (globalThis as { WebSocket?: unknown }).WebSocket;
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeWebSocket;
    try {
      const transport = new WebSocketTransport("ws://127.0.0.1:9090");
      const opened = vi.fn();
      const messages: string[] = [];
      const closed = vi.fn();
      transport.onOpen = opened;
      transport.onMessage = (data) => messages.push(data);
      transport.onClose = closed;
      transport.connect();
      const socket = FakeWebSocket.instances[0]!;
      expect(socket.url).toBe("ws://127.0.0.1:9090");
      // Sending before open throws without touching the app state.
      expect(() => transport.send("early")).toThrow(/not open/);
      socket.readyState = 1;
      socket.onopen?.({});
      expect(opened).toHaveBeenCalledTimes(1);
      transport.send("hello");
      expect(socket.sent).toEqual(["hello"]);
      socket.onmessage?.({ data: "frame" });
      expect(messages).toEqual(["frame"]);
      socket.onclose?.({ code: 1001, reason: "restart" });
      expect(closed).toHaveBeenCalledWith({ code: 1001, reason: "restart" });
      transport.close(1000, "bye");
      expect(socket.closed).toHaveLength(1);
      expect(socket.onmessage).toBeNull();
    } finally {
      (globalThis as { WebSocket?: unknown }).WebSocket = original;
    }
  });
});
