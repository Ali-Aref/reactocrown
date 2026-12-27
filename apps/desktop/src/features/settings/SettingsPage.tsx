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
  Trash2,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { desktopQueryClient } from "@/app/query-client";
import { usePreferencesStore } from "@/app/preferences-store";
import { pushToast } from "@/app/toast-store";
import { CopyButton } from "@/components/CopyButton";
import { FieldList } from "@/components/FieldList";
import { LogoMark } from "@/components/Logo";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PortField } from "@/features/connection/PortField";
import { PairingCredentialCard } from "@/features/connection/PairingCredentialCard";
import { useConnectionStore } from "@/features/connection/connection-store";
import { serverStateLabel } from "@/features/connection/connection-view";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { effectiveDeviceName } from "@/features/devices/device-context";
import {
  DEFAULT_INSPECTOR_HEIGHT,
  DEFAULT_INSPECTOR_WIDTH,
  MAX_EXCLUDED_ENDPOINT_CHARS,
  MAX_PAIRING_TTL_MINUTES,
  MIN_PAIRING_TTL_MINUTES,
  parseRuleList,
  websocketAddress,
  type DensityPreference,
  type FontSizePreference,
  type PaletteShortcutKey,
  type SearchShortcutKey,
  type SidebarShortcutKey,
  type StartupWorkspacePreference,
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
}

const CATEGORIES: readonly CategoryDefinition[] = [
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "connection", label: "Connection", icon: PlugZap },
  { id: "capture", label: "Capture & performance", icon: Activity },
  { id: "privacy", label: "Privacy & security", icon: Lock },
  { id: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard },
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

const STARTUP_WORKSPACE_OPTIONS = [
  { value: "previous", label: "Restore last workspace" },
  { value: "welcome", label: "Connection setup" },
  { value: "demo", label: "Demo workspace (fictional)" },
] as const;

