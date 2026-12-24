import { vi } from "vitest";

const listeners = new Set<() => void>();
let systemPrefersDark = false;

function createMediaQueryList(query: string): MediaQueryList {
  const isSystemQuery = query.includes("prefers-color-scheme: dark");
  const list = {
    get matches() {
      return isSystemQuery ? systemPrefersDark : false;
    },
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (isSystemQuery && type === "change" && typeof listener === "function") {
        listeners.add(listener as () => void);
      }
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (isSystemQuery && type === "change" && typeof listener === "function") {
        listeners.delete(listener as () => void);
      }
    },
    dispatchEvent: vi.fn(() => false),
  };
  return list as unknown as MediaQueryList;
}

export function installMatchMedia(): void {
  systemPrefersDark = false;
  listeners.clear();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => createMediaQueryList(query),
  });
}

export function setSystemPrefersDark(value: boolean): void {
  systemPrefersDark = value;
  for (const listener of Array.from(listeners)) {
    listener();
  }
}

export function resetSystemTheme(): void {
  systemPrefersDark = false;
  listeners.clear();
}
