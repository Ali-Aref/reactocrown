import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  History,
  LoaderCircle,
  PanelRight,
  Play,
  RefreshCw,
  Search,
  SearchX,
  ShieldAlert,
  Terminal,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { releaseSessionQueries } from "@/app/query-client";
import { pushToast } from "@/app/toast-store";
import { CopyButton } from "@/components/CopyButton";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { PageHeader } from "@/components/PageHeader";
import { ResizableInspector } from "@/components/ResizableInspector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  executionResultText,
  executionStatusLabel,
  executionStatusTone,
  parameterTypeLabel,
} from "@/features/commands/command-format";
import {
  executeCommand,
  fetchCommandHistory,
  fetchCommandRegistry,
} from "@/features/commands/command-ipc";
import type {
  CommandDescriptor,
  CommandExecutionRecord,
  CommandExecutionResult,
  CommandParameterDescriptor,
  CommandRegistryRecord,
} from "@/features/commands/command-types";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import type { LiveDevice } from "@/features/connection/connection-types";
import { DEMO_COMMANDS_SNAPSHOT } from "@/features/demo/demo-commands";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceIdentityKey,
  sessionDeviceLabel,
} from "@/features/devices/device-context";
import { formatTimestampMs } from "@/features/logs/log-format";
import { fetchLogSessions } from "@/features/logs/logs-ipc";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { describeError } from "@/lib/preferences";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

const SESSION_LIST_LIMIT = 20;
const HISTORY_LIMIT = 100;

type ParamValue = string | boolean;

function liveSessionSummary(
  liveDevice: LiveDevice,
  storedEntry: LogSessionSummary | undefined,
): LogSessionSummary {
  return {
    sessionId: liveDevice.sessionId,
    identityKey: liveDevice.identityKey ?? resolveDeviceIdentityKey(liveDevice),
    deviceAlias: liveDevice.localAlias ?? null,
    capabilities: liveDevice.capabilities,
    deviceId: liveDevice.deviceId,
    runtimeVersion: liveDevice.runtimeVersion,
    appName: liveDevice.appName,
    appVersion: liveDevice.appVersion,
    deviceName: liveDevice.deviceName ?? liveDevice.name,
    platform: liveDevice.platform,
    osVersion: liveDevice.osVersion,
    clientName: liveDevice.clientName,
    clientVersion: liveDevice.clientVersion,
    startedAtMs: liveDevice.connectedAtMs,
    endedAtMs: liveDevice.disconnectedAtMs,
    logCount: storedEntry?.logCount ?? 0,
    networkCount: storedEntry?.networkCount ?? 0,
    droppedReported: liveDevice.droppedReported,
    lastLogAtMs: storedEntry?.lastLogAtMs ?? null,
    lastNetworkAtMs: storedEntry?.lastNetworkAtMs ?? null,
  };
}

function formatHeadline(
  session: LogSessionSummary | null,
  isDemo: boolean,
  isLive: boolean,
): string {
  if (isDemo) {
    return "Demo fixture · fictional registered commands · read-only, never executed";
  }
  if (!session) {
    return "No application session selected";
  }
  const app = session.appName ?? "Application not reported";
  return `${app} · ${sessionDeviceLabel(session)} · ${
    isLive
      ? "live registered commands with explicit execution"
      : "historical captured commands and execution history (read-only)"
  }`;
}

function defaultParamValues(command: CommandDescriptor): Record<string, ParamValue> {
  const values: Record<string, ParamValue> = {};
  for (const parameter of command.parameters) {
    if (parameter.type === "boolean") {
      values[parameter.name] = false;
    } else if (parameter.type === "select") {
      values[parameter.name] = parameter.options?.[0] ?? "";
    } else {
      values[parameter.name] = "";
    }
  }
  return values;
}

