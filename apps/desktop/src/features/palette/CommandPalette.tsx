import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  ArrowRight,
  Globe,
  History,
  Monitor,
  Moon,
  PlugZap,
  RotateCcw,
  Search,
  Sun,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ROUTES } from "@/app/navigation";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { useWorkspaceTargetStore } from "@/app/workspace-target-store";
import { Kbd } from "@/components/ui/kbd";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import { formatEndpoint } from "@/features/network/network-format";
import { openSessionInWorkspace } from "@/features/sessions/session-navigation";
import { fetchSessionLibrary, searchSessionData } from "@/features/sessions/session-ipc";
import { sessionDisplayName } from "@/features/sessions/session-format";
import type { SessionLibraryEntry, SessionSearchResults } from "@/features/sessions/session-types";
import { COMMAND_PALETTE_DIALOG_ID } from "@/features/shell/use-keyboard-shortcuts";
import {
  DEFAULT_INSPECTOR_HEIGHT,
  DEFAULT_INSPECTOR_WIDTH,
  type ThemePreference,
} from "@/lib/preferences-schema";
import { modShortcut } from "@/lib/platform";
import { cn } from "@/lib/utils";

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords?: string;
  icon: typeof Search;
  run: () => void;
}

const THEME_ACTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}> = [
  { value: "dark", label: "Theme: Dark", icon: Moon },
  { value: "light", label: "Theme: Light", icon: Sun },
  { value: "system", label: "Theme: System", icon: Monitor },
];

function paletteOptionId(actionId: string): string {
  return `palette-option-${actionId}`;
}

