import { getUninstrumentedWebSocketConstructor } from "./network";
import type { Transport, TransportCloseEvent, TransportFactory } from "./types";

interface WebSocketLike {
  readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: TransportCloseEvent) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

type WebSocketConstructor = new (url: string) => WebSocketLike;

const OPEN = 1;

/**
 * Default transport backed by the standard WebSocket API, which is available
 * in React Native and modern browsers/Node. It uses on* handlers because that
 * surface is the most portable across React Native versions.
 */
export class WebSocketTransport implements Transport {
  onOpen?: () => void;
  onMessage?: (data: string) => void;
  onClose?: (event: TransportCloseEvent) => void;
  onError?: (error: unknown) => void;

  private socket: WebSocketLike | null = null;
  private readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  connect(): void {
    const Constructor = getUninstrumentedWebSocketConstructor<WebSocketConstructor>();
    if (!Constructor) {
      throw new Error("WebSocket is not available in this runtime.");
    }
    const socket = new Constructor(this.url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket === socket) {
        this.onOpen?.();
      }
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) {
        return;
      }
      if (typeof event.data !== "string") {
        this.onError?.(new Error("Received a non-text WebSocket frame."));
        return;
      }
      this.onMessage?.(event.data);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.onClose?.({ code: event.code ?? 1006, reason: event.reason ?? "" });
    };
    socket.onerror = (error) => {
      if (this.socket === socket) {
        this.onError?.(error);
      }
    };
  }

  send(data: string): void {
    if (!this.socket || this.socket.readyState !== OPEN) {
      throw new Error("WebSocket is not open.");
    }
    this.socket.send(data);
  }

  close(code = 1000, reason = ""): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) {
      return;
    }
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(code, reason);
    } catch {
      // Closing an already-closed socket is not an error.
    }
  }
}

export const defaultTransportFactory: TransportFactory = (url) => new WebSocketTransport(url);

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Rejects non-loopback URLs: Sprint 02 has no LAN mode. */
export function isLoopbackWebSocketUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "ws:") {
    return false;
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  return true;
}
