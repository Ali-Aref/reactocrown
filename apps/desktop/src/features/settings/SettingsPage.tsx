import {
  Activity,
  Check,
  Globe,
  Info,
  Keyboard,
  Lock,
  Palette,
  PlugZap,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { pushToast } from "@/app/toast-store";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { LogoMark } from "@/components/Logo";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PortField } from "@/features/connection/PortField";
import { PairingCredentialCard } from "@/features/connection/PairingCredentialCard";
import { useConnectionStore } from "@/features/connection/connection-store";
import { serverStateLabel } from "@/features/connection/connection-view";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import {
  DEFAULT_INSPECTOR_HEIGHT,
  DEFAULT_INSPECTOR_WIDTH,
  websocketAddress,
  type ThemePreference,
} from "@/lib/preferences-schema";
import { useResolvedTheme } from "@/lib/use-resolved-theme";
import { modShortcut } from "@/lib/platform";
import { cn } from "@/lib/utils";

type SettingsCategory =
  "general" | "appearance" | "connection" | "capture" | "privacy" | "shortcuts" | "about";

interface CategoryDefinition {
  id: SettingsCategory;
  label: string;
  icon: typeof Palette;
  plannedSprint?: number;
  plannedDescription?: string;
}

const CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: "general",
    label: "General",
    icon: SlidersHorizontal,
    plannedSprint: 12,
    plannedDescription:
      "Launch behavior, startup workspace, language and session restoration become functional in Sprint 12 once sessions exist.",
  },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "connection", label: "Connection", icon: PlugZap },
  {
    id: "capture",
    label: "Capture & performance",
    icon: Activity,
    plannedSprint: 12,
    plannedDescription:
      "Retained logs, request limits, payload caps and automatic cleanup are enforced once capture and storage exist.",
  },
  {
    id: "privacy",
    label: "Privacy & security",
    icon: Lock,
    plannedSprint: 12,
    plannedDescription:
      "Redaction rules, masked fields, excluded endpoints and data deletion controls arrive with the Sprint 12 privacy work.",
  },
  {
    id: "shortcuts",
    label: "Keyboard shortcuts",
    icon: Keyboard,
    plannedSprint: 12,
    plannedDescription:
      "Shortcut reference and customization arrive in Sprint 12. The Sprint 01 global shortcuts are listed in the command palette and README.",
  },
  { id: "about", label: "About", icon: Info },
];

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  description: string;
}> = [
  { value: "dark", label: "Dark", description: "Deep blue-gray surfaces" },
  { value: "light", label: "Light", description: "Neutral surfaces, darker teal" },
  { value: "system", label: "System", description: "Follow OS appearance" },
];

const PREVIEW_PALETTES = {
  dark: {
    bg: "#0C1219",
    sidebar: "#101821",
    panel: "#131E28",
    border: "#293B45",
    accent: "#38DFC0",
  },
  light: {
    bg: "#F3F6F8",
    sidebar: "#EAEEF1",
    panel: "#FFFFFF",
    border: "#D2DBE2",
    accent: "#0E8574",
  },
} as const;

type ThemePreviewPalette = (typeof PREVIEW_PALETTES)[keyof typeof PREVIEW_PALETTES];

function ThemePreviewColumn({ palette }: { palette: ThemePreviewPalette }) {
  return (
    <div
      className="flex h-full w-full overflow-hidden"
      style={{ backgroundColor: palette.bg }}
      aria-hidden="true"
    >
      <div className="flex w-[24%] flex-col gap-1 p-1" style={{ backgroundColor: palette.sidebar }}>
        <span className="h-[3px] w-full rounded-full" style={{ backgroundColor: palette.accent }} />
        <span className="h-[2px] w-3/4 rounded-full" style={{ backgroundColor: palette.border }} />
        <span className="h-[2px] w-2/3 rounded-full" style={{ backgroundColor: palette.border }} />
        <span className="h-[2px] w-3/4 rounded-full" style={{ backgroundColor: palette.border }} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
        <span className="h-[3px] w-1/2 rounded-full" style={{ backgroundColor: palette.border }} />
        <div className="flex min-h-0 flex-1 gap-1">
          <div
            className="flex-1 rounded-[2px] border"
            style={{ backgroundColor: palette.panel, borderColor: palette.border }}
          />
          <div
            className="flex-1 rounded-[2px] border"
            style={{ backgroundColor: palette.panel, borderColor: palette.border }}
          />
        </div>
      </div>
    </div>
  );
}