function formatPairingTtl(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} minutes`;
  }
  const hours = minutes / 60;
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

const PAIRING_TTL_OPTIONS = [5, 15, 30, 60, 120, 480, 1440].map((minutes) => ({
  value: String(minutes),
  label: formatPairingTtl(minutes),
}));

const LICENSE_ITEMS = [
  ["ReactoCrown", "MIT License"],
  ["Tauri v2", "MIT OR Apache-2.0"],
  ["React / React DOM", "MIT License"],
  ["TypeScript", "Apache-2.0 License"],
  ["Tailwind CSS", "MIT License"],
  ["Radix UI primitives", "MIT License"],
  ["Lucide icons", "ISC License"],
  ["TanStack Query / Virtual", "MIT License"],
  ["Zustand", "MIT License"],
  ["Chakra Petch · Inter · JetBrains Mono", "SIL Open Font License 1.1"],
  ["Rust crates (Tokio, Axum, rusqlite, serde, …)", "MIT OR Apache-2.0"],
  ["SQLite (bundled via rusqlite)", "Public Domain"],
] as const;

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

function PageIntro({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
          {title}
        </h2>
        <p className="text-[12px] leading-4 text-muted">{description}</p>
      </div>
    </div>
  );
}

function NumberSetting({
  title,
  description,
  value,
  min,
  max,
  unit,
  disabled,
  defaultValue,
  onApply,
}: {
  title: string;
  description: ReactNode;
  value: number;
  min: number;
  max: number;
  unit: string;
  disabled?: boolean;
  defaultValue?: number;
  onApply: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmed = draft.trim();
    if (!/^\d+$/.test(trimmed)) {
      setError(`Enter a whole number between ${min} and ${max}.`);
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (parsed < min || parsed > max) {
      setError(`Enter a whole number between ${min} and ${max}.`);
      return;
    }
    setError(null);
    setDraft(String(parsed));
    if (parsed !== value) {
      onApply(parsed);
    }
  };

  return (
    <div className="border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h4 className="text-[13px] font-medium leading-5 text-foreground">{title}</h4>
          <p className="mt-0.5 text-[11px] leading-4 text-muted">{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Input
            aria-label={title}
            value={draft}
            disabled={disabled}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submit();
              }
            }}
            className={cn("w-[104px] font-mono text-[12px]", error && "border-error")}
          />
          <span className="w-[58px] font-mono text-[10px] leading-4 text-muted">{unit}</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={submit}
            aria-label={`Apply ${title}`}
          >
            Apply
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-[11px] leading-4 text-error">
          {error}
        </p>
      ) : defaultValue !== undefined && value !== defaultValue ? (
        <p className="mt-1 font-mono text-[10px] leading-4 text-muted">
          Default {defaultValue.toLocaleString("en-US")} {unit}
        </p>
      ) : null}
    </div>
  );
}

function RuleListEditor({
  title,
  description,
  values,
  placeholder,
  maxChars,
  onChange,
}: {
  title: string;
  description: string;
  values: string[];
  placeholder: string;
  maxChars: number;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState(values.join("\n"));

  const apply = () => {
    const parsed = parseRuleList(draft, maxChars);
    setDraft(parsed.join("\n"));
    onChange(parsed);
  };

  return (
    <div className="border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h4 className="text-[13px] font-medium leading-5 text-foreground">{title}</h4>
          <p className="mt-0.5 text-[11px] leading-4 text-muted">{description}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={apply}>
          Save {title.toLowerCase()}
        </Button>
      </div>
      <textarea
        aria-label={title}
        value={draft}
        rows={3}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        className="mt-2 w-full resize-y rounded-[4px] border border-border bg-background px-2.5 py-2 font-mono text-[12px] leading-5 text-foreground outline-none placeholder:text-muted hover:border-border-strong focus-visible:border-primary"
      />
      <p className="mt-1 font-mono text-[10px] leading-4 text-muted">
        One entry per line or comma-separated · {values.length}/32 active · applies to new captures
      </p>
    </div>
  );
}

function GeneralSettings() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const updatePreferences = usePreferencesStore((state) => state.update);

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <PageIntro
        title="General"
        description="Startup behavior, workspace restoration and language. Stored locally and applied on launch."
      />

      <SettingsCard
        title="Launch behavior"
        description="These startup preferences are persisted in the local preferences file."
      >
        <SettingRow
          title="Startup workspace"
          description="Choose what opens when ReactoCrown starts without an explicit deep link."
          control={
            <Select
              ariaLabel="Startup workspace"
              value={preferences.startupWorkspace}
              onValueChange={(value) =>
                updatePreferences({ startupWorkspace: value as StartupWorkspacePreference })
              }
              options={STARTUP_WORKSPACE_OPTIONS}
              className="w-[220px]"
            />
          }
        />
        <SettingRow
          title="Start local server on launch"
          description="When off, the embedded loopback server stays stopped until you start it from Connection or Connection setup."
          control={
            <Switch
              aria-label="Start local server on launch"
              checked={preferences.autoStartServer}
              onCheckedChange={(checked) => updatePreferences({ autoStartServer: checked })}
            />
          }
        />
        <SettingRow
          title="Reopen previous session"
          description="When starting in a workspace, reopen the last stored session opened from the library. Ignored if that session was deleted."
          control={
            <Switch
              aria-label="Reopen previous session"
              checked={preferences.reopenPreviousSession}
              onCheckedChange={(checked) => updatePreferences({ reopenPreviousSession: checked })}
            />
          }
        />
        <SettingRow
          title="Remembered session"
          description={
            preferences.rememberedSessionId
              ? "Opened from the Sessions library; used by Reopen previous session."
              : "No stored session has been opened yet."
          }
          control={
            preferences.rememberedSessionId ? (
              <div className="flex items-center gap-2">
                <code className="max-w-[210px] truncate rounded-[3px] border border-border bg-background px-1.5 py-1 font-mono text-[10px] text-secondary">
                  {preferences.rememberedSessionId}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updatePreferences({ rememberedSessionId: null })}
                >
                  Forget
                </Button>
              </div>
            ) : (
              <span className="font-mono text-[10px] text-muted">None</span>
            )
          }
        />
      </SettingsCard>

      <SettingsCard title="Language" description="Interface localization">
        <SettingRow
          title="Application language"
          description="English is the only locale included in the MVP. Additional locales are hidden until translations are reviewed."
          control={
            <Select
              ariaLabel="Application language"
              value="en"
              onValueChange={() => undefined}
              options={[{ value: "en", label: "English (only supported)" }]}
              disabled
              className="w-[220px]"
            />
          }
        />
      </SettingsCard>
    </div>
  );
}

function AppearanceSettings() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const resolvedTheme = useResolvedTheme();

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <PageIntro
        title="Appearance"
        description="Theme, density, font size and local layout preferences. Changes apply live and persist."
      />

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

      <SettingsCard title="Typography & density" description="Applies immediately to every screen.">
        <SettingRow
          title="Interface density"
          description="Compact fits more rows and controls on screen; comfortable uses the approved shell spacing."
          control={
            <Select
              ariaLabel="Interface density"
              value={preferences.density}
              onValueChange={(value) => updatePreferences({ density: value as DensityPreference })}
              options={[
                { value: "comfortable", label: "Comfortable" },
                { value: "compact", label: "Compact" },
              ]}
              className="w-[170px]"
            />
          }
        />
        <SettingRow
          title="Font size"
          description="Scales interface typography without changing the semantic token colors."
          control={
            <Select
              ariaLabel="Font size"
              value={preferences.fontSize}
              onValueChange={(value) =>
                updatePreferences({ fontSize: value as FontSizePreference })
              }
              options={[
                { value: "small", label: "Small" },
                { value: "medium", label: "Medium (default)" },
                { value: "large", label: "Large" },
              ]}
              className="w-[170px]"
            />
          }
        />
        <SettingRow
          title="Accent color"
          description="Only the approved teal accent is exposed. Additional accents are hidden until matching Figma tokens are approved."
          control={
            <div className="flex items-center gap-2 rounded-[4px] border border-border bg-background px-2 py-1.5">
              <span
                aria-hidden="true"
                className="size-4 rounded-[3px] border border-border-strong"
                style={{ backgroundColor: resolvedTheme === "dark" ? "#38DFC0" : "#0E8574" }}
              />
              <span className="font-mono text-[11px] text-secondary">Teal (locked)</span>
            </div>
          }
        />
      </SettingsCard>

      <SettingsCard
        title="Sidebar & panels"
        description="Layout preferences are stored locally and restored on launch."
      >
        <div className="flex flex-col">
          <SettingRow
            title="Collapse sidebar"
            description={
              <>
                Start with the compact 52 px icon sidebar. Toggle any time with{" "}
                <span className="font-mono text-[10px] text-secondary">
                  {modShortcut(preferences.shortcutSidebar.toUpperCase())}
                </span>
                .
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
    </div>
  );
}

function ConnectionSettings() {
  const port = usePreferencesStore((state) => state.preferences.port);
  const pairingTtlMinutes = usePreferencesStore((state) => state.preferences.pairingTtlMinutes);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const stopServer = useConnectionStore((state) => state.stopServer);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const rotatePairingToken = useConnectionStore((state) => state.rotatePairingToken);
  const revokeDeviceIdentity = useConnectionStore((state) => state.revokeDeviceIdentity);
  const restoreDeviceIdentity = useConnectionStore((state) => state.restoreDeviceIdentity);
  const desktop = isDesktopBackend();
  const effectivePort = status?.port ?? port;
  const address = status?.address ?? websocketAddress(port);

  const knownDevices = new Map<
    string,
    { label: string; connected: boolean; identityKey: string }
  >();
  for (const device of status?.devices ?? []) {
    const key = device.identityKey?.trim() || device.sessionId;
    const existing = knownDevices.get(key);
    knownDevices.set(key, {
      identityKey: key,
      label: device.localAlias?.trim() || effectiveDeviceName(device),
      connected: existing?.connected || device.status === "connected",
    });
  }
  const revoked = new Set(status?.revokedIdentities ?? []);
  for (const key of revoked) {
    if (!knownDevices.has(key)) {
      knownDevices.set(key, { identityKey: key, label: key, connected: false });
    }
  }
  const deviceRows = Array.from(knownDevices.values()).sort((left, right) =>
    left.label.localeCompare(right.label),
  );

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <PageIntro
        title="Connection"
        description="Embedded loopback server, listening port, pairing credential, authorization and transfer security."
      />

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
          title="Pairing lifetime"
          description="Development credentials expire and are kept in memory only for this desktop run."
        >
          <SettingRow
            title="Credential lifetime"
            description={`${formatPairingTtl(MIN_PAIRING_TTL_MINUTES)} to ${formatPairingTtl(MAX_PAIRING_TTL_MINUTES)}. New credentials use this value; a shorter lifetime clamps the current credential immediately.`}
            control={
              <Select
                ariaLabel="Credential lifetime"
                value={String(pairingTtlMinutes)}
                onValueChange={(value) =>
                  updatePreferences({ pairingTtlMinutes: Number.parseInt(value, 10) })
                }
                options={PAIRING_TTL_OPTIONS}
                className="w-[150px]"
              />
            }
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <p className="min-w-0 flex-1 text-[11px] leading-4 text-muted">
              Regenerating invalidates the previous credential for all future handshakes. Existing
              connections stay open until disconnected or revoked.
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={!desktop || !status || status.state !== "running"}
              onClick={() => void rotatePairingToken()}
            >
              Regenerate credential
            </Button>
          </div>
        </SettingsCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <SettingsCard
          title="Device authorization"
          description="Revoking a device disconnects it and rejects future handshakes for that identity until authorization is restored."
        >
          {!desktop || mode === "preview" ? (
            <p className="text-[11px] leading-4 text-muted">
              Device authorization is managed by the embedded desktop server. Browser preview does
              not accept connections.
            </p>
          ) : deviceRows.length === 0 ? (
            <p className="text-[11px] leading-4 text-muted">
              No devices have connected yet. A successful handshake creates an authorization entry
              here.
            </p>
          ) : (
            <div className="flex flex-col">
              {deviceRows.map((device) => {
                const isRevoked = revoked.has(device.identityKey);
                return (
                  <div
                    key={device.identityKey}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1 basis-[200px]">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12px] font-medium text-foreground">
                          {device.label}
                        </span>
                        <span
                          className={cn(
                            "inline-flex h-[16px] items-center rounded-[3px] border px-1 font-mono text-[9px] uppercase",
                            isRevoked
                              ? "tint-error text-error"
                              : device.connected
                                ? "tint-success text-success"
                                : "tint-muted text-muted",
                          )}
                        >
                          {isRevoked ? "Revoked" : device.connected ? "Connected" : "Known"}
                        </span>
                      </div>
                      <code className="mt-0.5 block truncate font-mono text-[10px] leading-4 text-muted">
                        {device.identityKey}
                      </code>
                    </div>
                    {isRevoked ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void restoreDeviceIdentity(device.identityKey)}
                      >
                        Restore authorization
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void revokeDeviceIdentity(device.identityKey)}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SettingsCard>

        <SettingsCard
          title="Local-network mode"
          description="Authenticated TLS LAN connections are not implemented."
          trailing={
            <span className="inline-flex h-[18px] shrink-0 items-center rounded-[3px] border tint-warning px-1.5 font-mono text-[10px] uppercase text-warning">
              Unavailable
            </span>
          }
        >
          <p className="text-[11px] leading-4 text-muted">
            ReactoCrown only binds 127.0.0.1. No insecure LAN fallback is offered, and LAN controls
            are hidden until authenticated TLS with verified server certificates is available.
            Physical devices should use ADB reverse with the loopback address.
          </p>
        </SettingsCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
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
            Loopback only. No credential belongs in a URL, log or export.
          </p>
        </SettingsCard>

        <SettingsCard
          title="Connection policy"
          description="Fixed security limits enforced by the embedded server."
        >
          <FieldList
            fields={[
              { label: "Bind address", value: "127.0.0.1 only", mono: true },
              { label: "Handshake timeout", value: "5 s" },
              { label: "Failed handshakes", value: "8 per 10 s per address" },
              { label: "Max connections", value: "16 concurrent clients" },
              { label: "Rate limit", value: "300 messages/second per connection" },
              { label: "Credential handling", value: "Memory only, 0600 prefs, never exported" },
            ]}
          />
        </SettingsCard>
      </div>
    </div>
  );
}

function CaptureSettings() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const updatePreferences = usePreferencesStore((state) => state.update);

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <PageIntro
        title="Capture & performance"
        description="Real local retention, payload bounds and SDK capture policy. Saving applies limits live and persists them."
      />

      <div className="rounded-[6px] border border-border bg-surface px-3.5 py-2.5 text-[11px] leading-4 text-muted">
        <span className="font-medium text-secondary">Policy precedence:</span> the desktop policy
        can only narrow SDK capture or add redaction. Client-side limits always win over remote
        requests to widen capture. Changing rules affects new captures; previously redacted data is
        never restored.
      </div>

      <SettingsCard
        title="Retention & storage"
        description="Enforced by the SQLite worker immediately after saving; oldest non-live sessions are pruned first."
      >
        <div className="flex flex-col">
          <SettingRow
            title="Automatic cleanup"
            description="When on, sessions older than the retention window are removed on open, upsert, disconnect and import. Turning it off skips age cleanup; per-session/total quotas still apply."
            control={
              <Switch
                aria-label="Automatic cleanup"
                checked={preferences.autoCleanup}
                onCheckedChange={(checked) => updatePreferences({ autoCleanup: checked })}
              />
            }
          />
          <NumberSetting
            title="Retention window"
            description="Days to keep completed, interrupted and imported sessions."
            value={preferences.retentionDays}
            min={1}
            max={365}
            unit="days"
            disabled={!preferences.autoCleanup}
            onApply={(value) => updatePreferences({ retentionDays: value })}
          />
          <NumberSetting
            title="Maximum sessions"
            description="Oldest non-live sessions are pruned until this count is met."
            value={preferences.maxSessions}
            min={1}
            max={5000}
            unit="sessions"
            onApply={(value) => updatePreferences({ maxSessions: value })}
          />
          <NumberSetting
            title="Session storage budget"
            description="Total estimated captured-payload budget across sessions."
            value={preferences.maxTotalSessionMb}
            min={16}
            max={8192}
            unit="MB"
            onApply={(value) => updatePreferences({ maxTotalSessionMb: value })}
          />
          <NumberSetting
            title="Maximum import size"
            description="Hard limit for portable session archive files."
            value={preferences.maxImportMb}
            min={1}
            max={256}
            unit="MB"
            onApply={(value) => updatePreferences({ maxImportMb: value })}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="Capture limits"
        description="Applied in the engine per session and to newly connected SDK clients."
      >
        <div className="flex flex-col">
          <NumberSetting
            title="Maximum logs per session"
            description="Oldest logs in that session are dropped when the cap is exceeded."
            value={preferences.maxLogsPerSession}
            min={100}
            max={1_000_000}
            unit="logs"
            defaultValue={100_000}
            onApply={(value) => updatePreferences({ maxLogsPerSession: value })}
          />
          <NumberSetting
            title="Maximum requests per session"
            description="Oldest network metadata rows are dropped when the cap is exceeded."
            value={preferences.maxRequestsPerSession}
            min={100}
            max={500_000}
            unit="requests"
            defaultValue={50_000}
            onApply={(value) => updatePreferences({ maxRequestsPerSession: value })}
          />
          <NumberSetting
            title="Maximum log message length"
            description="Characters kept per log message and stack trace."
            value={preferences.maxMessageChars}
            min={256}
            max={8192}
            unit="chars"
            defaultValue={8192}
            onApply={(value) => updatePreferences({ maxMessageChars: value })}
          />
          <NumberSetting
            title="Maximum structured payload"
            description="Kilobytes allowed for serialized log arguments and body bounds sent to the SDK."
            value={preferences.maxPayloadKb}
            min={1}
            max={64}
            unit="KiB"
            defaultValue={32}
            onApply={(value) => updatePreferences({ maxPayloadKb: value })}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="SDK capture policy"
        description="Broadcast over the authenticated control channel after welcome and whenever these settings change."
      >
        <div className="flex flex-col">
          <NumberSetting
            title="SDK offline queue"
            description="Maximum queued events allowed on the client. Client-configured smaller queues win."
            value={preferences.sdkMaxQueueEvents}
            min={10}
            max={20_000}
            unit="events"
            defaultValue={20_000}
            onApply={(value) => updatePreferences({ sdkMaxQueueEvents: value })}
          />
          <SettingRow
            title="Allow request/response body capture"
            description="When off, the desktop policy forces body capture off in connected SDKs. When on, SDKs capture bounded bodies unless explicitly disabled in their config."
            control={
              <Switch
                aria-label="Allow request/response body capture"
                checked={preferences.allowNetworkBodyCapture}
                onCheckedChange={(checked) =>
                  updatePreferences({ allowNetworkBodyCapture: checked })
                }
              />
            }
          />
        </div>
      </SettingsCard>
    </div>
  );
}

function PrivacySettings() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const update = usePreferencesStore((state) => state.update);
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const clearAllLocalData = useConnectionStore((state) => state.clearAllLocalData);
  const desktop = isDesktopBackend();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const connectedDevices = status?.connectedDevices ?? 0;

  const handleRevealChange = (checked: boolean) => {
    update({ revealSensitiveValues: checked });
    // Drop any raw payloads already fetched into inspector caches.
    void desktopQueryClient.cancelQueries();
    desktopQueryClient.clear();
  };

  const handleDelete = async () => {
    if (deleting) {
      return;
    }
    setDeleting(true);
    const cleared = await clearAllLocalData();
    setDeleting(false);
    if (cleared) {
      update({ rememberedSessionId: null });
      setDeleteOpen(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-3 pb-4">
      <PageIntro
        title="Privacy & security"
        description="Show captured secrets by default or turn on redaction for new captures, display and exports."
      />

      <SettingsCard
        title="Sensitive values"
        description="Controls captured application data only. Pairing credentials, exports and imports stay redacted in both modes; Copy cURL includes captured request headers unless they were masked."
      >
        <SettingRow
          title="Show sensitive values"
          description="When on, sensitive headers, tokens, passwords, storage values and configured redaction lists are captured and shown in the app. Turning this off masks new captures and hides previously captured raw values in the app; stored rows are not scrubbed. Secrets may be visible on screen or copied to the clipboard."
          control={
            <Switch
              aria-label="Show sensitive values"
              checked={preferences.revealSensitiveValues}
              onCheckedChange={handleRevealChange}
            />
          }
        />
      </SettingsCard>

      <SettingsCard
        title="Built-in redaction"
        description={
          preferences.revealSensitiveValues
            ? "Inactive while Show sensitive values is on"
            : "Active in the SDK and engine"
        }
      >
        <FieldList
          fields={[
            { label: "Sensitive headers", value: "Authorization, Cookie, Set-Cookie, X-API-Key" },
            {
              label: "Sensitive JSON fields",
              value: "token, password, pin, secret, session id, …",
            },
            {
              label: "Pairing credential",
              value: "Masked as a literal secret; never written to logs, exports or preferences",
            },
            {
              label: "Sensitive storage keys",
              value: "Masked and flagged by storage adapters before transmission",
            },
            {
              label: "Exports",
              value: "Sanitized archives only; no credentials, device aliases or other sessions",
            },
          ]}
        />
        <p className="mt-2 text-[11px] leading-4 text-muted">
          Redaction is best-effort pattern matching and does not claim to catch every possible
          secret. Use synthetic data while testing.
        </p>
      </SettingsCard>

      <SettingsCard
        title="Custom redaction & exclusions"
        description={
          preferences.revealSensitiveValues
            ? "Redaction fields, headers and query params apply when Show sensitive values is off. Excluded endpoints always apply."
            : "Applied to new SDK captures via capture policy; logs and network events are also re-checked in the Rust engine before SQLite/export."
        }
      >
        {preferences.revealSensitiveValues ? (
          <p className="mb-2 text-[11px] leading-4 text-muted">
            Additional redaction rules are inactive while Show sensitive values is on.
          </p>
        ) : null}
        <div className="flex flex-col">
          <RuleListEditor
            title="Additional sensitive fields"
            description="JSON/object keys to mask recursively in logs, network bodies, state and query details when Show sensitive values is off."
            values={preferences.redactionFields}
            placeholder={"customerEmail\naccountNumber"}
            maxChars={64}
            onChange={(values) => update({ redactionFields: values })}
          />
          <RuleListEditor
            title="Additional sensitive headers"
            description="Header names whose values are replaced with [redacted] when Show sensitive values is off."
            values={preferences.redactionHeaders}
            placeholder={"x-tenant-secret\nx-debug-auth"}
            maxChars={64}
            onChange={(values) => update({ redactionHeaders: values })}
          />
          <RuleListEditor
            title="Additional sensitive query params"
            description="Query parameter names masked in URLs and free-form strings when Show sensitive values is off."
            values={preferences.redactionQueryParams}
            placeholder={"syntheticKey\nshareToken"}
            maxChars={64}
            onChange={(values) => update({ redactionQueryParams: values })}
          />
          <RuleListEditor
            title="Excluded endpoints"
            description="URL substrings or prefixes that are never captured as network requests (for example /v1/health), in both modes. Matching requests are dropped before persistence."
            values={preferences.excludedEndpoints}
            placeholder={"/v1/health\n127.0.0.1:7070/v1/private"}
            maxChars={MAX_EXCLUDED_ENDPOINT_CHARS}
            onChange={(values) => update({ excludedEndpoints: values })}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="Local data management"
        description="Delete everything ReactoCrown captured on this machine."
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[300px]">
            <h4 className="text-[13px] font-medium leading-5 text-foreground">
              Delete all captured local data
            </h4>
            <p className="mt-0.5 text-[11px] leading-4 text-muted">
              Removes all sessions and their logs, network requests, state, storage, query,
              navigation and command rows plus local device aliases. Preferences remain. Deleting
              SQLite rows is not a guarantee of forensic erasure.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 border-error/50 text-error hover:border-error hover:bg-surface-hover"
            disabled={!desktop || mode === "preview" || connectedDevices > 0}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            Delete all local data
          </Button>
        </div>
        {!desktop || mode === "preview" ? (
          <p className="mt-2 text-[11px] leading-4 text-muted">
            Local data deletion is available in the desktop app only.
          </p>
        ) : connectedDevices > 0 ? (
          <p className="mt-2 text-[11px] leading-4 text-warning">
            Disconnect live devices before deleting all captured data.
          </p>
        ) : null}
      </SettingsCard>

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) {
            setDeleteOpen(open);
          }
        }}
      >
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <DialogHeader
            title="Delete all local captured data?"
            description="This removes every stored session and captured row from local SQLite. Preferences and the current pairing credential stay in memory. This cannot be undone and is not a forensic erasure guarantee."
          />
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              disabled={deleting}
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="border-error bg-error text-white hover:border-error hover:bg-error"
            >
              Delete all local data
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ShortcutsSettings() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const update = usePreferencesStore((state) => state.update);

  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-3 pb-4">
      <PageIntro
        title="Keyboard shortcuts"
        description="Global shortcuts apply immediately and persist with the rest of your preferences."
      />

      <SettingsCard title="Global shortcuts">
        <div className="flex flex-col">
          <SettingRow
            title="Enable keyboard shortcuts"
            description="When off, modifier shortcuts and view switching keys are ignored. Escape and arrow keys in dialogs/inspectors still work."
            control={
              <Switch
                aria-label="Enable keyboard shortcuts"
                checked={preferences.shortcutsEnabled}
                onCheckedChange={(checked) => update({ shortcutsEnabled: checked })}
              />
            }
          />
          <SettingRow
            title="Command palette"
            description="Open or close the global command palette."
            control={
              <Select
                ariaLabel="Command palette shortcut"
                value={preferences.shortcutPalette}
                disabled={!preferences.shortcutsEnabled}
                onValueChange={(value) => update({ shortcutPalette: value as PaletteShortcutKey })}
                options={[
                  { value: "k", label: `${modShortcut("K")} (default)` },
                  { value: "p", label: modShortcut("P") },
                ]}
                className="w-[170px]"
              />
            }
          />
          <SettingRow
            title="Toggle sidebar"
            description="Collapse or expand the navigation sidebar in the workspace."
            control={
              <Select
                ariaLabel="Toggle sidebar shortcut"
                value={preferences.shortcutSidebar}
                disabled={!preferences.shortcutsEnabled}
                onValueChange={(value) => update({ shortcutSidebar: value as SidebarShortcutKey })}
                options={[
                  { value: "b", label: `${modShortcut("B")} (default)` },
                  { value: "s", label: modShortcut("S") },
                ]}
                className="w-[170px]"
              />
            }
          />
          <SettingRow
            title="Focus search"
            description="Focus Logs or Network search, or open the command palette elsewhere."
            control={
              <Select
                ariaLabel="Focus search shortcut"
                value={preferences.shortcutSearch}
                disabled={!preferences.shortcutsEnabled}
                onValueChange={(value) => update({ shortcutSearch: value as SearchShortcutKey })}
                options={[
                  { value: "f", label: `${modShortcut("F")} (default)` },
                  { value: "g", label: modShortcut("G") },
                ]}
                className="w-[170px]"
              />
            }
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="Fixed shortcuts"
        description="These navigation and accessibility keys are not customizable."
      >
        <FieldList
          fields={[
            { label: `${modShortcut("1")}`, value: "Overview" },
            { label: `${modShortcut("2")}`, value: "Logs" },
            { label: `${modShortcut("3")}`, value: "Network Requests" },
            { label: "Escape", value: "Close the detail inspector or open dialog" },
            {
              label: "Arrow keys",
              value: "Move through palette results or resize a focused divider",
            },
            { label: "Shift + Arrow", value: "Resize a focused divider in larger steps" },
          ]}
        />
        <p className="mt-2 text-[11px] leading-4 text-muted">
          Active shortcuts: {modShortcut(preferences.shortcutPalette.toUpperCase())} palette ·{" "}
          {modShortcut(preferences.shortcutSidebar.toUpperCase())} sidebar ·{" "}
          {modShortcut(preferences.shortcutSearch.toUpperCase())} search.
        </p>
      </SettingsCard>
    </div>
  );
}

function AboutSettings() {
  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-3 pb-4">
      <PageIntro
        title="About"
        description="Application information, data policy and open-source licenses."
      />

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
            { label: "Build stage", value: "Sprint 12 — settings, privacy and secure connections" },
            {
              label: "Log storage",
              value: "Sanitized bounded logs in SQLite under the OS app-data directory",
            },
            { label: "Desktop runtime", value: "Tauri v2 · native OS WebView · Rust backend" },
            {
              label: "Interface",
              value: "React 19 · TypeScript · Tailwind CSS · Radix primitives",
            },
            {
              label: "Data policy",
              value: "Local only. No telemetry, analytics, accounts, cloud sync or update checks.",
            },
            {
              label: "Local preferences",
              value:
                "JSON preferences in the OS app-data directory; pairing credential kept in memory only",
            },
            {
              label: "Network exposure",
              value: "127.0.0.1 loopback only; no LAN mode or insecure fallback",
            },
            { label: "License", value: "MIT License" },
          ]}
        />
      </SettingsCard>

      <SettingsCard title="Open-source licenses" description="Key runtime and tooling dependencies">
        <FieldList
          fields={LICENSE_ITEMS.map(([name, license]) => ({ label: name, value: license }))}
        />
        <p className="mt-2 text-[11px] leading-4 text-muted">
          A dependency license summary is maintained in docs/licenses.md and the repository MIT
          license is distributed with this project. Full third-party notices should be generated
          before public binary distribution. No GPL/AGPL runtime dependencies are included.
        </p>
      </SettingsCard>

      <SettingsCard title="Acknowledgements" description="Design and ecosystem inspiration">
        <p className="text-[11px] leading-4 text-secondary">
          HUD Minimalism design direction combined with the inspection workflows of Chrome DevTools,
          Proxyman, Linear and Zed. ReactoCrown is an independent project and is not affiliated with
          or compatible with Reactotron.
        </p>
      </SettingsCard>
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
        description="Every preference here changes real behavior, is stored locally on this machine and persists across restarts."
      />
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[224px] shrink-0 flex-col border-r border-border bg-sidebar">
          <div className="border-b border-border px-3 py-3">
            <div className="font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
              Preferences
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted">
              Local JSON in the OS app-data directory · applied live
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
              Sprint 12 · loopback protocol v1 · schema v2
            </p>
          </div>
        </aside>

        <section
          aria-label={`${activeCategory.label} settings`}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-3"
        >
          {activeCategory.id === "general" ? <GeneralSettings /> : null}
          {activeCategory.id === "appearance" ? <AppearanceSettings /> : null}
          {activeCategory.id === "connection" ? <ConnectionSettings /> : null}
          {activeCategory.id === "capture" ? <CaptureSettings /> : null}
          {activeCategory.id === "privacy" ? <PrivacySettings /> : null}
          {activeCategory.id === "shortcuts" ? <ShortcutsSettings /> : null}
          {activeCategory.id === "about" ? <AboutSettings /> : null}
        </section>
      </div>
    </div>
  );
}
