import { describe, expect, it, beforeEach } from "vitest";
import { appearanceZoom, applyAppearance, applyAppearanceFromCache } from "@/lib/appearance";
import { normalizePreferences, PREFERENCES_STORAGE_KEY } from "@/lib/preferences-schema";

describe("appearance preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-density");
    document.documentElement.removeAttribute("data-font-size");
    document.documentElement.removeAttribute("data-accent");
    document.documentElement.style.removeProperty("--ui-zoom");
    document.documentElement.style.removeProperty("--ui-zoom-inverse");
  });

  it("computes bounded zoom from density and font size", () => {
    expect(appearanceZoom({ density: "comfortable", fontSize: "medium" })).toBe(1);
    expect(appearanceZoom({ density: "compact", fontSize: "small" })).toBeCloseTo(0.9024, 4);
    expect(appearanceZoom({ density: "comfortable", fontSize: "large" })).toBeCloseTo(1.08, 4);
  });

  it("applies dataset attributes and inverse zoom variables to the document root", () => {
    const preferences = normalizePreferences({
      density: "compact",
      fontSize: "large",
      accent: "teal",
    });
    applyAppearance(preferences);
    const root = document.documentElement;
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.fontSize).toBe("large");
    expect(root.dataset.accent).toBe("teal");
    expect(root.style.getPropertyValue("--ui-zoom")).toBe("1.037");
    expect(root.style.getPropertyValue("--ui-zoom-inverse")).toBe("0.9643");
  });

  it("applies cached preferences before hydration and falls back safely on corrupt data", () => {
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ density: "compact", fontSize: "small", accent: "teal" }),
    );
    applyAppearanceFromCache();
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(document.documentElement.dataset.fontSize).toBe("small");

    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, "{not json");
    expect(() => applyAppearanceFromCache()).not.toThrow();
    expect(document.documentElement.dataset.density).toBe("comfortable");
    expect(document.documentElement.dataset.fontSize).toBe("medium");
  });
});
