import type { LucideIcon } from "lucide-react";
import {
  Braces,
  Database,
  Globe,
  History,
  LayoutGrid,
  Navigation,
  PlugZap,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Zap,
} from "lucide-react";

export type RouteId =
  | "welcome"
  | "overview"
  | "logs"
  | "network-requests"
  | "state"
  | "storage"
  | "queries"
  | "navigation"
  | "commands"
  | "sessions"
  | "settings";

export type NavGroupLabel = "Workspace" | "Inspectors" | "Tools" | "System";

export interface RouteMeta {
  id: RouteId;
  path: string;
  label: string;
  group: NavGroupLabel | null;
  icon: LucideIcon;
  upcomingSprint?: number;
  shortcut?: string;
  summary?: string;
}

export const ROUTES: readonly RouteMeta[] = [
  {
    id: "welcome",
    path: "welcome",
    label: "Connection setup",
    group: null,
    icon: PlugZap,
    summary: "First-launch loopback setup, server status and demo workspace entry.",
  },
  {
    id: "overview",
    path: "overview",
    label: "Overview",
    group: "Workspace",
    icon: LayoutGrid,
    shortcut: "1",
    upcomingSprint: 5,
    summary:
      "Live session metrics, device information, recent errors and failed requests for the selected application.",
  },
  {
    id: "logs",
    path: "logs",
    label: "Logs",
    group: "Workspace",
    icon: Terminal,
    shortcut: "2",
    summary:
      "Console logs with level and source filters, structured arguments, stack traces and export.",
  },
  {
    id: "network-requests",
    path: "network-requests",
    label: "Network Requests",
    group: "Workspace",
    icon: Globe,
    shortcut: "3",
    upcomingSprint: 4,
    summary:
      "Request and response inspection with headers, payloads, available timing and sanitized export.",
  },
  {
    id: "state",
    path: "state",
    label: "State",
    group: "Inspectors",
    icon: Braces,
    upcomingSprint: 6,
    summary:
      "Inspect registered Zustand stores, changed values and diffs, with explicitly enabled edits.",
  },
  {
    id: "storage",
    path: "storage",
    label: "Storage",
    group: "Inspectors",
    icon: Database,
    upcomingSprint: 7,
    summary: "Browse registered MMKV and AsyncStorage instances with lazy value inspection.",
  },
  {
    id: "queries",
    path: "queries",
    label: "Queries",
    group: "Inspectors",
    icon: RefreshCw,
    upcomingSprint: 8,
    summary:
      "Inspect TanStack Query queries and mutations, cached data and explicitly allowed cache actions.",
  },
  {
    id: "navigation",
    path: "navigation",
    label: "Navigation",
    group: "Inspectors",
    icon: Navigation,
    upcomingSprint: 9,
    summary:
      "Current route, hierarchy, redacted parameters and navigation-specific action history.",
  },
  {
    id: "commands",
    path: "commands",
    label: "Commands",
    group: "Tools",
    icon: Zap,
    upcomingSprint: 10,
    summary: "Run explicitly registered, typed development commands with confirmed results.",
  },
  {
    id: "sessions",
    path: "sessions",
    label: "Sessions",
    group: "Tools",
    icon: History,
    upcomingSprint: 11,
    summary: "Reopen, rename, export and import persistent local debugging sessions.",
  },
  {
    id: "settings",
    path: "settings",
    label: "Settings",
    group: "System",
    icon: SlidersHorizontal,
    summary: "Appearance, connection, layout and local-only preferences.",
  },
];

export const ROUTE_BY_ID: Record<RouteId, RouteMeta> = Object.fromEntries(
  ROUTES.map((route) => [route.id, route]),
) as Record<RouteId, RouteMeta>;

const NAV_GROUP_ORDER: readonly NavGroupLabel[] = ["Workspace", "Inspectors", "Tools", "System"];

export interface NavGroup {
  label: NavGroupLabel;
  routes: RouteMeta[];
}

export const NAV_GROUPS: readonly NavGroup[] = NAV_GROUP_ORDER.map((label) => ({
  label,
  routes: ROUTES.filter((route) => route.group === label),
}));

export function parseHash(hash: string): RouteId | null {
  const clean = hash.replace(/^#\/?/, "").split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (!clean) {
    return null;
  }
  return ROUTES.find((route) => route.path === clean)?.id ?? null;
}

export function routeHref(routeId: RouteId): string {
  return `#/${ROUTE_BY_ID[routeId].path}`;
}
