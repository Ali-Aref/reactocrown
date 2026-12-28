#!/usr/bin/env node
/**
 * Deterministic synthetic ReactoCrown protocol clients for multi-device manual
 * testing and the 10-client smoke check. Binds nothing; connects to the local
 * loopback server with synthetic data only.
 *
 * Usage:
 *   node tools/synthetic-clients/clients.mjs --token <pairing-token> \
 *     [--clients 2] [--logs 3] [--network 2] [--hold-ms 60000] \
 *     [--url ws://127.0.0.1:9090]
 */

const PROTOCOL_VERSION = 1;

function parseArgs(argv) {
  const args = {
    url: "ws://127.0.0.1:9090",
    token: "",
    clients: 2,
    logs: 3,
    network: 2,
    holdMs: 60_000,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key.startsWith("--")) {
      continue;
    }
    index += 1;
    switch (key) {
      case "--url":
        args.url = value;
        break;
      case "--token":
        args.token = value ?? "";
        break;
      case "--clients":
        args.clients = Number.parseInt(value ?? "", 10);
        break;
      case "--logs":
        args.logs = Number.parseInt(value ?? "", 10);
        break;
      case "--network":
        args.network = Number.parseInt(value ?? "", 10);
        break;
      case "--hold-ms":
        args.holdMs = Number.parseInt(value ?? "", 10);
        break;
      default:
        throw new Error(`Unknown argument: ${key}`);
    }
  }
  if (!args.token) {
    throw new Error("Missing --token <pairing credential from ReactoCrown>.");
  }
  if (!Number.isInteger(args.clients) || args.clients < 1 || args.clients > 10) {
    throw new Error("--clients must be an integer between 1 and 10.");
  }
  if (!Number.isInteger(args.logs) || args.logs < 0 || args.logs > 20) {
    throw new Error("--logs must be an integer between 0 and 20.");
  }
  if (!Number.isInteger(args.network) || args.network < 0 || args.network > 10) {
    throw new Error("--network must be an integer between 0 and 10.");
  }
  if (!Number.isInteger(args.holdMs) || args.holdMs < 0 || args.holdMs > 3_600_000) {
    throw new Error("--hold-ms must be an integer between 0 and 3600000.");
  }
  if (!/^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/.*)?$/.test(args.url)) {
    throw new Error("Synthetic clients connect to loopback URLs only.");
  }
  return args;
}

function nextId(prefix, sequence) {
  return `${prefix}-${sequence}`;
}

function createBatch(clientIndex, sequence, logCount, networkCount) {
  const events = [];
  const now = Date.now();
  for (let logIndex = 0; logIndex < logCount; logIndex += 1) {
    const level =
      logIndex === 0 && logCount > 1 ? "error" : logIndex % 3 === 1 ? "warning" : "info";
    events.push({
      id: `sim-${clientIndex + 1}-log-${logIndex + 1}`,
      type: "log.entry",
      timestamp: now + logIndex,
      payload: {
        level,
        message: `Synthetic client ${clientIndex + 1} log ${logIndex + 1} of ${logCount}`,
        source: `synthetic/client-${clientIndex + 1}`,
        args: [
          {
            client: clientIndex + 1,
            sequence: logIndex + 1,
            synthetic: true,
            note: "Fictional multi-device test data",
          },
        ],
      },
    });
  }
  for (let requestIndex = 0; requestIndex < networkCount; requestIndex += 1) {
    const requestId = `sim-${clientIndex + 1}-req-${requestIndex + 1}`;
    const isFailure = requestIndex === 0 && networkCount > 1;
    const status = isFailure ? 503 : 200;
    const durationMs = 80 + clientIndex * 20 + requestIndex * 15;
    events.push({
      id: `sim-${clientIndex + 1}-net-start-${requestIndex + 1}`,
      type: "network.start",
      timestamp: now + 100 + requestIndex * 10,
      payload: {
        requestId,
        method: requestIndex % 2 === 0 ? "GET" : "POST",
        url: `http://127.0.0.1:7070/v1/synthetic/client-${clientIndex + 1}/request-${requestIndex + 1}`,
        transport: requestIndex % 2 === 0 ? "fetch" : "xhr",
        requestHeaders: {
          accept: "application/json",
          authorization: "Bearer synthetic-tool-token",
        },
        requestSizeBytes: requestIndex % 2 === 0 ? 0 : 48,
      },
    });
    events.push({
      id: `sim-${clientIndex + 1}-net-complete-${requestIndex + 1}`,
      type: "network.complete",
      timestamp: now + 100 + requestIndex * 10 + durationMs,
      payload: {
        requestId,
        status,
        statusText: isFailure ? "Service Unavailable" : "OK",
        durationMs,
        responseHeaders: {
          "content-type": "application/json",
          "x-synthetic-client": String(clientIndex + 1),
        },
        responseBody: {
          value: {
            synthetic: true,
            client: clientIndex + 1,
            request: requestIndex + 1,
            ok: !isFailure,
          },
          bytes: 64,
          truncated: false,
        },
        requestSizeBytes: requestIndex % 2 === 0 ? 0 : 48,
        responseSizeBytes: 64,
      },
    });
  }
  return {
    v: PROTOCOL_VERSION,
    type: "event.batch",
    id: nextId(`sim-batch-${clientIndex + 1}`, sequence),
    timestamp: now,
    payload: { seq: sequence, dropped: 0, events },
  };
}