function PaletteContent({
  onClose,
  onOpenDevices,
}: {
  onClose: () => void;
  onOpenDevices: () => void;
}) {
  const navigate = useRouteStore((state) => state.navigate);
  const sidebarShortcut = usePreferencesStore((state) => state.preferences.shortcutSidebar);
  const openLogTarget = useWorkspaceTargetStore((state) => state.openLog);
  const openNetworkTarget = useWorkspaceTargetStore((state) => state.openNetwork);
  const logsContext = useLogsSelectionStore((state) => state.context);
  const isDesktop = isDesktopBackend();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [sessionMatches, setSessionMatches] = useState<SessionLibraryEntry[]>([]);
  const [sessionSearchResults, setSessionSearchResults] = useState<SessionSearchResults | null>(
    null,
  );
  const currentSessionId =
    logsContext && !logsContext.isDemo && logsContext.sessionId !== "demo-fixture"
      ? logsContext.sessionId
      : null;

  useEffect(() => {
    if (!isDesktop) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const trimmed = query.trim();
      void fetchSessionLibrary({
        search: trimmed.length > 0 ? trimmed : null,
        status: "all",
        offset: 0,
        limit: 5,
      })
        .then((page) => {
          if (!cancelled) {
            setSessionMatches(page.entries);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSessionMatches([]);
          }
        });
      if (currentSessionId && trimmed.length >= 2) {
        void searchSessionData(currentSessionId, trimmed, 5)
          .then((results) => {
            if (!cancelled) {
              setSessionSearchResults(results);
            }
          })
          .catch(() => {
            if (!cancelled) {
              setSessionSearchResults(null);
            }
          });
      } else {
        setSessionSearchResults(null);
      }
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isDesktop, query, currentSessionId]);

  const actions = useMemo<PaletteAction[]>(() => {
    const routeActions: PaletteAction[] = ROUTES.map((route) => ({
      id: `route-${route.id}`,
      group: "Navigate",
      label: route.id === "welcome" ? "Connection setup" : route.label,
      hint: route.shortcut ? modShortcut(route.shortcut) : undefined,
      keywords: `${route.path} ${route.summary ?? ""}`,
      icon: route.icon,
      run: () => navigate(route.id),
    }));

    const workspaceActions: PaletteAction[] = [
      {
        id: "workspace-demo",
        group: "Workspace",
        label: "Open demo workspace",
        keywords: "fixture fictional logs network",
        icon: ArrowRight,
        run: () => navigate("logs"),
      },
      {
        id: "workspace-devices",
        group: "Workspace",
        label: "Open devices & connection",
        keywords: "device server pairing setup",
        icon: PlugZap,
        run: onOpenDevices,
      },
      {
        id: "layout-toggle-sidebar",
        group: "Workspace",
        label: "Toggle sidebar",
        hint: modShortcut(sidebarShortcut),
        keywords: "collapse expand navigation panel layout",
        icon: Monitor,
        run: () => {
          const store = usePreferencesStore.getState();
          store.update({ sidebarCollapsed: !store.preferences.sidebarCollapsed });
        },
      },
      {
        id: "layout-reset",
        group: "Workspace",
        label: "Reset layout preferences",
        keywords: "inspector size dock position sidebar defaults",
        icon: RotateCcw,
        run: () => {
          usePreferencesStore.getState().update({
            sidebarCollapsed: false,
            inspectorPosition: "right",
            inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
            inspectorHeight: DEFAULT_INSPECTOR_HEIGHT,
          });
        },
      },
    ];

    const themeActions: PaletteAction[] = THEME_ACTIONS.map((theme) => ({
      id: `theme-${theme.value}`,
      group: "Appearance",
      label: theme.label,
      keywords: "appearance color mode dark light system",
      icon: theme.icon,
      run: () => usePreferencesStore.getState().update({ theme: theme.value }),
    }));

    const sessionActions: PaletteAction[] = sessionMatches.map((entry) => ({
      id: `session-${entry.sessionId}`,
      group: "Sessions",
      label: `Open session · ${sessionDisplayName(entry)}`,
      keywords: `${entry.appName ?? ""} ${entry.deviceName ?? ""} ${entry.platform ?? ""} ${entry.sessionId}`,
      icon: History,
      run: () => openSessionInWorkspace(entry, navigate),
    }));

    const logResultActions: PaletteAction[] =
      currentSessionId && sessionSearchResults
        ? sessionSearchResults.logs.map((hit) => ({
            id: `log-hit-${hit.eventId}`,
            group: "Logs",
            label: hit.messagePreview.slice(0, 84) || "(empty log message)",
            keywords: `${hit.source ?? ""} ${hit.level} log console`,
            icon: Terminal,
            run: () => {
              openLogTarget({ sessionId: currentSessionId, eventId: hit.eventId });
              navigate("logs");
            },
          }))
        : [];

    const networkResultActions: PaletteAction[] =
      currentSessionId && sessionSearchResults
        ? sessionSearchResults.network.map((hit) => ({
            id: `network-hit-${hit.requestId}`,
            group: "Network Requests",
            label: `${hit.method ?? "Request"} ${formatEndpoint(hit.url)}`.slice(0, 96),
            keywords: `${hit.state} ${hit.statusCode ?? ""} network request`,
            icon: Globe,
            run: () => {
              openNetworkTarget({ sessionId: currentSessionId, requestId: hit.requestId });
              navigate("network-requests");
            },
          }))
        : [];

    return [
      ...routeActions,
      ...workspaceActions,
      ...sessionActions,
      ...logResultActions,
      ...networkResultActions,
      ...themeActions,
    ];
  }, [
    currentSessionId,
    navigate,
    onOpenDevices,
    openLogTarget,
    openNetworkTarget,
    sessionMatches,
    sidebarShortcut,
    sessionSearchResults,
  ]);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredActions = useMemo(() => {
    if (!normalizedQuery) {
      return actions;
    }
    const terms = normalizedQuery.split(/\s+/);
    return actions.filter((action) => {
      const haystack = `${action.label} ${action.group} ${action.keywords ?? ""}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [actions, normalizedQuery]);

  const groupedActions = useMemo(() => {
    const groups = new Map<string, Array<{ action: PaletteAction; index: number }>>();
    filteredActions.forEach((action, index) => {
      const entries = groups.get(action.group) ?? [];
      entries.push({ action, index });
      groups.set(action.group, entries);
    });
    return Array.from(groups.entries());
  }, [filteredActions]);

  const safeActiveIndex = filteredActions.length === 0 ? 0 : activeIndex % filteredActions.length;
  const activeAction = filteredActions[safeActiveIndex];

  useEffect(() => {
    if (!activeAction) {
      return;
    }
    const node = document.getElementById(paletteOptionId(activeAction.id));
    node?.scrollIntoView({ block: "nearest" });
  }, [activeAction]);

  const runAction = (action: PaletteAction | undefined) => {
    if (!action) {
      return;
    }
    onClose();
    action.run();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filteredActions.length > 0) {
        setActiveIndex((safeActiveIndex + 1) % filteredActions.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filteredActions.length > 0) {
        setActiveIndex((safeActiveIndex - 1 + filteredActions.length) % filteredActions.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      runAction(activeAction);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, filteredActions.length - 1));
    }
  };

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)]" />
      <DialogPrimitive.Content
        id={COMMAND_PALETTE_DIALOG_ID}
        className="fixed left-1/2 top-[16%] z-50 flex max-h-[min(520px,calc(100vh-120px))] w-[min(600px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-[6px] border border-border-strong bg-surface text-foreground shadow-[var(--shadow-overlay)] focus:outline-none"
      >
        <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          Search screens, workspace actions, local sessions and the current session's logs and
          network requests.
        </DialogPrimitive.Description>

        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-4">
          <Search aria-hidden="true" className="size-4 shrink-0 text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={activeAction ? paletteOptionId(activeAction.id) : undefined}
            aria-label="Search commands"
            aria-autocomplete="list"
            placeholder="Search screens and actions…"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted"
          />
          <Kbd>Esc</Kbd>
        </div>

        <div
          id="command-palette-list"
          role="listbox"
          aria-label="Commands"
          className="min-h-0 flex-1 overflow-y-auto py-1.5"
        >
          {filteredActions.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-[13px] font-medium text-secondary">No matching commands</p>
              <p className="mt-1 text-[12px] text-muted">
                Try “logs”, “network”, “theme” or “connection”.
              </p>
            </div>
          ) : (
            groupedActions.map(([group, entries]) => (
              <div key={group} role="group" aria-label={group} className="mb-1 last:mb-0">
                <div className="px-3 pb-1 pt-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
                  {group}
                </div>
                {entries.map(({ action, index }) => {
                  const Icon = action.icon;
                  const active = index === safeActiveIndex;
                  return (
                    <div
                      key={action.id}
                      id={paletteOptionId(action.id)}
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => runAction(action)}
                      className={cn(
                        "mx-1 flex h-8 cursor-pointer items-center gap-2.5 rounded-[4px] px-2 text-[13px]",
                        active
                          ? "bg-surface-selected text-foreground"
                          : "text-secondary hover:bg-surface-hover",
                      )}
                    >
                      <Icon
                        aria-hidden="true"
                        strokeWidth={1.75}
                        className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted")}
                      />
                      <span className="min-w-0 flex-1 truncate">{action.label}</span>
                      {action.hint ? <Kbd>{action.hint}</Kbd> : null}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex h-8 shrink-0 items-center justify-between border-t border-border px-3 text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <span>Navigate</span>
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd>
            <span>Select</span>
            <Kbd>Esc</Kbd>
            <span>Close</span>
          </span>
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenDevices,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenDevices: () => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {open ? (
        <PaletteContent onClose={() => onOpenChange(false)} onOpenDevices={onOpenDevices} />
      ) : null}
    </DialogPrimitive.Root>
  );
}
