import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReactoCrownError, createReactoCrown } from "../../packages/react-native/src/index";
import { QueryClient } from "@tanstack/react-query";
import { createReactQueryExtension } from "../../packages/react-query/src/index";
import { createReactNavigationExtension } from "../../packages/navigation/src/index";
import { createZustandStateExtension } from "../../packages/zustand/src/index";
import { createStorageExtension, type StorageProviderAdapter } from "../../packages/core/src/index";

interface ReadyInfo {
  port: number;
  address: string;
  token: string;
  expiresAtMs: number;
}

interface ServerHarness {
  child: ChildProcessWithoutNullStreams;
  ready: ReadyInfo;
  logLines: string[];
  deviceLines: string[];
  networkLines: string[];
  stateLines: string[];
  storageLines: string[];
  queryLines: string[];
  navigationLines: string[];
  commandLines: string[];
  waitForLog(predicate: (line: string) => boolean, timeoutMs?: number): Promise<string>;
  waitForDevice(predicate: (line: string) => boolean, timeoutMs?: number): Promise<string>;
  waitForNetwork(timeoutMs?: number): Promise<string>;
  waitForStateCount(count: number, timeoutMs?: number): Promise<void>;
  waitForStorageCount(count: number, timeoutMs?: number): Promise<void>;
  waitForQueryCount(count: number, timeoutMs?: number): Promise<void>;
  waitForNavigationCount(count: number, timeoutMs?: number): Promise<void>;
  waitForCommandCount(count: number, timeoutMs?: number): Promise<void>;
  stop(): Promise<void>;
}

const devServerBinary = resolve(process.cwd(), "target/debug/examples/dev_server");
const fixtureServerScript = resolve(process.cwd(), "tools/fixture-api/server.mjs");

function freeLoopbackPort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolvePort(port);
        }
      });
    });
  });
}

