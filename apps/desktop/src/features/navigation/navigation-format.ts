import type { BadgeTone } from "@/components/ui/badge";
import type {
  NavigationActionKind,
  NavigationHistoryEntry,
  NavigationNavigatorType,
  NavigationNodeRecord,
} from "@/features/navigation/navigation-types";

export interface NavigationBadgeMeta {
  label: string;
  tone: BadgeTone;
}

export function providerLabel(provider: string): string {
  return provider === "expo-router" ? "Expo Router" : "React Navigation";
}

export function actionKindBadge(kind: NavigationActionKind): NavigationBadgeMeta {
  switch (kind) {
    case "initial":
      return { label: "Initial", tone: "neutral" };
    case "back":
      return { label: "Back", tone: "warning" };
    default:
      return { label: "Route change", tone: "info" };
  }
}

export function navigatorTypeLabel(type: NavigationNavigatorType | undefined): string {
  switch (type) {
    case "root":
      return "Root";
    case "stack":
      return "Stack";
    case "tabs":
      return "Tabs";
    case "drawer":
      return "Drawer";
    case "other":
      return "Navigator";
    default:
      return "Not reported";
  }
}

export function nodeKindLabel(node: NavigationNodeRecord): string {
  return node.kind === "navigator" ? "Navigator" : "Screen";
}

export function formatRouteLabel(node: Pick<NavigationNodeRecord, "name" | "path">): string {
  return node.path ? `${node.name} · ${node.path}` : node.name;
}

export function formatHistoryTransition(entry: NavigationHistoryEntry): string {
  if (entry.kind === "initial") {
    return entry.toPath ? `${entry.toLabel} · ${entry.toPath}` : entry.toLabel;
  }
  const from = entry.fromPath
    ? `${entry.fromLabel ?? "Unknown"} · ${entry.fromPath}`
    : (entry.fromLabel ?? "Unknown");
  const to = entry.toPath ? `${entry.toLabel} · ${entry.toPath}` : entry.toLabel;
  return `${from} → ${to}`;
}
