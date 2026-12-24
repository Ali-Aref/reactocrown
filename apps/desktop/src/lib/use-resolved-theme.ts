import { useSyncExternalStore } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { getSystemPrefersDark, resolveTheme, subscribeToSystemTheme } from "@/lib/theme";
import type { ResolvedTheme } from "@/lib/preferences-schema";

export function useResolvedTheme(): ResolvedTheme {
  const preference = usePreferencesStore((state) => state.preferences.theme);
  const systemPrefersDark = useSyncExternalStore(
    subscribeToSystemTheme,
    getSystemPrefersDark,
    () => true,
  );
  return resolveTheme(preference, systemPrefersDark);
}