function spawnHarness(options: { port?: number; token?: string } = {}): Promise<ServerHarness> {
  return new Promise((resolvePromise, reject) => {
    if (!existsSync(devServerBinary)) {
      reject(
        new Error(
          `Missing ${devServerBinary}; run cargo build -p reactocrown-server --example dev_server first.`,
        ),
      );
      return;
    }
    const args = ["--port", String(options.port ?? 0)];
    if (options.token) {
      args.push("--token", options.token);
    }
    const child = spawn(devServerBinary, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const logLines: string[] = [];
    const deviceLines: string[] = [];
    const networkLines: string[] = [];
    const stateLines: string[] = [];
    const storageLines: string[] = [];
    const queryLines: string[] = [];
    const navigationLines: string[] = [];
    const commandLines: string[] = [];
    const stateWaiters: Array<{
      count: number;
      resolve: () => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    const storageWaiters: Array<{
      count: number;
      resolve: () => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    const queryWaiters: Array<{
      count: number;
      resolve: () => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    const navigationWaiters: Array<{
      count: number;
      resolve: () => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    const commandWaiters: Array<{
      count: number;
      resolve: () => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];
    const notifyStateWaiters = () => {
      for (let index = stateWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = stateWaiters[index]!;
        if (stateLines.length >= waiter.count) {
          clearTimeout(waiter.timer);
          stateWaiters.splice(index, 1);
          waiter.resolve();
        }
      }
    };
    const notifyStorageWaiters = () => {
      for (let index = storageWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = storageWaiters[index]!;
        if (storageLines.length >= waiter.count) {
          clearTimeout(waiter.timer);
          storageWaiters.splice(index, 1);
          waiter.resolve();
        }
      }
    };
    const notifyQueryWaiters = () => {
      for (let index = queryWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = queryWaiters[index]!;
        if (queryLines.length >= waiter.count) {
          clearTimeout(waiter.timer);
          queryWaiters.splice(index, 1);
          waiter.resolve();
        }
      }
    };
    const notifyNavigationWaiters = () => {
      for (let index = navigationWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = navigationWaiters[index]!;
        if (navigationLines.length >= waiter.count) {
          clearTimeout(waiter.timer);
          navigationWaiters.splice(index, 1);
          waiter.resolve();
        }
      }
    };
    const notifyCommandWaiters = () => {
      for (let index = commandWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = commandWaiters[index]!;
        if (commandLines.length >= waiter.count) {
          clearTimeout(waiter.timer);
          commandWaiters.splice(index, 1);
          waiter.resolve();
        }
      }
    };
    const logWaiters: Array<{
      predicate: (line: string) => boolean;
      resolve: (line: string) => void;
    }> = [];
    const deviceWaiters: Array<{
      predicate: (line: string) => boolean;
      resolve: (line: string) => void;
    }> = [];
    const networkWaiters: Array<{ resolve: (line: string) => void }> = [];

    const notifyWaiters = (
      line: string,
      waiters: Array<{ predicate: (line: string) => boolean; resolve: (line: string) => void }>,
    ) => {
      for (let index = waiters.length - 1; index >= 0; index -= 1) {
        const waiter = waiters[index]!;
        if (waiter.predicate(line)) {
          waiters.splice(index, 1);
          waiter.resolve(line);
        }
      }
    };

    let harness: ServerHarness | null = null;
    const reader = createInterface({ input: child.stdout });
    reader.on("line", (line) => {
      if (line.startsWith("LOG ")) {
        const payload = line.slice(4);
        logLines.push(payload);
        notifyWaiters(payload, logWaiters);
      } else if (line.startsWith("DEVICE ")) {
        const payload = line.slice(7);
        deviceLines.push(payload);
        notifyWaiters(payload, deviceWaiters);
      } else if (line === "NETWORK") {
        networkLines.push(line);
        const waiter = networkWaiters.shift();
        waiter?.resolve(line);
      } else if (line === "STATE") {
        stateLines.push(line);
        notifyStateWaiters();
      } else if (line === "STORAGE") {
        storageLines.push(line);
        notifyStorageWaiters();
      } else if (line === "QUERY") {
        queryLines.push(line);
        notifyQueryWaiters();
      } else if (line === "NAVIGATION") {
        navigationLines.push(line);
        notifyNavigationWaiters();
      } else if (line === "COMMANDS") {
        commandLines.push(line);
        notifyCommandWaiters();
      } else if (line.startsWith("READY ") && !harness) {
        try {
          const ready = JSON.parse(line.slice(6)) as ReadyInfo;
          const wait = (
            collection: string[],
            waiters: typeof logWaiters,
            predicate: (line: string) => boolean,
            timeoutMs = 5000,
          ) => {
            const existing = collection.find(predicate);
            if (existing) {
              return Promise.resolve(existing);
            }
            return new Promise<string>((resolveLine, rejectLine) => {
              const waiter = {
                predicate,
                resolve: (value: string) => {
                  clearTimeout(timer);
                  resolveLine(value);
                },
              };
              const timer = setTimeout(() => {
                const index = waiters.indexOf(waiter);
                if (index >= 0) {
                  waiters.splice(index, 1);
                }
                rejectLine(
                  new Error(
                    `Timed out waiting for dev server output. logs=${logLines.length} devices=${deviceLines.length} tail=${JSON.stringify((waiters === logWaiters ? logLines : deviceLines).slice(-3))}`,
                  ),
                );
              }, timeoutMs);
              waiters.push(waiter);
            });
          };
          harness = {
            child,
            ready,
            logLines,
            deviceLines,
            networkLines,
            stateLines,
            storageLines,
            queryLines,
            navigationLines,
            commandLines,
            waitForLog: (predicate, timeoutMs) => wait(logLines, logWaiters, predicate, timeoutMs),
            waitForDevice: (predicate, timeoutMs) =>
              wait(deviceLines, deviceWaiters, predicate, timeoutMs),
            waitForNetwork: (timeoutMs = 5000) => {
              if (networkLines.length > 0) {
                return Promise.resolve(networkLines[networkLines.length - 1]!);
              }
              return new Promise<string>((resolveNetwork, rejectNetwork) => {
                const waiter = {
                  resolve: (line: string) => {
                    clearTimeout(timer);
                    resolveNetwork(line);
                  },
                };
                const timer = setTimeout(() => {
                  const index = networkWaiters.indexOf(waiter);
                  if (index >= 0) {
                    networkWaiters.splice(index, 1);
                  }
                  rejectNetwork(new Error("Timed out waiting for a network event line."));
                }, timeoutMs);
                networkWaiters.push(waiter);
              });
            },
            waitForStateCount: (count, timeoutMs = 5000) => {
              if (stateLines.length >= count) {
                return Promise.resolve();
              }
              return new Promise<void>((resolveState, rejectState) => {
                const waiter = {
                  count,
                  resolve: resolveState,
                  reject: rejectState,
                  timer: setTimeout(() => {
                    const index = stateWaiters.indexOf(waiter);
                    if (index >= 0) {
                      stateWaiters.splice(index, 1);
                    }
                    rejectState(
                      new Error(
                        `Timed out waiting for ${count} state event line(s); saw ${stateLines.length}.`,
                      ),
                    );
                  }, timeoutMs),
                };
                stateWaiters.push(waiter);
              });
            },
            waitForStorageCount: (count, timeoutMs = 5000) => {
              if (storageLines.length >= count) {
                return Promise.resolve();
              }
              return new Promise<void>((resolveStorage, rejectStorage) => {
                const waiter = {
                  count,
                  resolve: resolveStorage,
                  reject: rejectStorage,
                  timer: setTimeout(() => {
                    const index = storageWaiters.indexOf(waiter);
                    if (index >= 0) {
                      storageWaiters.splice(index, 1);
                    }
                    rejectStorage(
                      new Error(
                        `Timed out waiting for ${count} storage event line(s); saw ${storageLines.length}.`,
                      ),
                    );
                  }, timeoutMs),
                };
                storageWaiters.push(waiter);
              });
            },
            waitForQueryCount: (count, timeoutMs = 5000) => {
              if (queryLines.length >= count) {
                return Promise.resolve();
              }
              return new Promise<void>((resolveQuery, rejectQuery) => {
                const waiter = {
                  count,
                  resolve: resolveQuery,
                  reject: rejectQuery,
                  timer: setTimeout(() => {
                    const index = queryWaiters.indexOf(waiter);
                    if (index >= 0) {
                      queryWaiters.splice(index, 1);
                    }
                    rejectQuery(
                      new Error(
                        `Timed out waiting for ${count} query event line(s); saw ${queryLines.length}.`,
                      ),
                    );
                  }, timeoutMs),
                };
                queryWaiters.push(waiter);
              });
            },
            waitForNavigationCount: (count, timeoutMs = 5000) => {
              if (navigationLines.length >= count) {
                return Promise.resolve();
              }
              return new Promise<void>((resolveNavigation, rejectNavigation) => {
                const waiter = {
                  count,
                  resolve: resolveNavigation,
                  reject: rejectNavigation,
                  timer: setTimeout(() => {
                    const index = navigationWaiters.indexOf(waiter);
                    if (index >= 0) {
                      navigationWaiters.splice(index, 1);
                    }
                    rejectNavigation(
                      new Error(
                        `Timed out waiting for ${count} navigation event line(s); saw ${navigationLines.length}.`,
                      ),
                    );
                  }, timeoutMs),
                };
                navigationWaiters.push(waiter);
              });
            },
            waitForCommandCount: (count, timeoutMs = 5000) => {
              if (commandLines.length >= count) {
                return Promise.resolve();
              }
              return new Promise<void>((resolveCommand, rejectCommand) => {
                const waiter = {
                  count,
                  resolve: resolveCommand,
                  reject: rejectCommand,
                  timer: setTimeout(() => {
                    const index = commandWaiters.indexOf(waiter);
                    if (index >= 0) {
                      commandWaiters.splice(index, 1);
                    }
                    rejectCommand(
                      new Error(
                        `Timed out waiting for ${count} command event line(s); saw ${commandLines.length}.`,
                      ),
                    );
                  }, timeoutMs),
                };
                commandWaiters.push(waiter);
              });
            },
            stop: () =>
              new Promise<void>((resolveStop) => {
                if (child.exitCode !== null) {
                  resolveStop();
                  return;
                }
                const timer = setTimeout(() => {
                  child.kill("SIGKILL");
                }, 2000);
                child.once("exit", () => {
                  clearTimeout(timer);
                  resolveStop();
                });
                child.kill("SIGINT");
              }),
          };
          resolvePromise(harness);
        } catch (error) {
          reject(error);
        }
      }
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.once("exit", (code) => {
      if (!harness) {
        reject(new Error(`dev_server exited early (${code}): ${stderr}`));
      }
    });
    child.once("error", reject);
  });
}

describe("real TypeScript SDK to Rust loopback server", () => {
  let server: ServerHarness;

  beforeAll(async () => {
    server = await spawnHarness();
  });

  afterAll(async () => {
    await server.stop();
  });

  it("handshakes, sends a live log and rejects a wrong credential", async () => {
    expect(server.ready.token).toMatch(/^rc_/);
    expect(server.ready.address).toBe(`ws://127.0.0.1:${server.ready.port}`);

    const statuses: string[] = [];
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: {
        deviceName: "Integration Pixel",
        appName: "Integration Playground",
        appVersion: "0.1.0",
        platform: "android",
        deviceId: "integration-device",
        osVersion: "16",
      },
      capabilities: ["logs"],
      reconnect: { enabled: false },
      batching: { intervalMs: 30, maxEvents: 20 },
    });
    client.subscribe((status) => statuses.push(status.state));
    await client.connect();
    expect(client.status.state).toBe("connected");
    expect(client.status.sessionId).toMatch(/^sess_/);
    expect(client.status.server).toMatchObject({
      name: "ReactoCrown",
      version: "0.2.0",
      maxBatchEvents: 100,
    });
    expect(statuses).toContain("authenticating");
    expect(statuses).toContain("connected");

    const sessionId = client.status.sessionId!;
    client.info("hello from real SDK integration", {
      authorization: "Bearer integration-secret-token",
      password: "integration-password",
      safe: "visible",
    });
    const logLine = await server.waitForLog((line) =>
      line.includes("hello from real SDK integration"),
    );
    const log = JSON.parse(logLine) as {
      sessionId: string;
      deviceName: string;
      level: string;
      message: string;
      appName: string;
      source: string | null;
    };
    expect(log.sessionId).toBe(sessionId);
    expect(log.deviceName).toBe("Integration Pixel");
    expect(log.appName).toBe("Integration Playground");
    expect(log.level).toBe("info");
    expect(log.message).toBe("hello from real SDK integration");

    client.warn("warning from real SDK");
    const warningLine = await server.waitForLog((line) => line.includes("warning from real SDK"));
    expect(JSON.parse(warningLine).level).toBe("warning");
    await client.flush();

    const deviceLine = await server.waitForDevice(
      (line) => JSON.parse(line).sessionId === sessionId,
    );
    expect(JSON.parse(deviceLine).capabilities).toEqual(["logs"]);
    expect(JSON.parse(deviceLine).name).toBe("Integration Pixel");
    client.disconnect();
    await server.waitForDevice(
      (line) =>
        JSON.parse(line).sessionId === sessionId && JSON.parse(line).status === "disconnected",
    );

    const unauthorized = createReactoCrown({
      url: server.ready.address,
      token: "rc_wrong_credential",
      reconnect: { enabled: false },
    });
    const rejection = await unauthorized.connect().catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(ReactoCrownError);
    expect((rejection as ReactoCrownError).code).toBe("unauthorized");
    expect(unauthorized.status.state).toBe("rejected");
    expect(unauthorized.status.lastError).toContain("rejected");
    expect(unauthorized.status.lastError).not.toContain("rc_wrong_credential");
    unauthorized.disconnect();
  });

  it("delivers a network lifecycle batch over a real loopback socket", async () => {
    const originalFetch = globalThis.fetch;
    const fakeFetch = async () =>
      new Response(JSON.stringify({ ok: true, token: "integration-response-secret" }), {
        status: 200,
        statusText: "OK",
        headers: {
          "content-type": "application/json",
          "content-length": "46",
          "set-cookie": "session=integration-cookie-secret",
        },
      });
    globalThis.fetch = fakeFetch as unknown as typeof fetch;
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: { deviceName: "Network Integration Pixel", appName: "Network Integration App" },
      capabilities: ["logs"],
      networkCapture: {
        enabled: true,
        captureRequestBodies: true,
        captureResponseBodies: true,
      },
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      const sessionId = client.status.sessionId!;
      const deviceLine = await server.waitForDevice(
        (line) => JSON.parse(line).sessionId === sessionId,
      );
      expect(JSON.parse(deviceLine).capabilities).toEqual(["logs", "network"]);

      const response = await globalThis.fetch(
        "http://127.0.0.1:7070/v1/tasks?token=integration-query-secret",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer integration-auth-secret",
          },
          body: JSON.stringify({
            title: "Synthetic integration request",
            password: "integration-body-secret",
          }),
        },
      );
      expect(await response.json()).toMatchObject({ ok: true });
      await new Promise((resolve) => setTimeout(resolve, 10));
      await client.flush();
      await server.waitForNetwork();
    } finally {
      client.disconnect();
      globalThis.fetch = originalFetch;
    }
  });

  it("delivers WebSocket lifecycle rows over real loopback sockets", async () => {
    const fixturePort = await freeLoopbackPort();
    const fixture = spawn(process.execPath, [fixtureServerScript, "--port", String(fixturePort)], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise<void>((resolveReady, rejectReady) => {
      let output = "";
      const timer = setTimeout(() => {
        rejectReady(new Error(`Fixture server did not start; output=${output}`));
      }, 5000);
      fixture.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString("utf8");
        if (output.includes("fixture API listening")) {
          clearTimeout(timer);
          resolveReady();
        }
      });
      fixture.once("exit", (code) => {
        clearTimeout(timer);
        rejectReady(new Error(`Fixture server exited early (${code}): ${output}`));
      });
    });

    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: { deviceName: "WebSocket Integration Pixel", appName: "WebSocket Integration App" },
      capabilities: ["logs"],
      networkCapture: { enabled: true, fetch: false, xhr: false, websocket: true },
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      expect(client.status.server?.version).toBe("0.2.0");
      const baseline = server.networkLines.length;
      const socket = new WebSocket(
        `ws://127.0.0.1:${fixturePort}/v1/ws?token=integration-ws-secret`,
      );
      await new Promise<void>((resolveOpen, rejectOpen) => {
        socket.addEventListener("open", () => resolveOpen(), { once: true });
        socket.addEventListener("error", () => rejectOpen(new Error("WebSocket failed to open.")), {
          once: true,
        });
      });
      await new Promise<void>((resolveClose) => {
        socket.addEventListener("close", () => resolveClose(), { once: true });
        socket.close(1000, "integration complete");
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await client.flush();
      const startedAt = Date.now();
      while (server.networkLines.length === baseline && Date.now() - startedAt < 3000) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(server.networkLines.length).toBeGreaterThan(baseline);
    } finally {
      client.disconnect();
      fixture.kill("SIGTERM");
    }
  });

  it("publishes Zustand state snapshots and updates over a real socket", async () => {
    interface IntegrationState {
      profile: { displayName: string; password: string };
      token: string;
      sequence: number;
    }
    const createStore = (initial: IntegrationState) => {
      let state = initial;
      const listeners = new Set<(state: unknown, previous: unknown) => void>();
      return {
        getState: () => state,
        subscribe: (listener: (state: unknown, previous: unknown) => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        setState: (next: unknown, replace?: boolean) => {
          const previous = state;
          state = replace
            ? (next as IntegrationState)
            : { ...state, ...(next as Partial<IntegrationState>) };
          for (const listener of listeners) {
            listener(state, previous);
          }
        },
      };
    };
    const stateStore = createStore({
      profile: { displayName: "Before", password: "integration-state-password" },
      token: "integration-state-token",
      sequence: 0,
    });
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: {
        deviceName: "State Integration Pixel",
        appName: "State Integration App",
        platform: "android",
      },
      capabilities: ["logs"],
      consoleCapture: false,
      networkCapture: false,
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    const baseline = server.stateLines.length;
    const unregister = client.use(
      createZustandStateExtension({
        stores: [
          {
            storeId: "integration-store",
            name: "Integration Store",
            store: stateStore,
            edits: { enabled: true, allowedPaths: ["profile.displayName"] },
          },
        ],
      }),
    );
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      const sessionId = client.status.sessionId!;
      const deviceLine = await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId &&
          JSON.parse(line).capabilities.includes("state"),
      );
      expect(JSON.parse(deviceLine).capabilities).toEqual(["logs", "state"]);
      await server.waitForStateCount(baseline + 1);

      stateStore.setState({
        profile: { displayName: "After", password: "integration-state-password" },
        sequence: 1,
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      await client.flush();
      await server.waitForStateCount(baseline + 2);

      unregister();
      client.disconnect();
      await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId && JSON.parse(line).status === "disconnected",
      );
    } finally {
      unregister();
      client.disconnect();
    }
  });

  it("registers storage providers and publishes sanitized metadata over a real socket", async () => {
    const values = new Map<string, string>([
      ["playground.note", "Integration synthetic note"],
      ["playground.apiToken", "integration-storage-secret"],
    ]);
    const provider: StorageProviderAdapter = {
      providerId: "integration-mmkv",
      name: "Integration MMKV",
      adapter: "mmkv",
      readableTypes: ["string"],
      writableTypes: ["string"],
      listKeys: () => Array.from(values.keys()),
      readEntry: (key: string, options: { maxBytes: number }) => {
        const value = values.get(key);
        if (value === undefined) {
          return null;
        }
        return {
          type: "string" as const,
          value: value.slice(0, options.maxBytes),
          sizeBytes: value.length,
          truncated: value.length > options.maxBytes,
        };
      },
      writeEntry: (key: string, type: string, value: unknown) => {
        if (type !== "string" || typeof value !== "string") {
          throw new Error("Only string values are supported.");
        }
        values.set(key, value);
      },
      deleteEntry: (key: string) => {
        values.delete(key);
      },
      clearEntries: () => {
        values.clear();
      },
    };
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: {
        deviceName: "Storage Integration Pixel",
        appName: "Storage Integration App",
        platform: "android",
      },
      capabilities: ["logs"],
      consoleCapture: false,
      networkCapture: false,
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    const baseline = server.storageLines.length;
    const unregister = client.use(
      createStorageExtension({
        name: "integration-storage",
        providers: [provider],
      }),
    );
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      const sessionId = client.status.sessionId!;
      const deviceLine = await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId &&
          JSON.parse(line).capabilities.includes("storage"),
      );
      expect(JSON.parse(deviceLine).capabilities).toEqual(["logs", "storage"]);
      await server.waitForStorageCount(baseline + 1);
      unregister();
      client.disconnect();
      await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId && JSON.parse(line).status === "disconnected",
      );
    } finally {
      unregister();
      client.disconnect();
    }
  });

  it("registers a real TanStack QueryClient and publishes query metadata over a real socket", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
    });
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: {
        deviceName: "Query Integration Pixel",
        appName: "Query Integration App",
        platform: "android",
      },
      capabilities: ["logs"],
      consoleCapture: false,
      networkCapture: false,
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    const baseline = server.queryLines.length;
    const unregister = client.use(createReactQueryExtension({ client: queryClient }));
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      const sessionId = client.status.sessionId!;
      const deviceLine = await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId &&
          JSON.parse(line).capabilities.includes("queries"),
      );
      expect(JSON.parse(deviceLine).capabilities).toEqual(["logs", "queries"]);
      await queryClient.fetchQuery({
        queryKey: ["integration", "tasks", { token: "raw-query-key-token" }],
        queryFn: async () => ({ items: [{ id: "demo-1" }], password: "raw-query-data-password" }),
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      await client.flush();
      await server.waitForQueryCount(baseline + 1);
      expect(server.queryLines.length).toBeGreaterThanOrEqual(baseline + 1);
    } finally {
      unregister();
      client.disconnect();
      queryClient.clear();
    }
  });

  it("registers the real navigation extension and publishes route snapshots over a real socket", async () => {
    let rootState: Record<string, unknown> = {
      type: "stack",
      index: 1,
      routes: [
        { key: "home", name: "Home" },
        {
          key: "detail",
          name: "Detail",
          path: "/detail/7",
          params: {
            id: "7",
            password: "integration-navigation-password",
            note: "integration-navigation-secret",
          },
        },
      ],
    };
    const listeners = new Set<() => void>();
    const navigationRef = {
      isReady: () => true,
      getRootState: () => rootState,
      addListener: (_event: "state", callback: () => void) => {
        listeners.add(callback);
        return () => {
          listeners.delete(callback);
        };
      },
    };
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: {
        deviceName: "Navigation Integration Pixel",
        appName: "Navigation Integration App",
        platform: "android",
      },
      capabilities: ["logs"],
      consoleCapture: false,
      networkCapture: false,
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    const baseline = server.navigationLines.length;
    const extension = createReactNavigationExtension({ navigationRef });
    const unregister = client.use(extension);
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      const sessionId = client.status.sessionId!;
      const deviceLine = await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId &&
          JSON.parse(line).capabilities.includes("navigation"),
      );
      expect(JSON.parse(deviceLine).capabilities).toEqual(["logs", "navigation"]);
      await server.waitForNavigationCount(baseline + 1);

      // Navigate back, then forward; listener teardown removes callbacks.
      rootState = {
        type: "stack",
        index: 0,
        routes: [
          { key: "home", name: "Home", params: { tab: "home" } },
          (rootState.routes as Array<Record<string, unknown>>)[1]!,
        ],
      };
      for (const listener of [...listeners]) {
        listener();
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      await client.flush();
      await server.waitForNavigationCount(baseline + 2);
      expect(listeners.size).toBe(1);
    } finally {
      unregister();
      expect(listeners.size).toBe(0);
      client.disconnect();
    }
  });

  it("registers real explicit commands and publishes the bounded registry over a real socket", async () => {
    const client = createReactoCrown({
      url: server.ready.address,
      token: server.ready.token,
      client: {
        deviceName: "Commands Integration Pixel",
        appName: "Commands Integration App",
        platform: "android",
      },
      capabilities: ["logs"],
      consoleCapture: false,
      networkCapture: false,
      reconnect: { enabled: false },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    const baseline = server.commandLines.length;
    const unregister = client.registerCommand({
      id: "integration.echo",
      name: "Integration echo",
      description: "Echo typed input with a synthetic secret",
      parameters: [
        { name: "message", label: "Message", type: "string", required: true },
        { name: "enabled", label: "Enabled", type: "boolean" },
      ],
      permissions: { mutating: true },
      handler: ({ message, enabled }) => ({
        message,
        enabled,
        apiToken: "integration-command-secret",
      }),
    });
    try {
      await client.connect();
      expect(client.status.state).toBe("connected");
      const sessionId = client.status.sessionId!;
      const deviceLine = await server.waitForDevice(
        (line) =>
          JSON.parse(line).sessionId === sessionId &&
          JSON.parse(line).capabilities.includes("commands"),
      );
      expect(JSON.parse(deviceLine).capabilities).toEqual(["logs", "commands"]);
      await server.waitForCommandCount(baseline + 1);
      expect(server.commandLines.length).toBeGreaterThanOrEqual(baseline + 1);
      expect(server.logLines.join("\n")).not.toContain("integration-command-secret");
    } finally {
      unregister();
      client.disconnect();
    }
  });

  it("reconnects automatically over a real socket after a server restart", async () => {
    const first = await spawnHarness();
    const port = first.ready.port;
    const token = first.ready.token;
    const client = createReactoCrown({
      url: first.ready.address,
      token,
      client: { deviceName: "Reconnect Pixel", appName: "Reconnect Playground" },
      reconnect: { enabled: true, minDelayMs: 150, maxDelayMs: 500, maxAttempts: 20, jitter: 0 },
      batching: { intervalMs: 20, maxEvents: 20 },
    });
    const statuses: string[] = [];
    client.subscribe((status) => statuses.push(status.state));
    await client.connect();
    expect(client.status.state).toBe("connected");
    const firstSession = client.status.sessionId;

    // Restart the real server process on the same loopback port with the same
    // harness credential. The SDK should back off, reconnect, negotiate a new
    // server-authoritative session and flush the queued event.
    await first.stop();
    const second = await spawnHarness({ port, token });
    try {
      await new Promise<void>((resolveWait, rejectWait) => {
        const startedAt = Date.now();
        const check = () => {
          if (client.status.state === "connected" && client.status.sessionId !== firstSession) {
            resolveWait();
            return;
          }
          if (Date.now() - startedAt > 5000) {
            rejectWait(
              new Error(
                `client did not reconnect; state=${client.status.state} error=${client.status.lastError}`,
              ),
            );
            return;
          }
          setTimeout(check, 25);
        };
        check();
      });
      expect(statuses).toContain("reconnecting");
      expect(client.status.sessionId).not.toBe(firstSession);
      const secondSession = client.status.sessionId!;
      client.info("queued across restart");
      const logLine = await second.waitForLog((line) => line.includes("queued across restart"));
      expect(JSON.parse(logLine).sessionId).toBe(secondSession);
      client.disconnect();
    } finally {
      client.disconnect();
      await second.stop();
    }
  });
});
