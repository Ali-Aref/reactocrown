import { describe, expect, it } from "vitest";
import { applyResolvedTheme, resolveTheme } from "@/lib/theme";
import { THEME_CACHE_KEY } from "@/lib/preferences-schema";
import { readCachedTheme, writeCachedTheme } from "@/lib/theme";

describe("theme helpers", () => {
  it("resolves explicit themes and follows the system preference for system mode", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("applies the resolved theme to the document and theme-color meta tag", () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);

    applyResolvedTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(meta.content).toBe("#F3F6F8");

    applyResolvedTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(meta.content).toBe("#0C1219");
    meta.remove();
  });

  it("caches theme choices defensively", () => {
    expect(readCachedTheme()).toBeNull();
    writeCachedTheme("system");
    expect(window.localStorage.getItem(THEME_CACHE_KEY)).toBe("system");
    expect(readCachedTheme()).toBe("system");
    window.localStorage.setItem(THEME_CACHE_KEY, "neon");
    expect(readCachedTheme()).toBeNull();
  });
});
