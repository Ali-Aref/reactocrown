export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const platform = navigator.platform ?? "";
  const userAgent = navigator.userAgent ?? "";
  return /mac/i.test(platform) || /mac os x/i.test(userAgent);
}

/**
 * Human-readable modifier shortcut, e.g. "Ctrl K" on Linux/Windows and "⌘K" on macOS.
 */
export function modShortcut(key: string): string {
  return isMacPlatform() ? `⌘${key.toUpperCase()}` : `Ctrl ${key.toUpperCase()}`;
}