function connectClient(args, index) {
  return new Promise((resolve, reject) => {
    const clientNumber = index + 1;
    const socket = new WebSocket(args.url);
    let settled = false;
    let sessionId = null;
    let pingTimer = null;
    let pingSequence = 0;
    const baseTimestamp = Date.now();
    const hello = {
      v: PROTOCOL_VERSION,
      type: "control.hello",
      id: nextId(`sim-hello-${clientNumber}`, 1),
      timestamp: baseTimestamp,
      payload: {
        protocolVersion: PROTOCOL_VERSION,
        client: {
          name: "@reactocrown/synthetic-client",
          version: "0.1.0",
          platform: clientNumber % 2 === 0 ? "ios" : "android",
          deviceName: `Synthetic Device ${clientNumber}`,
          deviceId: `synthetic-client-${clientNumber}`,
          appName: `Synthetic App ${clientNumber}`,
          appVersion: "1.0.0",
          osVersion: clientNumber % 2 === 0 ? "18" : "15",
          runtimeVersion: "0.81.0",
        },
        capabilities: ["logs", "network"],
        pairingToken: args.token,
      },
    };
    const fail = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      if (pingTimer) {
        clearInterval(pingTimer);
      }
      try {
        socket.close();
      } catch {
        // ignore close errors
      }
      reject(error);
    };
    const timer = setTimeout(() => fail(new Error(`Client ${clientNumber} timed out.`)), 5000);

    socket.addEventListener("open", () => {
      socket.send(JSON.stringify(hello));
    });
    socket.addEventListener("error", () => {
      fail(new Error(`Client ${clientNumber} WebSocket error.`));
    });
    socket.addEventListener("close", (event) => {
      if (!settled) {
        fail(new Error(`Client ${clientNumber} closed before acknowledgement (${event.code}).`));
      }
    });
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        fail(new Error(`Client ${clientNumber} received invalid JSON.`));
        return;
      }
      if (message.type === "control.welcome") {
        if (message.payload?.protocolVersion !== PROTOCOL_VERSION) {
          fail(new Error(`Client ${clientNumber} protocol mismatch.`));
          return;
        }
        sessionId = message.payload.sessionId;
        const batch = createBatch(index, 1, args.logs, args.network);
        socket.send(JSON.stringify(batch));
      } else if (message.type === "control.ack") {
        if (
          message.payload?.accepted + message.payload?.rejected === 0 &&
          message.payload?.seq !== 1
        ) {
          return;
        }
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          process.stdout.write(
            `CONNECTED client=${clientNumber} session=${sessionId} events=${message.payload?.accepted ?? 0} url=${args.url}\n`,
          );
          resolve({ clientNumber, socket, sessionId });
        }
        if (args.holdMs === 0) {
          socket.close(1000, "Synthetic send complete");
        } else {
          pingTimer = setInterval(
            () => {
              pingSequence += 1;
              if (socket.readyState === WebSocket.OPEN) {
                socket.send(
                  JSON.stringify({
                    v: PROTOCOL_VERSION,
                    type: "control.ping",
                    id: `sim-ping-${clientNumber}-${pingSequence}`,
                    timestamp: Date.now(),
                    payload: {},
                  }),
                );
              }
            },
            Math.min(10_000, Math.max(1_000, args.holdMs - 500)),
          );
        }
      } else if (message.type === "control.rejected") {
        fail(
          new Error(
            `Client ${clientNumber} rejected (${message.payload?.code}): ${message.payload?.message}`,
          ),
        );
      }
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const clients = [];
  for (let index = 0; index < args.clients; index += 1) {
    const client = await connectClient(args, index);
    clients.push(client);
  }
  process.stdout.write(
    `Ready: ${clients.length} synthetic client${clients.length === 1 ? "" : "s"} connected` +
      `${args.holdMs > 0 ? `; staying connected for ${args.holdMs} ms (Ctrl+C to stop)` : ""}.\n`,
  );

  const shutdown = () => {
    for (const client of clients) {
      try {
        client.socket.close(1000, "Synthetic client stopped");
      } catch {
        // ignore
      }
    }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  for (const client of clients) {
    client.socket.addEventListener("close", (event) => {
      if (event.code !== 1000) {
        process.stdout.write(
          `CLOSED client=${client.clientNumber} session=${client.sessionId} code=${event.code}\n`,
        );
      }
    });
  }

  if (args.holdMs === 0) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    shutdown();
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, args.holdMs));
  shutdown();
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
