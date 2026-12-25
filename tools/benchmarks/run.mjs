#!/usr/bin/env node
/**
 * Repeatable ReactoCrown benchmark suite (synthetic data only).
 *
 * Defaults:
 *   - SQLite storage: 100,000 logs, 50 search/page/library queries
 *   - Loopback server ingest: 10 clients, 1,000 small events/second for 60 s
 *   - SDK overhead: 20,000 log calls disabled vs enabled with a fake transport
 *
 * Usage:
 *   pnpm bench
 *   node tools/benchmarks/run.mjs --seconds 10 --events-per-second 1000 --clients 10
 *   node tools/benchmarks/run.mjs --out docs/benchmarks/sprint-13.json
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function parseArgs(argv) {
  const args = {
    seconds: 60,
    eventsPerSecond: 1000,
    clients: 10,
    storageLogs: 100_000,
    storageQueries: 50,
    sdkIterations: 20_000,
    out: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === "--") continue;
    if (!key.startsWith("--")) continue;
    const value = argv[index + 1];
    index += 1;
    switch (key) {
      case "--seconds":
        args.seconds = Math.max(1, Number.parseInt(value, 10) || args.seconds);
        break;
      case "--events-per-second":
        args.eventsPerSecond = Math.max(1, Number.parseInt(value, 10) || args.eventsPerSecond);
        break;
      case "--clients":
        args.clients = Math.min(10, Math.max(1, Number.parseInt(value, 10) || args.clients));
        break;
      case "--storage-logs":
        args.storageLogs = Math.max(1, Number.parseInt(value, 10) || args.storageLogs);
        break;
      case "--storage-queries":
        args.storageQueries = Math.max(1, Number.parseInt(value, 10) || args.storageQueries);
        break;
      case "--sdk-iterations":
        args.sdkIterations = Math.max(1, Number.parseInt(value, 10) || args.sdkIterations);
        break;
      case "--out":
        args.out = value;
        break;
      default:
        throw new Error(`Unknown argument: ${key}`);
    }
  }
  return args;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    stdio: options.capture === false ? "inherit" : "pipe",
    env: { ...process.env, ...(options.env ?? {}) },
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(" ")}`);
  }
  return result.stdout ?? "";
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * fraction)),
  );
  return sorted[index];
}

function readProcStatus(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    const read = (key) => {
      const line = status.split("\n").find((item) => item.startsWith(`${key}:`));
      const value = line
        ?.slice(key.length + 1)
        .trim()
        .split(/\s+/)[0];
      return value ? Number.parseInt(value, 10) : null;
    };
    return {
      rssKb: read("VmRSS"),
      hwmKb: read("VmHWM"),
      threads: read("Threads"),
    };
  } catch {
    return { rssKb: null, hwmKb: null, threads: null };
  }
}

function readProcCpuSeconds(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    const fields = stat.slice(close + 2).split(" ");
    // fields[0] is state (overall field 3); utime is overall field 14 -> index 11.
    const utime = Number.parseInt(fields[11] ?? "0", 10);
    const stime = Number.parseInt(fields[12] ?? "0", 10);
    return (utime + stime) / 100;
  } catch {
    return null;
  }
}

function delay(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function runStorageBenchmark(args) {
  process.stdout.write("Building release storage benchmark...\n");
  run("cargo", ["build", "--release", "-p", "reactocrown-storage", "--example", "bench"]);
  const output = run(join(root, "target", "release", "examples", "bench"), [
    "--logs",
    String(args.storageLogs),
    "--queries",
    String(args.storageQueries),
  ]);
  const line = output
    .trim()
    .split("\n")
    .reverse()
    .find((item) => item.startsWith("{"));
  if (!line) throw new Error(`Storage benchmark emitted no JSON: ${output}`);
  return JSON.parse(line);
}

async function runServerBenchmark(args) {
  process.stdout.write("Building release server benchmark...\n");
  run("cargo", ["build", "--release", "-p", "reactocrown-server", "--example", "bench_server"]);
  const localDir = join(root, "benchmarks", "local", `run-${Date.now()}`);
  mkdirSync(localDir, { recursive: true });
  const dbPath = join(localDir, "ingest.sqlite3");
  const binary = join(root, "target", "release", "examples", "bench_server");
  const spawnStarted = performance.now();
  const child = spawn(binary, ["--storage", dbPath], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  const lines = createInterface({ input: child.stdout });
  const ready = await new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(
      () => rejectPromise(new Error("bench_server READY timed out")),
      10_000,
    );
    lines.on("line", (line) => {
      if (line.startsWith("READY ")) {
        clearTimeout(timer);
        resolvePromise(JSON.parse(line.slice(6)));
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      rejectPromise(new Error(`bench_server exited early (${code}): ${stderr}`));
    });
  });
  const startupMs = performance.now() - spawnStarted;

  const clients = [];
  try {
    for (let index = 0; index < args.clients; index += 1) {
      clients.push(await connectBenchClient(ready, index));
    }

    const eventsPerTick = Math.max(1, Math.floor(args.eventsPerSecond / args.clients / 10));
    const tickMs = 100;
    const targetRate = args.clients * eventsPerTick * (1000 / tickMs);
    const cpuBefore = readProcCpuSeconds(child.pid);
    const memoryBefore = readProcStatus(child.pid);
    const workloadStarted = performance.now();
    const deadline = workloadStarted + args.seconds * 1000;
    const latencies = [];
    let accepted = 0;
    let rejected = 0;
    let duplicates = 0;
    let dropped = 0;
    let sent = 0;
    let errors = 0;

    await Promise.all(
      clients.map(async (client) => {
        let seq = 0;
        let eventIndex = 0;
        while (performance.now() < deadline) {
          seq += 1;
          const tickStarted = performance.now();
          const batchId = `bench-b${client.index}-${seq}`;
          const events = [];
          for (let item = 0; item < eventsPerTick; item += 1) {
            eventIndex += 1;
            events.push({
              id: `bench-e${client.index}-${eventIndex}`,
              type: "log.entry",
              timestamp: Date.now(),
              payload: {
                level: "info",
                message: `synthetic ingest ${client.index}/${eventIndex}`,
                source: `bench/client-${client.index}`,
                args: [{ client: client.index, index: eventIndex, synthetic: true }],
              },
            });
          }
          sent += events.length;
          const frame = JSON.stringify({
            v: 1,
            type: "event.batch",
            id: batchId,
            timestamp: Date.now(),
            payload: { seq, dropped: 0, events },
          });
          try {
            const ack = await client.sendBatch(batchId, frame, 5_000);
            latencies.push(performance.now() - tickStarted);
            accepted += ack.accepted;
            rejected += ack.rejected;
            duplicates += ack.duplicates;
            dropped += ack.dropped;
          } catch {
            errors += 1;
          }
          const elapsed = performance.now() - tickStarted;
          const pause = tickMs - elapsed;
          if (pause > 0 && performance.now() < deadline) {
            await delay(pause);
          }
        }
      }),
    );
    const elapsedSeconds = (performance.now() - workloadStarted) / 1000;
    const cpuAfter = readProcCpuSeconds(child.pid);
    const memoryAfter = readProcStatus(child.pid);
    latencies.sort((left, right) => left - right);

    for (const client of clients) {
      client.close();
    }
    await delay(150);

    const dbBytes = existsSync(dbPath) ? statSync(dbPath).size : 0;
    const walBytes = existsSync(`${dbPath}-wal`) ? statSync(`${dbPath}-wal`).size : 0;

    child.kill("SIGINT");
    await new Promise((resolvePromise) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolvePromise();
      }, 5_000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolvePromise();
      });
    });

    return {
      workload: "loopback-server-ingest",
      syntheticOnly: true,
      clients: args.clients,
      durationSeconds: elapsedSeconds,
      targetEventsPerSecond: args.eventsPerSecond,
      achievedRequestedBatchRate: targetRate,
      eventsSent: sent,
      accepted,
      rejected,
      duplicates,
      dropped,
      errors,
      achievedEventsPerSecond: accepted / elapsedSeconds,
      ackLatencyMs: {
        samples: latencies.length,
        p50: percentile(latencies, 0.5),
        p95: percentile(latencies, 0.95),
        p99: percentile(latencies, 0.99),
        max: latencies.at(-1) ?? 0,
      },
      serverStartupToReadyMs: startupMs,
      serverCpuSeconds: cpuBefore !== null && cpuAfter !== null ? cpuAfter - cpuBefore : null,
      serverRssKbBefore: memoryBefore.rssKb,
      serverRssKbAfter: memoryAfter.rssKb,
      serverPeakRssKbAfter: memoryAfter.hwmKb,
      databaseFileBytes: dbBytes,
      walBytes,
      totalDatabaseBytes: dbBytes + walBytes,
    };
  } finally {
    for (const client of clients) {
      try {
        client.close();
      } catch {
        // ignore cleanup failures
      }
    }
    if (child.exitCode === null) {
      child.kill("SIGINT");
    }
    rmSync(localDir, { recursive: true, force: true });
  }
}

function connectBenchClient(ready, index) {
  return new Promise((resolvePromise, rejectPromise) => {
    const socket = new WebSocket(ready.address);
    const pending = new Map();
    let settled = false;
    const timer = setTimeout(() => rejectPromise(new Error("Client handshake timed out")), 8_000);
    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectPromise(error);
    };
    socket.addEventListener("error", () => fail(new Error(`Client ${index} socket error`)));
    socket.addEventListener("close", (event) => {
      if (!settled) fail(new Error(`Client ${index} closed early (${event.code})`));
      for (const waiter of pending.values()) {
        waiter.reject(new Error("Socket closed"));
      }
      pending.clear();
    });
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.type === "control.welcome" && !settled) {
        settled = true;
        clearTimeout(timer);
        resolvePromise({
          index: index + 1,
          sendBatch(batchId, frame, timeoutMs) {
            return new Promise((resolveAck, rejectAck) => {
              const timeout = setTimeout(() => {
                pending.delete(batchId);
                rejectAck(new Error("ack timeout"));
              }, timeoutMs);
              pending.set(batchId, {
                resolve: (ack) => {
                  clearTimeout(timeout);
                  resolveAck(ack);
                },
                reject: (error) => {
                  clearTimeout(timeout);
                  rejectAck(error);
                },
              });
              if (socket.readyState !== WebSocket.OPEN) {
                clearTimeout(timeout);
                pending.delete(batchId);
                rejectAck(new Error("socket not open"));
                return;
              }
              socket.send(frame);
            });
          },
          close() {
            try {
              socket.close(1000, "benchmark complete");
            } catch {
              // ignore
            }
          },
        });
        return;
      }
      if (message.type === "control.ack") {
        const waiter = pending.get(message.payload?.ref);
        if (waiter) {
          pending.delete(message.payload.ref);
          waiter.resolve(message.payload);
        }
      } else if (message.type === "control.rejected") {
        const error = new Error(`Rejected (${message.payload?.code}): ${message.payload?.message}`);
        if (!settled) fail(error);
        for (const waiter of pending.values()) waiter.reject(error);
        pending.clear();
      }
    });
    socket.addEventListener("open", () => {
      socket.send(
        JSON.stringify({
          v: 1,
          type: "control.hello",
          id: `bench-hello-${index + 1}`,
          timestamp: Date.now(),
          payload: {
            protocolVersion: 1,
            client: {
              name: "@reactocrown/bench-client",
              version: "0.1.0",
              platform: "android",
              deviceName: `Bench Device ${index + 1}`,
              deviceId: `bench-device-${index + 1}`,
              appName: "ReactoCrown Bench",
              appVersion: "1.0.0",
              osVersion: "15",
            },
            capabilities: ["logs"],
            pairingToken: ready.token,
          },
        }),
      );
    });
  });
}

async function runSdkBenchmark(args) {
  process.stdout.write("Building SDK package artifacts for overhead benchmark...\n");
  run("node", [join(root, "tools", "sdk", "build-packages.mjs")], {
    env: { REACTOCROWN_SKIP_SMOKE_INSTALL: "1" },
  });
  const corePath = join(root, "packages", "core", "dist", "index.js");
  const protocolPath = join(root, "packages", "protocol", "dist", "index.js");
  const { createReactoCrown } = await import(pathToFileURL(corePath).href);
  const { serializeServerMessage } = await import(pathToFileURL(protocolPath).href);

  function makeClient(enabled) {
    const transport = {
      connect() {
        if (!enabled) return;
        queueMicrotask(() => {
          transport.onOpen?.();
          transport.onMessage?.(
            serializeServerMessage({
              v: 1,
              type: "control.welcome",
              id: `welcome-${Math.random().toString(36).slice(2, 10)}`,
              timestamp: Date.now(),
              payload: {
                sessionId: "sess_sdk_bench",
                protocolVersion: 1,
                server: { name: "ReactoCrown", version: "0.1.0" },
                heartbeatIntervalMs: 15000,
                heartbeatTimeoutMs: 45000,
                maxFrameBytes: 256 * 1024,
                maxBatchEvents: 100,
                maxQueueEvents: 10000,
                resume: false,
                capabilities: ["logs"],
              },
            }),
          );
        });
      },
      send() {},
      close() {},
    };
    return createReactoCrown({
      url: "ws://127.0.0.1:9090",
      token: "rc_sdk_bench_synthetic",
      enabled,
      consoleCapture: false,
      networkCapture: false,
      queue: { maxEvents: 20_000, maxBytes: 16 * 1024 * 1024 },
      batching: { maxEvents: 100, maxBytes: 64 * 1024, intervalMs: 60_000 },
      reconnect: { enabled: false },
      transportFactory: () => transport,
    });
  }

  async function measure(enabled) {
    const client = makeClient(enabled);
    if (enabled) await client.connect();
    const started = performance.now();
    const iterations = args.sdkIterations;
    for (let index = 0; index < iterations; index += 1) {
      client.info(`sdk overhead synthetic log ${index} token=hidden-value`, {
        index,
        password: "hidden-password",
        safe: "visible",
      });
      if (index > 0 && index % 2000 === 0) {
        client.flush();
      }
    }
    client.flush();
    const totalMs = performance.now() - started;
    client.disconnect();
    return {
      iterations,
      totalMs,
      operationsPerSecond: iterations / (totalMs / 1000),
      microsecondsPerCall: (totalMs * 1000) / iterations,
    };
  }

  const disabled = await measure(false);
  const enabled = await measure(true);
  return {
    workload: "sdk-logging-overhead",
    syntheticOnly: true,
    iterations: args.sdkIterations,
    disabled,
    enabled,
    enabledVsDisabledPerCallRatio:
      disabled.microsecondsPerCall > 0
        ? enabled.microsecondsPerCall / disabled.microsecondsPerCall
        : null,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const results = {
    generatedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      platform: `${platform()} ${release()}`,
      arch: process.arch,
      cpu: cpus()[0]?.model ?? "unknown",
      cpuCount: cpus().length,
      totalMemoryBytes: totalmem(),
    },
    config: args,
  };
  results.storage = await runStorageBenchmark(args);
  results.server = await runServerBenchmark(args);
  results.sdk = await runSdkBenchmark(args);

  const rendered = `${JSON.stringify(results, null, 2)}\n`;
  if (args.out) {
    const outPath = resolve(root, args.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, rendered);
  } else {
    const localDir = join(root, "benchmarks", "local");
    mkdirSync(localDir, { recursive: true });
    writeFileSync(join(localDir, "latest.json"), rendered);
  }
  process.stdout.write(`${rendered}`);
  process.stdout.write(
    `\nBenchmark summary: storage ${results.storage.ingest.eventsPerSecond.toFixed(0)} logs/s · ` +
      `server ${results.server.achievedEventsPerSecond.toFixed(0)} events/s · ` +
      `search p95 ${results.storage.indexedSearch.p95Ms.toFixed(2)} ms · ` +
      `ack p95 ${results.server.ackLatencyMs.p95.toFixed(2)} ms\n`,
  );
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
