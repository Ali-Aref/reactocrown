import {
  PROTOCOL_VERSION,
  parseClientMessage,
  serializeServerMessage,
  type ServerMessage,
} from "@reactocrown/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consoleArgsToLog,
  createReactoCrown,
  createRedactor,
  registerConsoleCapture,
  type ReactoCrownConfig,
  type Transport,
} from "../src/index";

const originalConsole = {
  trace: console.trace,
  debug: console.debug,
  log: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error,
};

function restoreRealConsole(): void {
  console.trace = originalConsole.trace;
  console.debug = originalConsole.debug;
  console.log = originalConsole.log;
  console.info = originalConsole.info;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
}

function makeConsoleStubs() {
  const calls: Array<{ method: string; args: unknown[]; self: unknown }> = [];
  const stubs = {} as Record<string, (...args: unknown[]) => unknown>;
  for (const method of ["trace", "debug", "log", "info", "warn", "error"] as const) {
    stubs[method] = vi.fn(function (this: unknown, ...args: unknown[]) {
      calls.push({ method, args, self: this });
      return `return:${method}`;
    });
  }
  Object.assign(console, stubs);
  return { calls, stubs };
}

function welcome(): ServerMessage {
  return {
    v: PROTOCOL_VERSION,
    type: "control.welcome",
    id: "welcome-1",
    timestamp: Date.now(),
    payload: {
      sessionId: "sess_console_1",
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
  };
}

interface FakeTransport {
  transport: Transport;
  open(): void;
  receive(message: ServerMessage): void;
  sent: string[];
}

function makeTransport(): FakeTransport {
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
  return fake;
}

function config(overrides: Partial<ReactoCrownConfig> = {}): ReactoCrownConfig {
  return {
    url: "ws://127.0.0.1:9090",
    token: "rc_console_test_token",
    client: { name: "@reactocrown/react-native", version: "0.1.0", appName: "Console Test" },
    capabilities: ["logs"],
    redaction: { builtInDefaults: true },
    reconnect: { enabled: false },
    ...overrides,
  };
}

afterEach(() => {
  restoreRealConsole();
  vi.restoreAllMocks();
});

describe("opt-in reversible console interception", () => {
  it("does nothing in disabled mode", () => {
    const { stubs } = makeConsoleStubs();
    const client = createReactoCrown(config({ enabled: false, consoleCapture: true }));
    console.info("disabled client should ignore this");
    expect(console.info).toBe(stubs.info);
    expect(client.status.state).toBe("disabled");
    client.disconnect();
    expect(console.info).toBe(stubs.info);
  });

  it("captures all levels while preserving original behavior, return values and `this`", async () => {
    const { calls, stubs } = makeConsoleStubs();
    const fake = makeTransport();
    const client = createReactoCrown(
      config({ consoleCapture: true, transportFactory: () => fake.transport }),
    );

    const consoleObject = console;
    const result = console.info("Visible message", { token: "secret-token", safe: "shown" });
    expect(result).toBe("return:info");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("info");
    expect(calls[0]?.self).toBe(consoleObject);
    expect(calls[0]?.args).toHaveLength(2);

    console.trace("trace message");
    console.debug("debug message");
    console.log("log message");
    console.warn("warn message");
    console.error("error message");
    expect(client.status.queueSize).toBe(6);

    const promise = client.connect();
    fake.open();
    fake.receive(welcome());
    await promise;
    await client.flush();

    const batches = fake.sent
      .slice(1)
      .map((frame) => parseClientMessage(frame))
      .filter(
        (message): message is Extract<typeof message, { type: "event.batch" }> =>
          message.type === "event.batch",
      );
    const events = batches.flatMap((batch) => batch.payload.events);
    expect(events).toHaveLength(6);
    const levels = events.map((event) =>
      event.type === "log.entry" ? event.payload.level : "non-log",
    );
    expect(levels).toEqual(["info", "trace", "debug", "info", "warning", "error"]);
    const info = events[0];
    expect(info?.type).toBe("log.entry");
    if (info?.type === "log.entry") {
      expect(info.payload.message).toBe("Visible message");
      expect(info.payload.source).toBe("console.info");
      expect(JSON.stringify(info.payload.args)).not.toContain("secret-token");
      expect(JSON.stringify(info.payload.args)).toContain("shown");
      expect(info.payload.args?.[0]).toMatchObject({ token: "[redacted]", safe: "shown" });
    }
    const errorEvent = events[5];
    if (errorEvent?.type === "log.entry") {
      expect(errorEvent.payload.stack).toContain("error message");
    }

    client.disconnect();
    expect(console.info).toBe(stubs.info);
    expect(console.error).toBe(stubs.error);
  });

  it("shares one hook across clients and restores console only after the last disconnect", () => {
    const { calls, stubs } = makeConsoleStubs();
    const first = createReactoCrown(config({ consoleCapture: true }));
    const second = createReactoCrown(
      config({ consoleCapture: { enabled: true, levels: ["warn"] } }),
    );
    const wrapper = console.info;
    expect(wrapper).not.toBe(stubs.info);

    // Fast Refresh style re-registration must not wrap the existing wrapper again.
    const extra = registerConsoleCapture(() => undefined);
    expect(console.info).toBe(wrapper);
    console.info("first");
    expect(calls.filter((call) => call.method === "info")).toHaveLength(1);

    console.warn("warn");
    expect(first.status.queueSize).toBe(2);
    expect(second.status.queueSize).toBe(1);

    first.disconnect();
    expect(console.info).not.toBe(stubs.info);
    console.info("still captured by second/extra");

    extra();
    second.disconnect();
    expect(console.info).toBe(stubs.info);
    expect(console.warn).toBe(stubs.warn);

    // Reconnect reinstalls the hook and disconnect restores it again.
    void first.connect().catch(() => undefined);
    expect(console.info).not.toBe(stubs.info);
    first.disconnect();
    expect(console.info).toBe(stubs.info);
  });

  it("prevents recursive capture when an original console method writes inside the hook", () => {
    const received: string[] = [];
    const originalInfo = vi.fn((...args: unknown[]) => {
      console.warn("warn from original", ...args);
    });
    const originalWarn = vi.fn();
    console.info = originalInfo;
    console.warn = originalWarn;
    const dispose = registerConsoleCapture((method) => {
      received.push(method);
    });
    console.info("hello");
    expect(received).toEqual(["info"]);
    expect(originalInfo).toHaveBeenCalledTimes(1);
    expect(originalWarn).toHaveBeenCalledTimes(1);
    dispose();
    expect(console.info).toBe(originalInfo);
  });

  it("handles circular values, errors and avoids capture in disabled release mode", () => {
    const original = console.info;
    const client = createReactoCrown(config({ consoleCapture: true }));
    const circular: Record<string, unknown> = { name: "root" };
    circular.self = circular;
    const entry = consoleArgsToLog("info", [circular], createRedactor());
    expect(entry.message).toContain("[Circular]");
    client.disconnect();
    expect(console.info).toBe(original);

    const error = new Error("boom");
    const errorEntry = consoleArgsToLog("error", [error, { password: "secret" }], createRedactor());
    expect(errorEntry.message).toBe("Error: boom");
    expect(errorEntry.stack).toContain("Error: boom");
    expect(errorEntry.args).toHaveLength(1);
  });
});