function ThemePreview({ variant }: { variant: ThemePreference }) {
  if (variant === "system") {
    return (
      <div className="flex h-full w-full overflow-hidden rounded-[3px] border border-border">
        <div className="w-1/2">
          <ThemePreviewColumn palette={PREVIEW_PALETTES.dark} />
        </div>
        <div className="w-1/2 border-l border-border">
          <ThemePreviewColumn palette={PREVIEW_PALETTES.light} />
        </div>
      </div>
    );
  }
  return (
    <div className="h-full w-full overflow-hidden rounded-[3px] border border-border">
      <ThemePreviewColumn palette={PREVIEW_PALETTES[variant]} />
    </div>
  );
}

function SettingsCard({
  title,
  description,
  trailing,
  children,
}: {
  title: string;
  description?: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[6px] border border-border bg-surface p-3.5">
      <div className="mb-2.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-medium leading-[22px] text-foreground">
            {title}
          </h3>
          {description ? <p className="text-[11px] leading-4 text-muted">{description}</p> : null}
        </div>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function SettingRow({
  title,
  description,
  control,
}: {
  title: string;
  description: ReactNode;
  control: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-[260px]">
        <h4 className="text-[13px] font-medium leading-5 text-foreground">{title}</h4>
        <p className="mt-0.5 text-[11px] leading-4 text-muted">{description}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

function AppearanceSettings() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const resolvedTheme = useResolvedTheme();

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
            Appearance
          </h2>
          <p className="text-[12px] leading-4 text-muted">
            Theme and local layout preferences. Accent, density and typography arrive in Sprint 12.
          </p>
        </div>
      </div>

      <SettingsCard
        title="Theme"
        description="Choose how ReactoCrown looks. System follows your OS appearance and updates live."
        trailing={
          <span className="inline-flex h-[18px] shrink-0 items-center rounded-[3px] border px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.04em] tint-primary text-primary">
            {resolvedTheme} active
          </span>
        }
      >
        <div role="group" aria-label="Theme" className="grid gap-2 sm:grid-cols-3">
          {THEME_OPTIONS.map((option) => {
            const active = preferences.theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => updatePreferences({ theme: option.value })}
                className={cn(
                  "flex flex-col overflow-hidden rounded-[5px] border bg-background text-left transition-colors duration-150",
                  active ? "border-primary" : "border-border hover:border-border-strong",
                )}
              >
                <span className="block h-[72px] w-full border-b border-border bg-background p-2">
                  <ThemePreview variant={option.value} />
                </span>
                <span className="flex flex-col gap-0.5 px-2.5 py-2">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold leading-5 text-foreground">
                      {option.label}
                    </span>
                    {active ? (
                      <span className="grid size-4 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Check aria-hidden="true" className="size-2.5" strokeWidth={2.5} />
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[11px] leading-4 text-muted">{option.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard
        title="Sidebar & panels"
        description="Layout preferences are stored locally and applied the next time the desktop window opens."
      >
        <div className="flex flex-col">
          <SettingRow
            title="Collapse sidebar"
            description={
              <>
                Start with the compact 52 px icon sidebar. Toggle any time with{" "}
                <span className="font-mono text-[10px] text-secondary">{modShortcut("B")}</span>.
              </>
            }
            control={
              <Switch
                aria-label="Collapse sidebar"
                checked={preferences.sidebarCollapsed}
                onCheckedChange={(checked) => updatePreferences({ sidebarCollapsed: checked })}
              />
            }
          />
          <SettingRow
            title="Inspector position"
            description="Dock contextual detail inspectors to the right of the table or below it."
            control={
              <Select
                ariaLabel="Inspector position"
                value={preferences.inspectorPosition}
                onValueChange={(value) =>
                  updatePreferences({ inspectorPosition: value === "bottom" ? "bottom" : "right" })
                }
                options={[
                  { value: "right", label: "Right panel" },
                  { value: "bottom", label: "Bottom panel" },
                ]}
                className="w-[150px]"
              />
            }
          />
          <SettingRow
            title="Inspector size"
            description={`Right width ${preferences.inspectorWidth} px · bottom height ${preferences.inspectorHeight} px. Drag the divider or use arrow keys while it is focused; the size is remembered locally.`}
            control={
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  updatePreferences({
                    inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
                    inspectorHeight: DEFAULT_INSPECTOR_HEIGHT,
                  });
                  pushToast({ title: "Inspector size reset", variant: "success" });
                }}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reset size
              </Button>
            }
          />
        </div>
      </SettingsCard>

      <div className="rounded-[6px] border border-border bg-surface px-3.5 py-3 text-[11px] leading-4 text-muted">
        <span className="font-medium text-secondary">Arrives in Sprint 12:</span> accent color,
        interface density, font size, monospace toggle, startup behavior and settings search. These
        controls are intentionally not shown as active until they change real behavior.
      </div>
    </div>
  );
}

function ConnectionSettings() {
  const port = usePreferencesStore((state) => state.preferences.port);
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const stopServer = useConnectionStore((state) => state.stopServer);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const desktop = isDesktopBackend();
  const effectivePort = status?.port ?? port;
  const address = status?.address ?? websocketAddress(port);

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <div>
        <h2 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
          Connection
        </h2>
        <p className="text-[12px] leading-4 text-muted">
          Embedded loopback server, listening port and development pairing credential. Local-network
          mode is not available.
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <SettingsCard
          title="Local server"
          description="Binds 127.0.0.1 only. The desktop app starts and restarts the server automatically."
          trailing={
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={!desktop || !status}
              onClick={() => {
                if (!status) {
                  return;
                }
                if (status.state === "running") {
                  void stopServer();
                } else {
                  void restartServer(status.port);
                }
              }}
            >
              {desktop && status?.state === "running" ? "Stop server" : "Start server"}
            </Button>
          }
        >
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 rounded-[4px] border border-border bg-background px-2.5 py-2">
              <span
                aria-hidden="true"
                className={cn(
                  "size-[6px] shrink-0 rounded-full",
                  mode === "preview"
                    ? "bg-muted"
                    : status?.state === "running"
                      ? "bg-success"
                      : status?.state === "port_in_use" || status?.state === "error"
                        ? "bg-error"
                        : "bg-warning",
                )}
              />
              <span className="text-[12px] font-medium text-foreground">
                {mode === "preview" ? "Desktop app required" : serverStateLabel(status)}
              </span>
              <span className="ml-auto font-mono text-[10px] text-muted">
                {mode === "preview" ? "No listener" : `Port ${effectivePort}`}
              </span>
            </div>
            <p className="text-[11px] leading-4 text-muted">
              {mode === "preview"
                ? "Browser preview cannot bind the loopback listener. Run pnpm dev:desktop to start the real server."
                : status?.state === "port_in_use"
                  ? (status.error ??
                    "Another process is listening on this port. Pick a different port.")
                  : status?.state === "error"
                    ? (status.error ?? "The server could not start on this port.")
                    : status?.state === "running"
                      ? `Listening on ${address} · protocol v${status.protocolVersion} · ${status.connectedDevices} connected device${status.connectedDevices === 1 ? "" : "s"}.`
                      : "The loopback listener is stopped. Start the server to accept SDK connections."}
            </p>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Listening port"
          description="Loopback only. Saving a new port restarts the embedded server in the desktop app."
        >
          <PortField idPrefix="settings-port" />
        </SettingsCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <PairingCredentialCard />
        <SettingsCard
          title="WebSocket address"
          description="SDK clients connect to this loopback address and authenticate with the pairing credential in the first handshake frame."
          trailing={
            <CopyButton
              text={address}
              label="WebSocket address"
              className="size-7 border border-border"
            />
          }
        >
          <div className="flex items-center gap-2 rounded-[4px] border border-border bg-background px-2.5 py-2">
            <Globe aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
            <code className="min-w-0 flex-1 truncate font-mono text-[12px] leading-[18px] text-foreground">
              {address}
            </code>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-muted">
            Loopback only. Local-network connections require authenticated TLS and are not offered
            yet. No credential belongs in a URL, log or export.
          </p>
        </SettingsCard>
      </div>
    </div>
  );
}

function AboutSettings() {
  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col gap-3 pb-4">
      <div>
        <h2 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
          About
        </h2>
        <p className="text-[12px] leading-4 text-muted">
          Application information for the Sprint 05 multi-device Overview build.
        </p>
      </div>

      <SettingsCard title="ReactoCrown" description="Take control of your runtime.">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex size-10 items-center justify-center rounded-[6px] border tint-primary text-primary">
            <LogoMark className="size-6" />
          </span>
          <div>
            <div className="font-display text-[20px] font-semibold leading-[26px] text-foreground">
              ReactoCrown
            </div>
            <div className="font-mono text-[10px] leading-[14px] text-muted">
              Local-first debugging console for React Native and Expo
            </div>
          </div>
        </div>
        <FieldList
          fields={[
            { label: "Version", value: `v${__APP_VERSION__}`, mono: true },
            { label: "Build stage", value: "Sprint 05 — multi-device status + real Overview" },
            {
              label: "Log storage",
              value: "Sanitized bounded logs in SQLite under the OS app-data directory",
            },
            { label: "Desktop runtime", value: "Tauri v2 · native OS WebView · Rust backend" },
            {
              label: "Interface",
              value: "React 19 · TypeScript · Tailwind CSS · Radix primitives",
            },
            { label: "Data policy", value: "Local only. No telemetry, accounts or cloud sync." },
            {
              label: "Local preferences",
              value:
                "JSON preferences in the OS app-data directory; pairing credential kept in memory only",
            },
            { label: "Fonts", value: "Chakra Petch · Inter · JetBrains Mono (SIL OFL 1.1)" },
            { label: "Icons", value: "Lucide (ISC License)" },
            { label: "License", value: "MIT License" },
          ]}
        />
      </SettingsCard>
    </div>
  );
}

function PlannedSettings({ category }: { category: CategoryDefinition }) {
  const sprint = category.plannedSprint ?? 12;
  const sprintLabel = `Sprint ${String(sprint).padStart(2, "0")}`;
  const Icon = category.icon;
  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col gap-3 pb-4">
      <div>
        <h2 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
          {category.label}
        </h2>
        <p className="text-[12px] leading-4 text-muted">
          These settings are not active yet; later sprints wire them to real behavior.
        </p>
      </div>
      <div className="rounded-[6px] border border-border bg-surface">
        <EmptyState
          compact
          icon={Icon}
          title={`${category.label} arrives in ${sprintLabel}`}
          description={category.plannedDescription}
        />
      </div>
    </div>
  );
}

export function SettingsPage() {
  const [category, setCategory] = useState<SettingsCategory>("appearance");
  const activeCategory = CATEGORIES.find((item) => item.id === category) ?? CATEGORIES[1]!;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Settings"
        description="Preferences are stored locally on this machine and applied to the desktop window."
      />
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[224px] shrink-0 flex-col border-r border-border bg-sidebar">
          <div className="border-b border-border px-3 py-3">
            <div className="font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
              Preferences
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted">
              Local JSON in the OS app-data directory · applied on launch
            </p>
          </div>
          <nav
            aria-label="Settings categories"
            className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2"
          >
            {CATEGORIES.map((item) => {
              const Icon = item.icon;
              const active = item.id === category;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCategory(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-[30px] shrink-0 items-center gap-2 rounded-[3px] px-2 text-left text-[13px] font-medium leading-5 transition-colors duration-150",
                    active
                      ? "bg-surface-selected text-foreground"
                      : "text-secondary hover:bg-surface-hover hover:text-foreground",
                  )}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-[14px] w-[2px] -translate-y-1/2 rounded-full bg-primary"
                    />
                  ) : null}
                  <Icon
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted")}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="m-2 rounded-[5px] border border-border bg-surface p-3">
            <div className="flex items-center gap-2">
              <LogoMark className="size-4 text-primary" />
              <span className="font-display text-[12px] font-medium leading-4 text-foreground">
                ReactoCrown v{__APP_VERSION__}
              </span>
            </div>
            <p className="mt-1 font-mono text-[10px] leading-[14px] text-muted">
              Sprint 05 · loopback protocol v1 · multi-device Overview
            </p>
          </div>
        </aside>

        <section
          aria-label={`${activeCategory.label} settings`}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-3"
        >
          {activeCategory.id === "appearance" ? <AppearanceSettings /> : null}
          {activeCategory.id === "connection" ? <ConnectionSettings /> : null}
          {activeCategory.id === "about" ? <AboutSettings /> : null}
          {activeCategory.plannedSprint ? <PlannedSettings category={activeCategory} /> : null}
        </section>
      </div>
    </div>
  );
}