function buildParams(
  command: CommandDescriptor,
  values: Record<string, ParamValue>,
): { ok: true; params: Record<string, unknown> } | { ok: false; error: string } {
  const params: Record<string, unknown> = {};
  for (const parameter of command.parameters) {
    const raw = values[parameter.name];
    switch (parameter.type) {
      case "string": {
        const text = typeof raw === "string" ? raw : "";
        if (parameter.required && text.trim().length === 0) {
          return { ok: false, error: `Parameter "${parameter.label}" is required.` };
        }
        if (text.length > 1024) {
          return {
            ok: false,
            error: `Parameter "${parameter.label}" must be at most 1024 characters.`,
          };
        }
        if (text.length > 0) {
          params[parameter.name] = text;
        }
        break;
      }
      case "number": {
        const text = typeof raw === "string" ? raw.trim() : "";
        if (text.length === 0) {
          if (parameter.required) {
            return { ok: false, error: `Parameter "${parameter.label}" is required.` };
          }
          break;
        }
        const number = Number(text);
        if (!Number.isFinite(number)) {
          return {
            ok: false,
            error: `Parameter "${parameter.label}" must be a finite number.`,
          };
        }
        params[parameter.name] = number;
        break;
      }
      case "boolean": {
        if (typeof raw !== "boolean") {
          return {
            ok: false,
            error: `Parameter "${parameter.label}" must be true or false.`,
          };
        }
        params[parameter.name] = raw;
        break;
      }
      case "select": {
        const text = typeof raw === "string" ? raw : "";
        if (text.length === 0) {
          if (parameter.required) {
            return { ok: false, error: `Parameter "${parameter.label}" is required.` };
          }
          break;
        }
        if (!(parameter.options ?? []).includes(text)) {
          return {
            ok: false,
            error: `Parameter "${parameter.label}" is not an available option.`,
          };
        }
        params[parameter.name] = text;
        break;
      }
    }
  }
  return { ok: true, params };
}

function ParameterField({
  parameter,
  value,
  onChange,
  disabled,
}: {
  parameter: CommandParameterDescriptor;
  value: ParamValue;
  onChange: (value: ParamValue) => void;
  disabled: boolean;
}) {
  const inputId = `command-param-${parameter.name}`;
  if (parameter.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[4px] border border-border bg-surface px-3 py-2">
        <label htmlFor={inputId} className="min-w-0">
          <span className="block text-[12px] font-medium text-foreground">
            {parameter.label}
            {parameter.required ? <span className="ml-1 text-error">*</span> : null}
          </span>
          {parameter.description ? (
            <span className="mt-0.5 block text-[11px] leading-4 text-muted">
              {parameter.description}
            </span>
          ) : null}
        </label>
        <Switch
          id={inputId}
          checked={value === true}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-label={parameter.label}
        />
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="block text-[12px] font-medium text-foreground">
        {parameter.label}
        {parameter.required ? <span className="ml-1 text-error">*</span> : null}
        <span className="ml-1.5 font-mono text-[10px] font-normal text-muted">
          {parameterTypeLabel(parameter.type)}
        </span>
      </label>
      {parameter.description ? (
        <p className="text-[11px] leading-4 text-muted">{parameter.description}</p>
      ) : null}
      {parameter.type === "select" ? (
        <Select
          id={inputId}
          ariaLabel={parameter.label}
          value={typeof value === "string" ? value : ""}
          onValueChange={onChange}
          options={(parameter.options ?? []).map((option) => ({ value: option, label: option }))}
          disabled={disabled}
          className="h-8 w-full text-[12px]"
        />
      ) : (
        <Input
          id={inputId}
          type={parameter.type === "number" ? "number" : "text"}
          aria-label={parameter.label}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          maxLength={parameter.type === "string" ? 1024 : undefined}
          className="h-8 text-[12px]"
        />
      )}
    </div>
  );
}

