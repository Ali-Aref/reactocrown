#!/usr/bin/env node
/**
 * Deterministic local fixture HTTP API for ReactoCrown Sprint 04 manual
 * testing. Binds loopback only on port 7070 by default and returns fictional
 * data only. It logs request method/path/status to the console and never
 * writes request headers or bodies to disk.
 *
 * Usage: node tools/fixture-api/server.mjs [--port 7070]
 */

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

server.listen(port, HOST, () => {
  process.stdout.write(
    `ReactoCrown fixture API listening on http://${HOST}:${port} (loopback, synthetic data only)\n`,
  );
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
