#!/usr/bin/env node
/**
 * Deterministic local fixture HTTP API for ReactoCrown Sprint 04 manual
 * testing. Binds loopback only on port 7070 by default and returns fictional
 * data only. It logs request method/path/status to the console and never
 * writes request headers or bodies to disk.
 *
 * Usage: node tools/fixture-api/server.mjs [--port 7070]
 *
 * Also accepts loopback WebSocket upgrades at `ws://127.0.0.1:7070/v1/ws` for
 * manual WebSocket lifecycle testing (one synthetic message, echoes close).
 */

import crypto from "node:crypto";
import http from "node:http";

const HOST = "127.0.0.1";
const args = process.argv.slice(2);
let port = Number.parseInt(process.env.FIXTURE_PORT ?? "7070", 10);
const portFlagIndex = args.indexOf("--port");
if (portFlagIndex >= 0) {
  port = Number.parseInt(args[portFlagIndex + 1] ?? "", 10);
}
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error("Fixture API port must be an integer between 1024 and 65535.");
  process.exit(2);
}

let requestCounter = 0;

function nextRequestId() {
  requestCounter += 1;
  return `fixture-${requestCounter.toString().padStart(4, "0")}`;
}

function clampInt(raw, fallback, minimum, maximum) {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, parsed));
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(payload.length),
    "cache-control": "no-store",
    "x-request-id": nextRequestId(),
    ...extraHeaders,
  });
  res.end(payload);
}

function task(id, title, completed) {
  return {
    id,
    title,
    completed,
    listId: "list_today",
    synthetic: true,
  };
}

const TASKS = [
  task("tsk_9f1c", "Ship v1.4 beta checklist", false),
  task("tsk_4b1e", "Review synthetic release notes", false),
  task("tsk_7a2d", "Verify offline queue demo", true),
  task("tsk_1c8e", "Prepare fictional support article", false),
  task("tsk_5d3f", "Archive completed fixture tasks", true),
];

function readBody(req, limitBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error("Request body exceeded fixture limit."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function logRequest(req, res, startedAt) {
  res.on("finish", () => {
    const duration = Date.now() - startedAt;
    process.stdout.write(
      `[fixture-api] ${req.method} ${new URL(req.url ?? "/", "http://127.0.0.1").pathname} -> ${res.statusCode} (${duration} ms)\n`,
    );
  });
}

const server = http.createServer((req, res) => {
  const startedAt = Date.now();
  logRequest(req, res, startedAt);
  const method = req.method ?? "GET";
  let url;
  try {
    url = new URL(req.url ?? "/", "http://127.0.0.1");
  } catch {
    sendJson(res, 400, { error: { code: "BAD_URL", message: "Invalid request URL." } });
    return;
  }
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/health") {
    const payload = Buffer.from("ok\n", "utf8");
    res.writeHead(200, {
      "content-type": "text/plain; charset=utf-8",
      "content-length": String(payload.length),
      "cache-control": "no-store",
    });
    res.end(payload);
    return;
  }

  if (method === "GET" && pathname === "/v1/tasks") {
    const limit = clampInt(url.searchParams.get("limit"), 3, 1, TASKS.length);
    sendJson(res, 200, {
      tasks: TASKS.slice(0, limit),
      nextCursor: null,
      synthetic: true,
    });
    return;
  }

  if (method === "GET" && pathname.startsWith("/v1/tasks/")) {
    const id = decodeURIComponent(pathname.slice("/v1/tasks/".length));
    const found = TASKS.find((item) => item.id === id);
    if (!found) {
      sendJson(res, 404, {
        error: {
          code: "NOT_FOUND",
          message: "Fictional task was not found in the fixture API.",
          requestId: "fixture-missing",
        },
      });
      return;
    }
    sendJson(res, 200, { task: found, synthetic: true });
    return;
  }

  if (method === "POST" && pathname === "/v1/tasks") {
    readBody(req)
      .then((raw) => {
        let parsed = null;
        try {
          parsed = raw.length > 0 ? JSON.parse(raw) : null;
        } catch {
          parsed = null;
        }
        const title =
          parsed && typeof parsed === "object" && typeof parsed.title === "string"
            ? parsed.title.slice(0, 80)
            : "Untitled synthetic task";
        sendJson(res, 201, {
          task: {
            id: `tsk_${(++requestCounter).toString(36).padStart(4, "0")}`,
            title,
            completed: false,
            listId: "list_today",
            synthetic: true,
          },
          created: true,
        });
      })
      .catch(() => {
        sendJson(res, 413, {
          error: { code: "PAYLOAD_TOO_LARGE", message: "Fixture request body limit exceeded." },
        });
      });
    return;
  }

  if (method === "GET" && pathname === "/v1/missing") {
    sendJson(res, 404, {
      error: {
        code: "FIXTURE_NOT_FOUND",
        message: "Synthetic endpoint deliberately returned 404 Not Found.",
      },
    });
    return;
  }

  if (method === "GET" && pathname === "/v1/error") {
    sendJson(res, 500, {
      error: {
        code: "FIXTURE_FAILURE",
        message: "Synthetic upstream failure from the local fixture API.",
      },
    });
    return;
  }

  if (method === "GET" && pathname === "/v1/demo-auth") {
    sendJson(
      res,
      200,
      {
        authenticated: true,
        user: { id: "demo-user-7", name: "Fictional Tester" },
        synthetic: true,
      },
      { "set-cookie": "demo_session=fictional-cookie-value; Path=/; HttpOnly" },
    );
    return;
  }

  if (method === "GET" && pathname === "/v1/not-modified") {
    res.writeHead(304, {
      etag: '"fixture-theme-v3"',
      "cache-control": "no-cache",
      "x-request-id": nextRequestId(),
    });
    res.end();
    return;
  }

  if (method === "GET" && pathname === "/v1/slow") {
    const delayMs = clampInt(url.searchParams.get("ms"), 1200, 0, 15_000);
    const timer = setTimeout(() => {
      if (!res.writableEnded) {
        sendJson(res, 200, {
          delayedMs: delayMs,
          message: "Synthetic delayed fixture response.",
          synthetic: true,
        });
      }
    }, delayMs);
    req.on("close", () => clearTimeout(timer));
    return;
  }

  if (method === "GET" && pathname === "/v1/timeout") {
    const delayMs = clampInt(url.searchParams.get("ms"), 10_000, 500, 30_000);
    const timer = setTimeout(() => {
      if (!res.writableEnded) {
        sendJson(res, 200, {
          delayedMs: delayMs,
          message: "Synthetic slow response intended for client cancellation/timeout testing.",
          synthetic: true,
        });
      }
    }, delayMs);
    req.on("close", () => clearTimeout(timer));
    return;
  }

  if (method === "GET" && pathname === "/v1/large") {
    const kb = clampInt(url.searchParams.get("kb"), 600, 1, 2048);
    const totalBytes = kb * 1024;
    const prefix = '{"synthetic":true,"message":"Oversized fictional payload","padding":"';
    const suffix = '"}';
    const paddingBytes = Math.max(
      0,
      totalBytes - Buffer.byteLength(prefix) - Buffer.byteLength(suffix),
    );
    const payload = Buffer.concat([
      Buffer.from(prefix, "utf8"),
      Buffer.alloc(paddingBytes, "x"),
      Buffer.from(suffix, "utf8"),
    ]);
    res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": String(payload.length),
      "cache-control": "no-store",
      "x-request-id": nextRequestId(),
    });
    res.end(payload);
    return;
  }

  if (method === "GET" && pathname === "/v1/stream") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "x-request-id": nextRequestId(),
    });
    let chunk = 0;
    res.write(": synthetic fixture stream start\n\n");
    const timer = setInterval(() => {
      chunk += 1;
      if (res.writableEnded || res.destroyed) {
        clearInterval(timer);
        return;
      }
      res.write(`data: {"chunk":${chunk},"synthetic":true}\n\n`);
      if (chunk >= 8) {
        clearInterval(timer);
        res.end();
      }
    }, 120);
    req.on("close", () => clearInterval(timer));
    return;
  }

  sendJson(res, 404, {
    error: {
      code: "UNKNOWN_FIXTURE_ROUTE",
      message: "No fixture endpoint matches this path.",
    },
  });
});