function CommandInspector({
  command,
  isLive,
  isDemo,
  isExecuting,
  actionError,
  latestResult,
  paramValues,
  onParamChange,
  onExecute,
}: {
  command: CommandDescriptor | null;
  isLive: boolean;
  isDemo: boolean;
  isExecuting: boolean;
  actionError: string | null;
  latestResult: CommandExecutionResult | null;
  paramValues: Record<string, ParamValue>;
  onParamChange: (name: string, value: ParamValue) => void;
  onExecute: (command: CommandDescriptor) => void;
}) {
  if (!command) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        <div className="flex items-start gap-2 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
          <Terminal aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          Select a registered command to inspect its description, typed parameters and execution
          result. Only commands explicitly registered by the connected application appear here.
        </div>
        <FieldList
          style="inspector"
          fields={[
            {
              label: "Mode",
              value: isDemo
                ? "Demo fixture (fictional, read-only)"
                : isLive
                  ? "Live application (explicit execution)"
                  : "Historical session (read-only)",
            },
            {
              label: "Execution",
              value: isLive
                ? "Requires explicit Execute; destructive commands ask for confirmation"
                : "Unavailable outside a live connected session",
            },
          ]}
        />
      </div>
    );
  }
  const resultForCommand =
    latestResult && latestResult.commandId === command.id ? latestResult : null;
  const outcomeUnknown =
    resultForCommand?.status === "timeout" || resultForCommand?.status === "unknown";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div>
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="font-display text-[14px] font-semibold text-foreground">{command.name}</h2>
          {command.destructive ? <Badge tone="error">Destructive</Badge> : null}
          {command.mutating ? (
            <Badge tone="warning">Mutating</Badge>
          ) : (
            <Badge tone="neutral">Read-only</Badge>
          )}
          {command.shortcut ? <Badge tone="neutral">{command.shortcut}</Badge> : null}
        </div>
        <div className="mt-1 flex items-center gap-1 font-mono text-[10px] text-muted">
          <span>{command.id}</span>
          <CopyButton text={command.id} label={`command id ${command.name}`} />
        </div>
        <p className="mt-2 text-[12px] leading-5 text-secondary">{command.description}</p>
      </div>

      {isDemo ? (
        <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
          Demo fixture commands are fictional and never executed. Connect a development build that
          calls client.registerCommand(...) to run real commands.
        </div>
      ) : !isLive ? (
        <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
          Historical sessions are read-only. Command execution requires a live connected session
          that advertises the commands capability and still has this command registered.
        </div>
      ) : null}

      <section aria-label="Command parameters" className="space-y-2">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.06em] text-muted">Parameters</h3>
        {command.parameters.length === 0 ? (
          <p className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] text-muted">
            This command declares no parameters.
          </p>
        ) : (
          command.parameters.map((parameter) => (
            <ParameterField
              key={parameter.name}
              parameter={parameter}
              value={paramValues[parameter.name] ?? (parameter.type === "boolean" ? false : "")}
              onChange={(value) => onParamChange(parameter.name, value)}
              disabled={!isLive || isDemo || isExecuting}
            />
          ))
        )}
      </section>

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded-[4px] border border-error/40 bg-background p-2.5 text-[11px] leading-4 text-error"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>{actionError}</span>
        </div>
      ) : null}

      <Button
        variant={command.destructive ? "secondary" : "primary"}
        size="sm"
        disabled={!isLive || isDemo || isExecuting}
        onClick={() => onExecute(command)}
        aria-label={`Execute command ${command.name}`}
        className={cn(
          "self-start",
          command.destructive && "border-error/60 text-error hover:border-error hover:bg-error/10",
        )}
      >
        {isExecuting ? (
          <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
        ) : command.destructive ? (
          <ShieldAlert aria-hidden="true" className="size-3.5" />
        ) : (
          <Play aria-hidden="true" className="size-3.5" />
        )}
        {isExecuting ? "Executing…" : command.destructive ? "Review and execute…" : "Execute"}
      </Button>

      <section aria-label="Execution result" className="space-y-2 border-t border-border pt-3">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.06em] text-muted">
          Execution status
        </h3>
        {resultForCommand ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={executionStatusTone(resultForCommand.status)}>
                {executionStatusLabel(resultForCommand.status)}
              </Badge>
              {resultForCommand.durationMs !== undefined ? (
                <span className="font-mono text-[10px] text-muted">
                  {resultForCommand.durationMs} ms
                </span>
              ) : null}
              <span className="font-mono text-[10px] text-muted">
                {formatTimestampMs(resultForCommand.executedAtMs, "clock")}
              </span>
            </div>
            {outcomeUnknown ? (
              <div
                role="status"
                className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-background p-2.5 text-[11px] leading-4 text-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Outcome unknown. ReactoCrown never retries a command automatically after a timeout
                or disconnect; check the application state before running it again.
              </div>
            ) : null}
            {resultForCommand.error ? (
              <div
                role="alert"
                className="flex items-start gap-1.5 rounded-[4px] border border-error/40 bg-background p-2.5 font-mono text-[11px] leading-4 text-error"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 break-words">{resultForCommand.error}</span>
              </div>
            ) : null}
            {resultForCommand.ok ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.05em] text-muted">
                    Returned result
                  </span>
                  <CopyButton
                    text={executionResultText(resultForCommand.result)}
                    label={`result for ${command.name}`}
                  />
                </div>
                <JsonView value={resultForCommand.result ?? null} className="max-h-[220px]" />
                {resultForCommand.resultTruncated ? (
                  <p className="text-[10px] leading-4 text-warning">
                    The returned result was truncated to the bounded command result size.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-[11px] leading-4 text-muted">
            No execution has been started for this command in this view.
          </p>
        )}
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: CommandExecutionRecord["status"] }) {
  return (
    <Badge tone={executionStatusTone(status)} className="font-mono text-[10px]">
      {executionStatusLabel(status)}
    </Badge>
  );
}