function sendWebSocketFrame(socket, opcode, payload = Buffer.alloc(0)) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65_536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function readWebSocketFrame(buffer) {
  if (buffer.length < 2) {
    return null;
  }
  const opcode = buffer[0] & 0x0f;
  const masked = (buffer[1] & 0x80) !== 0;
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) {
      return null;
    }
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) {
      return null;
    }
    const bigLength = buffer.readBigUInt64BE(2);
    if (bigLength > 65_536n) {
      return { opcode, payload: Buffer.alloc(0), rest: Buffer.alloc(0), tooLarge: true };
    }
    length = Number(bigLength);
    offset = 10;
  }
  const maskLength = masked ? 4 : 0;
  if (buffer.length < offset + maskLength + length) {
    return null;
  }
  const mask = masked ? buffer.subarray(offset, offset + 4) : null;
  offset += maskLength;
  const payload = Buffer.from(buffer.subarray(offset, offset + length));
  if (mask) {
    for (let index = 0; index < payload.length; index += 1) {
      payload[index] ^= mask[index % 4];
    }
  }
  return {
    opcode,
    payload,
    rest: buffer.subarray(offset + length),
    tooLarge: false,
  };
}

server.on("upgrade", (req, socket) => {
  const url = new URL(req.url ?? "/", `http://${HOST}`);
  const key = req.headers["sec-websocket-key"];
  if (url.pathname !== "/v1/ws" || typeof key !== "string") {
    socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  process.stdout.write(`[fixture-api] WS ${url.pathname} -> open\n`);
  sendWebSocketFrame(
    socket,
    0x1,
    Buffer.from(JSON.stringify({ synthetic: true, message: "Fixture WebSocket connected." })),
  );
  let pending = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length > 0) {
      const frame = readWebSocketFrame(pending);
      if (!frame) {
        break;
      }
      pending = frame.rest;
      if (frame.tooLarge) {
        socket.destroy();
        return;
      }
      if (frame.opcode === 0x8) {
        sendWebSocketFrame(socket, 0x8, frame.payload);
        process.stdout.write(`[fixture-api] WS ${url.pathname} -> closed\n`);
        socket.end();
        return;
      }
      if (frame.opcode === 0x9) {
        sendWebSocketFrame(socket, 0xa, frame.payload);
      }
    }
  });
  socket.on("error", () => socket.destroy());
  socket.on("close", () => {
    process.stdout.write(`[fixture-api] WS ${url.pathname} -> closed\n`);
  });
});

server.listen(port, HOST, () => {
  process.stdout.write(
    `ReactoCrown fixture API listening on http://${HOST}:${port} (loopback, synthetic data only; WebSocket ws://${HOST}:${port}/v1/ws)\n`,
  );
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