export function CommandsPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const status = useConnectionStore((state) => state.status);
  const liveCommandRevision = useConnectionStore((state) => state.liveCommandRevision);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;

  const [selection, setSelection] = useState("auto");
  const [activeTab, setActiveTab] = useState<"commands" | "history">("commands");
  const [selectedCommandId, setSelectedCommandId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [paramValues, setParamValues] = useState<Record<string, ParamValue>>({});
  const [executing, setExecuting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<CommandExecutionResult | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<CommandDescriptor | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
    setSelectedCommandId(null);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim().toLowerCase());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const sessionsQuery = useQuery({
    queryKey: ["log-sessions"],
    queryFn: () => fetchLogSessions(SESSION_LIST_LIMIT),
    enabled: isDesktop,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });

  const storedSessions = sessionsQuery.data ?? [];
  const liveSessionEntry = activeLiveSessionId
    ? storedSessions.find((session) => session.sessionId === activeLiveSessionId)
    : undefined;
  const liveSummary = liveDevice ? liveSessionSummary(liveDevice, liveSessionEntry) : null;
  const mergedSessions: LogSessionSummary[] = [
    ...(liveSummary ? [liveSummary] : []),
    ...storedSessions.filter((session) => session.sessionId !== liveSummary?.sessionId),
  ];
  const activeStoredForSelection = resolveActiveStoredSession(
    mergedSessions,
    liveDevice,
    activeDeviceSelection,
  );

  let resolvedValue: string | null = null;
  if (selection === "demo") {
    resolvedValue = "demo";
  } else if (selection !== "auto") {
    if (mergedSessions.some((session) => session.sessionId === selection)) {
      resolvedValue = selection;
    } else if (!sessionsQuery.isPending) {
      if (activeLiveSessionId) {
        resolvedValue = activeLiveSessionId;
      } else if (mergedSessions[0]) {
        resolvedValue = mergedSessions[0].sessionId;
      } else if (!isDesktop) {
        resolvedValue = "demo";
      }
    }
  } else if (activeLiveSessionId) {
    resolvedValue = activeLiveSessionId;
  } else if (activeStoredForSelection) {
    resolvedValue = activeStoredForSelection.sessionId;
  } else if (activeDeviceSelection) {
    resolvedValue = null;
  } else {
    const commandsCapable = mergedSessions.find(
      (session) => session.capabilities?.includes("commands") ?? false,
    );
    if (commandsCapable) {
      resolvedValue = commandsCapable.sessionId;
    } else if (mergedSessions[0]) {
      resolvedValue = mergedSessions[0].sessionId;
    } else if (!isDesktop || workspace === "demo") {
      resolvedValue = "demo";
    }
  }

  const isDemo = resolvedValue === "demo";
  const selectedSession =
    resolvedValue && !isDemo
      ? (mergedSessions.find((session) => session.sessionId === resolvedValue) ?? null)
      : null;
  const isCommandSession = isDesktop && !isDemo && selectedSession !== null;
  const isLive = isCommandSession && selectedSession?.sessionId === activeLiveSessionId;
  const sessionSupportsCommands =
    isDemo || Boolean(selectedSession?.capabilities?.includes("commands") ?? false);
  const resolvedSessionId = isDemo ? null : (selectedSession?.sessionId ?? null);

  const sessionOptions: SelectOption[] = [
    ...mergedSessions.map((session) => ({
      value: session.sessionId,
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${session.appName ?? "Application not reported"} · ${sessionDeviceLabel(session)}${(session.capabilities?.includes("commands") ?? false) ? "" : " (commands unavailable)"}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const [handledResolvedValue, setHandledResolvedValue] = useState(resolvedValue);
  if (handledResolvedValue !== resolvedValue) {
    setHandledResolvedValue(resolvedValue);
    setSelectedCommandId(null);
    setSearchInput("");
    setAppliedSearch("");
    setActiveTab("commands");
    setInspectorOpen(true);
    setActionError(null);
    setLatestResult(null);
    setPageError(null);
  }

  const registryQuery = useQuery({
    queryKey: ["command-registry", resolvedSessionId, isLive ? "live" : "stored"],
    queryFn: () => fetchCommandRegistry(resolvedSessionId!),
    enabled: !isDemo && isDesktop && resolvedSessionId !== null && sessionSupportsCommands,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const historyQuery = useQuery({
    queryKey: ["command-history", resolvedSessionId, isLive ? "live" : "stored"],
    queryFn: () => fetchCommandHistory(resolvedSessionId!, HISTORY_LIMIT, 0),
    enabled: !isDemo && isDesktop && resolvedSessionId !== null && sessionSupportsCommands,
    placeholderData: keepPreviousData,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const registry: CommandRegistryRecord | null = isDemo
    ? DEMO_COMMANDS_SNAPSHOT.registry
    : (registryQuery.data ?? null);
  const history: readonly CommandExecutionRecord[] = isDemo
    ? DEMO_COMMANDS_SNAPSHOT.history
    : (historyQuery.data ?? []);
  const commands = useMemo<readonly CommandDescriptor[]>(
    () => registry?.commands ?? [],
    [registry],
  );
  const selectedCommand =
    selectedCommandId !== null
      ? (commands.find((command) => command.id === selectedCommandId) ?? null)
      : null;

  const refetchRegistry = registryQuery.refetch;
  const refetchHistory = historyQuery.refetch;

  useEffect(() => {
    if (!isDesktop || !resolvedSessionId || resolvedSessionId === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedSessionId, [
        "command-registry",
        "command-history",
      ]);
    };
  }, [isDesktop, resolvedSessionId, queryClient]);

  useEffect(() => {
    if (!isDesktop || isDemo || !resolvedSessionId || !sessionSupportsCommands) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchRegistry();
      void refetchHistory();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    isDesktop,
    isDemo,
    resolvedSessionId,
    sessionSupportsCommands,
    liveCommandRevision,
    refetchRegistry,
    refetchHistory,
  ]);

  const handleRefresh = async () => {
    if (!isDesktop || isDemo || !resolvedSessionId || refreshing) {
      return;
    }
    setRefreshing(true);
    setPageError(null);
    try {
      const [registryResult, historyResult] = await Promise.all([
        refetchRegistry(),
        refetchHistory(),
      ]);
      if (registryResult.error) {
        throw registryResult.error;
      }
      if (historyResult.error) {
        throw historyResult.error;
      }
    } catch (error) {
      const message = describeError(
        error,
        "Captured command metadata could not be refreshed from local storage.",
      );
      setPageError(message);
      pushToast({ title: "Command refresh failed", description: message, variant: "error" });
    } finally {
      setRefreshing(false);
    }
  };

  const selectCommand = (commandId: string) => {
    const command = commands.find((candidate) => candidate.id === commandId);
    setSelectedCommandId(commandId);
    if (command) {
      setParamValues(defaultParamValues(command));
    }
    setInspectorOpen(true);
    setActionError(null);
  };

  const runCommand = async (
    command: CommandDescriptor,
    values: Record<string, ParamValue> = paramValues,
  ) => {
    if (!isDesktop || isDemo || !isLive || !resolvedSessionId || executing) {
      setActionError("Command execution requires a live, commands-capable connected session.");
      return;
    }
    const validation = buildParams(command, values);
    if (!validation.ok) {
      setActionError(validation.error);
      return;
    }
    setActionError(null);
    setExecuting(true);
    setLatestResult(null);
    try {
      const result = await executeCommand({
        sessionId: resolvedSessionId,
        commandId: command.id,
        params: validation.params,
      });
      setLatestResult(result);
      if (result.status === "success") {
        pushToast({
          title: `Command completed: ${command.name}`,
          description:
            result.durationMs !== undefined ? `Finished in ${result.durationMs} ms.` : undefined,
          variant: "success",
        });
      } else if (result.status === "error") {
        pushToast({
          title: `Command failed: ${command.name}`,
          description: result.error ?? "The application rejected the command.",
          variant: "error",
        });
      } else {
        pushToast({
          title: "Command outcome unknown",
          description: result.error ?? "No automatic retry was attempted.",
          variant: "info",
        });
      }
      await Promise.all([refetchRegistry(), refetchHistory()]);
    } catch (error) {
      const message = describeError(
        error,
        "The command could not be executed. Check the connected application and local server.",
      );
      setActionError(message);
      pushToast({ title: "Command execution failed", description: message, variant: "error" });
    } finally {
      setExecuting(false);
    }
  };

  const requestExecute = (command: CommandDescriptor) => {
    const values = selectedCommandId === command.id ? paramValues : defaultParamValues(command);
    if (selectedCommandId !== command.id) {
      setParamValues(values);
    }
    setSelectedCommandId(command.id);
    setInspectorOpen(true);
    setActionError(null);
    if (!isDesktop || isDemo || !isLive || !resolvedSessionId || executing) {
      setActionError("Command execution requires a live, commands-capable connected session.");
      return;
    }
    const validation = buildParams(command, values);
    if (!validation.ok) {
      setActionError(validation.error);
      return;
    }
    if (command.destructive) {
      setPendingConfirm(command);
      return;
    }
    void runCommand(command, values);
  };

  const filteredCommands = useMemo(() => {
    const needle = appliedSearch;
    if (needle.length === 0) {
      return commands;
    }
    return commands.filter((command) =>
      `${command.name} ${command.id} ${command.description} ${command.shortcut ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [commands, appliedSearch]);

  const badge = isDemo ? (
    <DemoFixtureBadge />
  ) : isLive ? (
    <Badge tone="success" className="font-mono uppercase tracking-[0.04em]">
      Live
    </Badge>
  ) : selectedSession ? (
    <Badge tone="neutral" className="font-mono uppercase tracking-[0.04em]">
      History
    </Badge>
  ) : null;

  const renderInspector = () =>
    inspectorOpen ? (
      <ResizableInspector
        testId="command-inspector"
        title="Command detail"
        position={inspectorPosition}
        size={inspectorPosition === "right" ? inspectorWidth : inspectorHeight}
        minSize={inspectorPosition === "right" ? MIN_INSPECTOR_WIDTH : MIN_INSPECTOR_HEIGHT}
        maxSize={inspectorPosition === "right" ? MAX_INSPECTOR_WIDTH : MAX_INSPECTOR_HEIGHT}
        onSizeCommit={(size) =>
          updatePreferences(
            inspectorPosition === "right" ? { inspectorWidth: size } : { inspectorHeight: size },
          )
        }
        onPositionChange={(position) => updatePreferences({ inspectorPosition: position })}
        onClose={() => setInspectorOpen(false)}
      >
        <CommandInspector
          command={selectedCommand}
          isLive={isLive}
          isDemo={isDemo}
          isExecuting={executing}
          actionError={actionError}
          latestResult={latestResult}
          paramValues={paramValues}
          onParamChange={(name, value) => {
            setParamValues((current) => ({ ...current, [name]: value }));
            setActionError(null);
          }}
          onExecute={requestExecute}
        />
      </ResizableInspector>
    ) : null;

  const hasCapturedData = registry !== null || history.length > 0;

  let content: React.ReactNode;
  if (isDesktop && sessionsQuery.isPending && resolvedValue === null) {
    content = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading local sessions…
      </div>
    );
  } else if (isDesktop && sessionsQuery.isError && resolvedValue === null) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="Local session storage unavailable"
        description={describeError(
          sessionsQuery.error,
          "Persisted session metadata could not be read from local storage.",
        )}
        action={
          <Button variant="secondary" size="sm" onClick={() => void sessionsQuery.refetch()}>
            Retry
          </Button>
        }
      />
    );
  } else if (resolvedValue === null) {
    content = (
      <EmptyState
        icon={Zap}
        title="No connected application"
        description="Connect a development build that registers explicit commands with client.registerCommand({ id, name, description, parameters, handler }). Registered commands and their execution history appear here."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (isDesktop && !isDemo && !sessionSupportsCommands) {
    content = (
      <EmptyState
        icon={Zap}
        title="Custom commands not enabled"
        description="This session did not report the commands capability. Register at least one command with client.registerCommand(...) before connecting; only commands actually registered by the application appear."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (!isDemo && registryQuery.isPending) {
    content = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading registered commands…
      </div>
    );
  } else if (!isDemo && registryQuery.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="Command metadata unavailable"
        description={describeError(
          registryQuery.error,
          "Captured command metadata could not be read from local storage.",
        )}
        action={
          <Button variant="secondary" size="sm" onClick={() => void refetchRegistry()}>
            Retry
          </Button>
        }
      />
    );
  } else if (!hasCapturedData) {
    content = (
      <EmptyState
        icon={Terminal}
        title={
          isDemo
            ? "No registered commands"
            : isLive
              ? "Waiting for registered commands"
              : "No registered commands captured"
        }
        description={
          isDemo
            ? "The demo fixture has no registered commands."
            : isLive
              ? "The connected application reported the commands capability but has not published a command registry yet. Register commands with client.registerCommand(...) and refresh."
              : "This historical session did not capture any registered commands. Open a live session with explicit commands registered, or open the demo fixture."
        }
        action={
          !isDemo && isLive ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              <RefreshCw aria-hidden="true" className="size-3.5" />
              Refresh
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
              Open demo fixture
            </Button>
          )
        }
      />
    );
  } else {
    content = (
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as "commands" | "history")}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList
          aria-label="Custom commands views"
          className="h-9 shrink-0 border-b border-border bg-surface px-3"
        >
          <TabsTrigger value="commands" className="gap-1.5">
            <Zap aria-hidden="true" className="size-3.5" />
            Commands
            <span className="font-mono text-[10px] text-muted">{commands.length}</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5">
            <History aria-hidden="true" className="size-3.5" />
            Execution history
            <span className="font-mono text-[10px] text-muted">{history.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="commands" className="flex min-h-0 flex-1 overflow-hidden">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
              <div className="relative min-w-[180px] flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                />
                <Input
                  aria-label="Search commands"
                  placeholder="Search registered commands…"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="h-7 pl-7 text-[12px]"
                />
              </div>
              {!inspectorOpen ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setInspectorOpen(true)}
                  aria-label="Open command detail inspector"
                >
                  <PanelRight aria-hidden="true" className="size-3.5" />
                  Detail
                </Button>
              ) : null}
              <span
                className="whitespace-nowrap font-mono text-[10px] text-muted"
                aria-live="polite"
              >
                {filteredCommands.length.toLocaleString()} / {commands.length.toLocaleString()}{" "}
                commands
              </span>
            </div>

            {registry?.truncated ? (
              <div
                role="status"
                className="flex shrink-0 items-start gap-1.5 border-b border-warning/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                The registered command list exceeded the client or storage limit. Only the bounded
                registered commands are shown.
              </div>
            ) : null}

            <div
              className={cn(
                "flex min-h-0 flex-1 overflow-hidden",
                inspectorPosition === "right" ? "flex-row" : "flex-col",
              )}
            >
              <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                {filteredCommands.length === 0 ? (
                  <EmptyState
                    icon={commands.length === 0 ? Terminal : SearchX}
                    title={
                      commands.length === 0 ? "No registered commands" : "No matching commands"
                    }
                    description={
                      commands.length === 0
                        ? "The connected application has not registered any commands. Call client.registerCommand(...) in the application, then refresh."
                        : "No registered command matches the current search. Clear the search to see all commands."
                    }
                    action={
                      commands.length === 0 ? (
                        !isDemo && isLive ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleRefresh()}
                            disabled={refreshing}
                          >
                            <RefreshCw aria-hidden="true" className="size-3.5" />
                            Refresh
                          </Button>
                        ) : undefined
                      ) : (
                        <Button variant="secondary" size="sm" onClick={() => setSearchInput("")}>
                          Clear search
                        </Button>
                      )
                    }
                  />
                ) : (
                  <div data-testid="commands-list" className="overflow-auto">
                    <table className="w-full table-fixed border-collapse text-[11px]">
                      <thead className="sticky top-0 z-10 bg-surface">
                        <tr className="border-b border-border text-left font-mono text-[9px] uppercase tracking-[0.04em] text-muted">
                          <th scope="col" className="w-[34%] px-2 py-1.5 font-semibold">
                            Command
                          </th>
                          <th scope="col" className="px-2 py-1.5 font-semibold">
                            Description
                          </th>
                          <th scope="col" className="w-[58px] px-2 py-1.5 text-right font-semibold">
                            Params
                          </th>
                          <th scope="col" className="w-[92px] px-2 py-1.5 font-semibold">
                            Shortcut
                          </th>
                          <th scope="col" className="w-[88px] px-2 py-1.5 text-right font-semibold">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCommands.map((command) => {
                          const selected = command.id === selectedCommandId;
                          const canExecute = isLive && !isDemo;
                          return (
                            <tr
                              key={command.id}
                              data-command-id={command.id}
                              data-selected={selected ? "true" : undefined}
                              className={cn(
                                "border-b border-border/70 last:border-b-0",
                                selected ? "bg-surface-selected" : "hover:bg-surface-hover",
                              )}
                            >
                              <th
                                scope="row"
                                className="px-2 py-1.5 text-left align-middle font-normal"
                              >
                                <button
                                  type="button"
                                  aria-label={`Inspect command ${command.name}`}
                                  aria-pressed={selected}
                                  onClick={() => selectCommand(command.id)}
                                  className="flex w-full items-center gap-1 text-left text-[12px] font-medium text-foreground outline-none focus-visible:underline"
                                >
                                  <span className="min-w-0 truncate">{command.name}</span>
                                  {command.destructive ? (
                                    <ShieldAlert
                                      aria-label="Destructive command"
                                      className="size-3 shrink-0 text-error"
                                    />
                                  ) : null}
                                </button>
                                <div className="mt-0.5 flex items-center gap-1 truncate font-mono text-[9px] leading-3 text-muted">
                                  <span className="truncate">{command.id}</span>
                                  {command.mutating ? (
                                    <span className="shrink-0 text-warning">mutating</span>
                                  ) : null}
                                </div>
                              </th>
                              <td className="px-2 py-1.5 align-middle text-[11px] leading-4 text-secondary">
                                <span className="block truncate">{command.description}</span>
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 text-right align-middle font-mono text-[10px] text-muted">
                                {command.parameters.length}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 align-middle font-mono text-[10px] text-muted">
                                {command.shortcut ?? "—"}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 text-right align-middle">
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  disabled={!canExecute || executing}
                                  aria-label={`Execute ${command.name} from list`}
                                  onClick={() => requestExecute(command)}
                                  className={cn(
                                    "gap-1",
                                    command.destructive &&
                                      "border-error/60 text-error hover:border-error hover:bg-error/10",
                                  )}
                                >
                                  <Play aria-hidden="true" className="size-3" />
                                  Execute
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {renderInspector()}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="history" className="flex min-h-0 flex-1 overflow-hidden">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-3 py-2">
              <History aria-hidden="true" className="size-3.5 text-muted" />
              <span className="text-[11px] text-muted">
                Command execution history only — not a cross-feature view or general timeline.
              </span>
              <span className="ml-auto font-mono text-[10px] text-muted">
                {history.length.toLocaleString()} entries
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {history.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="No command executions captured"
                  description="Run an explicitly registered command from the Commands tab to record a sanitized outcome in this session's command-only history."
                />
              ) : (
                <ul aria-label="Command execution history" data-testid="command-history-list">
                  {history.map((entry) => {
                    const outputText = entry.error ?? executionResultText(entry.result ?? null);
                    return (
                      <li
                        key={`${entry.sessionId}-${entry.requestId}`}
                        data-command-id={entry.commandId}
                        className="border-b border-border/70 px-3 py-2 last:border-b-0"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Inspect command ${entry.commandName}`}
                            onClick={() => {
                              if (commands.some((command) => command.id === entry.commandId)) {
                                selectCommand(entry.commandId);
                                setActiveTab("commands");
                              }
                            }}
                            className="font-mono text-[11px] font-medium text-foreground outline-none hover:underline focus-visible:underline"
                          >
                            {entry.commandName}
                          </button>
                          <StatusBadge status={entry.status} />
                          {entry.durationMs !== undefined ? (
                            <span className="font-mono text-[10px] text-muted">
                              {entry.durationMs} ms
                            </span>
                          ) : null}
                          <span className="ml-auto font-mono text-[10px] text-muted">
                            {formatTimestampMs(entry.executedAtMs, "clock")}
                          </span>
                          <CopyButton text={outputText} label={`result for ${entry.commandName}`} />
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[9px] text-muted">
                          {entry.commandId} · {entry.requestId}
                        </div>
                        {entry.error ? (
                          <p className="mt-1 break-words font-mono text-[11px] leading-4 text-error">
                            {entry.error}
                          </p>
                        ) : (
                          <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-[3px] border border-border/70 bg-surface px-2 py-1 font-mono text-[10px] leading-4 text-secondary">
                            {outputText}
                          </pre>
                        )}
                        {entry.resultTruncated ? (
                          <p className="mt-1 text-[10px] text-warning">
                            Result truncated to the bounded command result size.
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </TabsContent>
      </Tabs>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Commands"
        badge={badge}
        subtitleMono
        description={formatHeadline(selectedSession, isDemo, isLive)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select command session"
                value={resolvedValue}
                onValueChange={(value) => {
                  setSelection(value);
                  setPageError(null);
                }}
                options={sessionOptions}
                leadingIcon={<History aria-hidden="true" className="size-3.5" />}
                className="h-[30px] w-[260px] border-border bg-surface-elevated px-2 text-[12px]"
              />
            ) : (
              <span
                aria-label="Select command session"
                className="inline-flex h-[30px] w-[260px] items-center gap-1.5 rounded-[4px] border border-border bg-surface-elevated px-2 text-[12px] text-muted opacity-70"
              >
                <History aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">No session selected</span>
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={
                resolvedValue === null ||
                isDemo ||
                !isDesktop ||
                refreshing ||
                !sessionSupportsCommands
              }
              aria-label="Refresh commands"
              onClick={() => void handleRefresh()}
              className="h-[30px] gap-1.5 px-2.5"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("size-3.5", refreshing && "motion-safe:animate-spin")}
              />
              Refresh
            </Button>
          </>
        }
      />

      {pageError ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-4 py-1.5 text-[11px] leading-4 text-error"
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{pageError}</span>
          <Button variant="ghost" size="xs" onClick={() => setPageError(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">{content}</div>

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingConfirm(null);
          }
        }}
      >
        <DialogContent closeLabel="Cancel command">
          <DialogHeader
            title="Run destructive command?"
            description={
              pendingConfirm
                ? `"${pendingConfirm.name}" is marked destructive by the connected application. This can change or clear application state.`
                : undefined
            }
          />
          <DialogBody>
            <div className="flex items-start gap-2 rounded-[4px] border border-error/40 bg-background p-3 text-[12px] leading-5 text-secondary">
              <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-error" />
              <div>
                <p className="font-medium text-foreground">
                  {pendingConfirm?.description ?? "Destructive command"}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  Nothing is sent until you confirm. ReactoCrown validates the parameters on both
                  the desktop and connected SDK, and it will not retry automatically after a
                  timeout.
                </p>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPendingConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="border-error bg-error text-primary-foreground hover:border-error hover:bg-error hover:opacity-90"
              onClick={() => {
                const command = pendingConfirm;
                setPendingConfirm(null);
                if (command) {
                  void runCommand(command);
                }
              }}
            >
              Run command
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
