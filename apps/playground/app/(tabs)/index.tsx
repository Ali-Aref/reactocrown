import axios from "axios";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StatusBar as NativeStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import type { ReactoCrownClient, ReactoCrownStatus } from "@reactocrown/react-native";
import {
  DEFAULT_SERVER_URL,
  PLAYGROUND_APP_NAME,
  PLAYGROUND_APP_VERSION,
  configureClient,
  getDeviceInfo,
  isDevelopmentBuild,
  isEntryGuarded,
  type PlaygroundDeviceProfile,
} from "../../src/crown";
import {
  burstCartSequence,
  createPlaygroundStateExtension,
  useCartStore,
  useProfileStore,
} from "../../src/stores";
import {
  createPlaygroundQueryExtension,
  disposePlaygroundQueryObservers,
  resetPlaygroundQueries,
  runFailedMutation,
  runFailedQuery,
  runInactiveQuery,
  runSlowQuery,
  runStaleQuery,
  runSuccessfulMutation,
  runSuccessfulQuery,
} from "../../src/queries";
import {
  addPlaygroundStorageExtraKey,
  createPlaygroundStorageExtension,
  rotatePlaygroundStorageSecrets,
  seedPlaygroundStorage,
  updatePlaygroundStorageValues,
} from "../../src/storage";
import { usePlaygroundNavigation, type PlaygroundNavigationSource } from "../../src/navigation";
import { registerPlaygroundCommands } from "../../src/commands";
import { C as THEME_C } from "../../src/theme";

const C = THEME_C;

function statusTone(state: ReactoCrownStatus["state"] | "disabled"): {
  label: string;
  color: string;
  background: string;
} {
  switch (state) {
    case "connected":
      return { label: "Connected", color: C.primary, background: C.primaryMuted };
    case "connecting":
    case "authenticating":
      return {
        label: state === "connecting" ? "Connecting" : "Authenticating",
        color: C.warning,
        background: "#2A2415",
      };
    case "reconnecting":
      return { label: "Reconnecting", color: C.warning, background: "#2A2415" };
    case "rejected":
    case "error":
      return {
        label: state === "rejected" ? "Rejected" : "Error",
        color: C.error,
        background: "#2B181B",
      };
    case "disconnected":
      return { label: "Disconnected", color: C.secondary, background: C.elevated };
    case "disabled":
      return { label: "Disabled", color: C.muted, background: C.elevated };
    default:
      return { label: "Idle", color: C.muted, background: C.elevated };
  }
}

function Badge({ label, color, background }: { label: string; color: string; background: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: background, borderColor: color }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue} selectable>
        {value}
      </Text>
    </View>
  );
}

function ReleaseDisabledScreen() {
  return (
    <View style={[styles.root, styles.centered]}>
      <StatusBar style="light" />
      <Text style={styles.brand}>ReactoCrown Playground</Text>
      <View style={styles.card}>
        <Badge label="DISABLED" color={C.muted} background={C.elevated} />
        <Text style={styles.cardTitle}>Capture is disabled in release builds</Text>
        <Text style={styles.bodyText}>
          ReactoCrown is development-only. This build does not open WebSocket connections, queue
          events or register instrumentation.
        </Text>
      </View>
    </View>
  );
}

export default function SetupScreen() {
  const devBuild = isDevelopmentBuild();
  const router = useRouter();
  const { rotateExtension } = usePlaygroundNavigation();
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [status, setStatus] = useState<ReactoCrownStatus | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [burst, setBurst] = useState<{ active: boolean; sent: number; total: number } | null>(null);
  const [captureBodies, setCaptureBodies] = useState(true);
  const [storageMutations, setStorageMutations] = useState(false);
  const [queryActions, setQueryActions] = useState(false);
  const [navigationSource, setNavigationSource] =
    useState<PlaygroundNavigationSource>("expo-router");
  const [deviceProfile, setDeviceProfile] = useState<PlaygroundDeviceProfile>("a");
  const [fixtureUrl, setFixtureUrl] = useState("http://127.0.0.1:7070");
  const [networkMessage, setNetworkMessage] = useState<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const [stateMessage, setStateMessage] = useState<string | null>(null);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  const [queryMessage, setQueryMessage] = useState<string | null>(null);
  const [configured, setConfigured] = useState(false);
  const clientRef = useRef<ReactoCrownClient | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const stateTeardownRef = useRef<(() => void) | null>(null);
  const storageTeardownRef = useRef<(() => void) | null>(null);
  const queryTeardownRef = useRef<(() => void) | null>(null);
  const navigationTeardownRef = useRef<(() => void) | null>(null);
  const commandsTeardownRef = useRef<(() => void) | null>(null);
  const burstCancelRef = useRef(false);
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const labSequenceRef = useRef(0);

  const guarded = isEntryGuarded();

  useEffect(() => {
    return () => {
      burstCancelRef.current = true;
      if (burstTimerRef.current) {
        clearTimeout(burstTimerRef.current);
        burstTimerRef.current = null;
      }
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      try {
        stateTeardownRef.current?.();
      } catch {
        // Extension teardown already isolates failures; keep unmount safe.
      }
      stateTeardownRef.current = null;
      try {
        storageTeardownRef.current?.();
      } catch {
        // Extension teardown already isolates failures; keep unmount safe.
      }
      storageTeardownRef.current = null;
      try {
        queryTeardownRef.current?.();
      } catch {
        // Extension teardown already isolates failures; keep unmount safe.
      }
      queryTeardownRef.current = null;
      try {
        navigationTeardownRef.current?.();
      } catch {
        // Extension teardown already isolates failures; keep unmount safe.
      }
      navigationTeardownRef.current = null;
      try {
        commandsTeardownRef.current?.();
      } catch {
        // Command unregister teardown is isolated.
      }
      commandsTeardownRef.current = null;
      disposePlaygroundQueryObservers();
      resetPlaygroundQueries();
      clientRef.current?.disconnect();
      clientRef.current = null;
      try {
        socketRef.current?.close(1000, "Playground unmounted");
      } catch {
        // Ignore close failures during cleanup.
      }
      socketRef.current = null;
    };
  }, []);

  if (!devBuild) {
    return <ReleaseDisabledScreen />;
  }

  const deviceInfo = getDeviceInfo();
  const state = status?.state ?? "idle";
  const tone = statusTone(state);
  const isConnected = state === "connected";
  const isBusy = state === "connecting" || state === "authenticating" || state === "reconnecting";

  const handleConnect = async () => {
    setLocalError(null);
    const trimmedToken = token.trim();
    if (trimmedToken.length === 0) {
      setLocalError("Paste the development pairing credential from ReactoCrown first.");
      return;
    }
    try {
      await seedPlaygroundStorage();
    } catch (error) {
      setLocalError(
        error instanceof Error
          ? `Synthetic storage could not be initialized: ${error.message}`
          : "Synthetic storage could not be initialized.",
      );
      return;
    }
    try {
      try {
        stateTeardownRef.current?.();
      } catch {
        // Isolated teardown of the previous client's extension.
      }
      stateTeardownRef.current = null;
      try {
        storageTeardownRef.current?.();
      } catch {
        // Isolated teardown of the previous client's extension.
      }
      storageTeardownRef.current = null;
      try {
        queryTeardownRef.current?.();
      } catch {
        // Isolated teardown of the previous client's extension.
      }
      queryTeardownRef.current = null;
      try {
        navigationTeardownRef.current?.();
      } catch {
        // Isolated teardown of the previous client's extension.
      }
      navigationTeardownRef.current = null;
      try {
        commandsTeardownRef.current?.();
      } catch {
        // Isolated teardown of the previous client's registered commands.
      }
      commandsTeardownRef.current = null;
      const client = configureClient({
        url: serverUrl,
        token: trimmedToken,
        captureNetworkBodies: captureBodies,
        deviceProfile,
      });
      // Register the first-party Zustand state, storage and TanStack Query
      // extensions before connecting so the handshake advertises their capabilities.
      stateTeardownRef.current = client.use(createPlaygroundStateExtension());
      storageTeardownRef.current = client.use(
        createPlaygroundStorageExtension({ mutationsEnabled: storageMutations }),
      );
      queryTeardownRef.current = client.use(
        createPlaygroundQueryExtension({ actionsEnabled: queryActions }),
      );
      const navigationExtension = rotateExtension(navigationSource);
      navigationTeardownRef.current = client.use(navigationExtension);
      commandsTeardownRef.current = registerPlaygroundCommands(client);
      unsubscribeRef.current?.();
      clientRef.current = client;
      setConfigured(true);
      setStatus(client.status);
      unsubscribeRef.current = client.subscribe((next) => setStatus(next));
      void client.connect().catch(() => {
        setStatus(client.status);
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Could not create the SDK client.");
    }
  };

  const handleDisconnect = () => {
    const client = clientRef.current;
    if (!client) {
      return;
    }
    burstCancelRef.current = true;
    if (burstTimerRef.current) {
      clearTimeout(burstTimerRef.current);
      burstTimerRef.current = null;
    }
    setBurst(null);
    client.disconnect();
    setStatus(client.status);
  };

  const handleSampleLog = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    const next = sentCount + 1;
    client.info("Sample log from ReactoCrown Playground", {
      sequence: next,
      screen: "connection-setup",
      device: deviceInfo.deviceName,
      platform: deviceInfo.platform,
      note: "Synthetic development log",
    });
    void client.flush();
    setSentCount(next);
  };

  const sendLevel = (level: "trace" | "debug" | "info" | "warning" | "error") => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    const next = sentCount + 1;
    client.log(level, `Synthetic ${level} log for the Logs inspector`, {
      sequence: next,
      level,
      screen: "log-lab",
      synthetic: true,
    });
    void client.flush();
    setSentCount(next);
  };

  const sendNestedCircular = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    const circular: Record<string, unknown> = {
      label: "Synthetic nested object",
      nested: {
        items: [1, "two", { deep: true }],
        tags: ["demo", "fixture", "synthetic"],
      },
      password: "synthetic-password-value",
      customerEmail: "synthetic@example.invalid",
      demoSecret: "synthetic-secret-value",
    };
    circular.self = circular;
    labSequenceRef.current += 1;
    client.info("Nested and circular synthetic object", circular, {
      sequence: labSequenceRef.current,
      note: "Synthetic sensitive keys in captured log",
    });
    void client.flush();
  };

  const sendErrorWithStack = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    const syntheticError = new Error("Synthetic checkout failure with captured stack");
    labSequenceRef.current += 1;
    client.error("Checkout preview failed (synthetic)", syntheticError, {
      sequence: labSequenceRef.current,
      orderId: "demo-order-42",
      paymentToken: "synthetic-payment-token",
    });
    void client.flush();
  };

  const sendLongMessage = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    const longText = Array.from(
      { length: 18 },
      (_, index) =>
        `segment-${index + 1}: synthetic long message for word-wrap and detail inspection`,
    ).join(" · ");
    labSequenceRef.current += 1;
    client.warn(`Long synthetic message — ${longText}`, {
      sequence: labSequenceRef.current,
      characters: longText.length,
    });
    setSentCount((count) => count + 1);
    void client.flush();
  };

  const sendConsoleLog = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    labSequenceRef.current += 1;
    console.info("Console-intercepted synthetic log", {
      sequence: labSequenceRef.current,
      source: "console.info",
      password: "synthetic-console-secret",
    });
    void client.flush();
  };

  const handleBurst = (total: number) => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected" || burst?.active) {
      return;
    }
    burstCancelRef.current = false;
    let sent = 0;
    const chunkSize = 250;
    setBurst({ active: true, sent: 0, total });
    const pump = () => {
      const activeClient = clientRef.current;
      if (burstCancelRef.current || !activeClient || activeClient.status.state !== "connected") {
        setBurst(null);
        return;
      }
      const end = Math.min(total, sent + chunkSize);
      for (; sent < end; sent += 1) {
        const index = sent;
        const level =
          index % 50 === 0
            ? "error"
            : index % 10 === 0
              ? "warning"
              : index % 3 === 0
                ? "debug"
                : "info";
        activeClient.logEntry({
          level,
          message: `Synthetic burst log #${index + 1} of ${total}`,
          source: `burst/${level}`,
          args: [{ index, total, level, synthetic: true }],
        });
      }
      setBurst({ active: sent < total, sent, total });
      if (sent < total) {
        burstTimerRef.current = setTimeout(pump, 25);
      } else {
        burstTimerRef.current = null;
        void activeClient.flush();
      }
    };
    pump();
  };

  const cancelBurst = () => {
    burstCancelRef.current = true;
    if (burstTimerRef.current) {
      clearTimeout(burstTimerRef.current);
      burstTimerRef.current = null;
    }
    setBurst(null);
  };

  const mutatePlaygroundState = (mutate: () => void, detail: string) => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    mutate();
    setStateMessage(detail);
    void client.flush();
  };

  const reportNetwork = (label: string, detail: string) => {
    setNetworkMessage(`${label} · ${detail}`);
  };

  const runFetch = async (
    label: string,
    path: string,
    init?: RequestInit,
    options?: { abortAfterMs?: number },
  ) => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (options?.abortAfterMs) {
      timer = setTimeout(() => controller.abort(), options.abortAfterMs);
    }
    setNetworkMessage(`${label} · sending…`);
    try {
      const response = await fetch(`${fixtureUrl.trim()}${path}`, {
        ...init,
        signal: controller.signal,
      });
      const text = await response.text();
      reportNetwork(
        label,
        `${response.status} ${response.statusText} · ${text.length} response bytes`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      reportNetwork(label, `app rejected: ${message}`);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  };

  const runXhr = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    setNetworkMessage("XHR 200 · sending…");
    const xhr = new XMLHttpRequest();
    xhr.open("GET", `${fixtureUrl.trim()}/v1/tasks?limit=2&token=synthetic-xhr-query-token`, true);
    xhr.setRequestHeader("Authorization", "Bearer synthetic-xhr-auth-token");
    xhr.onload = () => {
      reportNetwork(
        "XHR 200",
        `${xhr.status} ${xhr.statusText} · ${xhr.responseText.length} response bytes`,
      );
    };
    xhr.onerror = () => reportNetwork("XHR 200", "app observed a network error");
    xhr.send();
  };

  const runAxios = async () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    setNetworkMessage("Axios 200 · sending…");
    try {
      const response = await axios.get(
        `${fixtureUrl.trim()}/v1/tasks?limit=2&token=synthetic-axios-query-token`,
        {
          headers: { Authorization: "Bearer synthetic-axios-auth-token" },
        },
      );
      const count = Array.isArray(response.data?.tasks) ? response.data.tasks.length : 0;
      reportNetwork("Axios 200", `${response.status} · ${count} synthetic tasks received`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      reportNetwork("Axios 200", `app rejected: ${message}`);
    }
  };

  const runWebSocketOpen = () => {
    const client = clientRef.current;
    if (!client || client.status.state !== "connected") {
      return;
    }
    if (socketRef.current) {
      reportNetwork("WebSocket open", "a fixture connection is already active");
      return;
    }
    setNetworkMessage("WebSocket · connecting…");
    const wsBase = fixtureUrl.trim().replace(/^http/i, "ws").replace(/\/+$/, "");
    try {
      const socket = new WebSocket(`${wsBase}/v1/ws?token=synthetic-ws-query-token`, [
        "synthetic-fixture",
      ]);
      socketRef.current = socket;
      socket.addEventListener("open", () => {
        reportNetwork("WebSocket open", "connected to /v1/ws");
      });
      socket.addEventListener("message", (event) => {
        const preview = typeof event.data === "string" ? event.data.slice(0, 120) : "binary frame";
        reportNetwork("WebSocket message", preview);
      });
      socket.addEventListener("error", () => {
        reportNetwork("WebSocket error", "app observed a socket error");
      });
      socket.addEventListener("close", (event) => {
        if (socketRef.current === socket) {
          socketRef.current = null;
        }
        reportNetwork(
          "WebSocket closed",
          `code ${event.code}${event.wasClean ? " clean" : " abnormal"}`,
        );
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      reportNetwork("WebSocket error", message);
    }
  };

  const runWebSocketClose = () => {
    const socket = socketRef.current;
    if (!socket) {
      reportNetwork("WebSocket close", "no active fixture connection");
      return;
    }
    setNetworkMessage("WebSocket · closing…");
    socket.close(1000, "Playground complete");
  };

  const runStorageLabAction = async (action: () => Promise<unknown> | unknown, detail: string) => {
    try {
      await action();
      setStorageMessage(detail);
    } catch (error) {
      setStorageMessage(
        error instanceof Error ? error.message : "Synthetic storage action failed.",
      );
    }
  };

  const runQueryLabAction = async (action: () => Promise<string> | string) => {
    try {
      setQueryMessage(await action());
    } catch (error) {
      setQueryMessage(error instanceof Error ? error.message : "Synthetic query action failed.");
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <Text style={styles.brand}>ReactoCrown Playground</Text>
            <Badge label="DEV BUILD" color={C.primary} background={C.primaryMuted} />
          </View>
          <Text style={styles.subtitle}>
            Test app for the ReactoCrown SDK · v{PLAYGROUND_APP_VERSION} · no account, no cloud
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>SDK connection</Text>
            <Badge
              label={tone.label.toUpperCase()}
              color={tone.color}
              background={tone.background}
            />
          </View>
          <Text style={styles.helperText}>
            {guarded
              ? "Entry guard active (__DEV__). The SDK also checks __DEV__ internally."
              : "Entry guard pending; keep this app in a development build."}
          </Text>

          <Text style={styles.fieldLabel}>Server URL (loopback only)</Text>
          <TextInput
            testID="server-url-input"
            value={serverUrl}
            onChangeText={setServerUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="ws://127.0.0.1:9090"
            placeholderTextColor={C.muted}
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Development pairing credential</Text>
          <View style={styles.tokenRow}>
            <TextInput
              testID="token-input"
              value={token}
              onChangeText={setToken}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showToken}
              placeholder="Paste the credential from ReactoCrown"
              placeholderTextColor={C.muted}
              style={[styles.input, styles.tokenInput]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showToken ? "Hide credential" : "Show credential"}
              onPress={() => setShowToken((value) => !value)}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>{showToken ? "Hide" : "Show"}</Text>
            </Pressable>
          </View>
          <Text style={styles.helperText}>
            Kept in memory for this session only. Never placed in the URL, logs or exports.
          </Text>

          <Pressable
            testID="network-body-capture-toggle"
            accessibilityRole="switch"
            accessibilityState={{ checked: captureBodies }}
            accessibilityLabel="Capture request and response bodies"
            onPress={() => setCaptureBodies((value) => !value)}
            style={({ pressed }) => [
              styles.toggleRow,
              captureBodies && styles.toggleRowActive,
              pressed && styles.pressedButton,
            ]}
          >
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Capture request / response bodies</Text>
              <Text style={styles.helperText}>
                On by default. Request and response bodies are captured and bounded by the capture
                limits.
              </Text>
            </View>
            <Badge
              label={captureBodies ? "BODIES ON" : "METADATA ONLY"}
              color={captureBodies ? C.info : C.muted}
              background={captureBodies ? "#17263A" : C.elevated}
            />
          </Pressable>

          <View style={styles.profileBlock}>
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Device instance profile</Text>
              <Text style={styles.helperText}>
                Two stable synthetic identities for multi-device testing. Applies on the next
                Connect; run a second device/build or the synthetic client tool for concurrent
                clients.
              </Text>
            </View>
            <View style={styles.buttonRow}>
              {(["a", "b"] as const).map((profile) => {
                const selected = deviceProfile === profile;
                const label = profile === "b" ? "Instance B" : "Instance A";
                return (
                  <Pressable
                    key={profile}
                    testID={`device-profile-${profile}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Use device ${label}`}
                    accessibilityState={{ selected }}
                    onPress={() => setDeviceProfile(profile)}
                    disabled={isConnected || isBusy}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      styles.flexButton,
                      selected && styles.profileSelected,
                      (isConnected || isBusy) && styles.disabledButton,
                      pressed && styles.pressedButton,
                    ]}
                  >
                    <Text
                      style={[styles.secondaryButtonText, selected && styles.profileSelectedText]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.helperText}>
              Identity: playground-instance-{deviceProfile} · device name includes (Instance{" "}
              {deviceProfile.toUpperCase()})
            </Text>
          </View>

          {localError ? (
            <Text testID="local-error" style={styles.errorText}>
              {localError}
            </Text>
          ) : null}

          <View style={styles.buttonRow}>
            <Pressable
              testID="connect-button"
              accessibilityRole="button"
              onPress={() => void handleConnect()}
              disabled={isConnected || isBusy}
              style={({ pressed }) => [
                styles.primaryButton,
                (isConnected || isBusy) && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.primaryButtonText}>{isBusy ? "Connecting…" : "Connect"}</Text>
            </Pressable>
            <Pressable
              testID="disconnect-button"
              accessibilityRole="button"
              onPress={handleDisconnect}
              disabled={!configured || state === "disconnected" || state === "idle"}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.flexButton,
                (!configured || state === "disconnected" || state === "idle") &&
                  styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Disconnect</Text>
            </Pressable>
          </View>

          {status?.lastError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>
                {status.lastRejectionCode ? `Rejected (${status.lastRejectionCode}): ` : ""}
                {status.lastError}
              </Text>
              {state === "reconnecting" && status.reconnectDelayMs !== null ? (
                <Text style={styles.helperText}>
                  Attempt {status.attempt} of {status.maxAttempts} · retrying in{" "}
                  {status.reconnectDelayMs} ms
                </Text>
              ) : null}
            </View>
          ) : null}

          <View style={styles.statusGrid}>
            <Row label="Session" value={status?.sessionId ?? "Not connected"} />
            <Row
              label="Server"
              value={
                status?.server
                  ? `${status.server.name} ${status.server.version} · v1 · heartbeat ${status.server.heartbeatIntervalMs} ms`
                  : "Not negotiated"
              }
            />
            <Row
              label="Queue"
              value={`${status?.queueSize ?? 0} events · ${status?.droppedEvents ?? 0} dropped`}
            />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Sample events</Text>
            {sentCount > 0 ? (
              <Badge label={`${sentCount} SENT`} color={C.info} background="#17263A" />
            ) : null}
          </View>
          <Text style={styles.bodyText}>
            Press the button to send an explicit info log with synthetic structured data. The sample
            event shows up in ReactoCrown with this device's identity.
          </Text>
          <Pressable
            testID="sample-log-button"
            accessibilityRole="button"
            onPress={handleSampleLog}
            disabled={!isConnected}
            style={({ pressed }) => [
              styles.primaryButton,
              styles.fullWidthButton,
              !isConnected && styles.disabledButton,
              pressed && styles.pressedButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>Send sample log</Text>
          </Pressable>
          {!isConnected ? (
            <Text style={styles.helperText}>
              Connect to the local ReactoCrown server to send logs.
            </Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Log lab · Sprint 03</Text>
            <Badge label="SYNTHETIC" color={C.info} background="#17263A" />
          </View>
          <Text style={styles.bodyText}>
            Send every log level, nested/circular values, an error stack, a long message, a
            synthetic secret sample and console interception. All values are synthetic.
          </Text>
          <View style={styles.buttonGrid}>
            {(["trace", "debug", "info", "warning", "error"] as const).map((level) => (
              <Pressable
                key={level}
                testID={`level-${level}-button`}
                accessibilityRole="button"
                onPress={() => sendLevel(level)}
                disabled={!isConnected}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  styles.smallLabButton,
                  !isConnected && styles.disabledButton,
                  pressed && styles.pressedButton,
                ]}
              >
                <Text style={styles.secondaryButtonText}>{level}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.buttonGrid}>
            <Pressable
              testID="nested-circular-button"
              accessibilityRole="button"
              onPress={sendNestedCircular}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Nested + circular</Text>
            </Pressable>
            <Pressable
              testID="error-stack-button"
              accessibilityRole="button"
              onPress={sendErrorWithStack}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Error + stack</Text>
            </Pressable>
            <Pressable
              testID="long-message-button"
              accessibilityRole="button"
              onPress={sendLongMessage}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Long message</Text>
            </Pressable>
            <Pressable
              testID="console-info-button"
              accessibilityRole="button"
              onPress={sendConsoleLog}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>console.info()</Text>
            </Pressable>
          </View>
          <Text style={styles.helperText}>
            console.info is captured by the opt-in reversible hook. Disconnect restores the original
            console methods.
          </Text>
          <View style={styles.buttonGrid}>
            <Pressable
              testID="burst-1000-button"
              accessibilityRole="button"
              onPress={() => handleBurst(1000)}
              disabled={!isConnected || Boolean(burst?.active)}
              style={({ pressed }) => [
                styles.secondaryButton,
                (!isConnected || Boolean(burst?.active)) && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Send 1,000 logs</Text>
            </Pressable>
            <Pressable
              testID="burst-10000-button"
              accessibilityRole="button"
              onPress={() => handleBurst(10_000)}
              disabled={!isConnected || Boolean(burst?.active)}
              style={({ pressed }) => [
                styles.secondaryButton,
                (!isConnected || Boolean(burst?.active)) && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Send 10,000 logs</Text>
            </Pressable>
            {burst?.active ? (
              <Pressable
                testID="burst-cancel-button"
                accessibilityRole="button"
                onPress={cancelBurst}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressedButton]}
              >
                <Text style={styles.secondaryButtonText}>Cancel burst</Text>
              </Pressable>
            ) : null}
          </View>
          {burst ? (
            <Text testID="burst-status" style={styles.helperText}>
              {burst.active
                ? `Burst queued ${burst.sent.toLocaleString()} / ${burst.total.toLocaleString()} synthetic logs…`
                : `Burst finished: ${burst.total.toLocaleString()} synthetic logs queued (watch ReactoCrown Logs).`}
            </Text>
          ) : (
            <Text style={styles.helperText}>
              Controlled burst: 10,000 synthetic logs for high-volume Logs testing. The SDK queue is
              bounded to 20,000 events / 16 MB for this test.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>State lab · Sprint 06</Text>
            <Badge label="ZUSTAND" color={C.primary} background={C.primaryMuted} />
          </View>
          <Text style={styles.bodyText}>
            Two real Zustand stores register through{" "}
            <Text style={styles.inlineCode}>@reactocrown/zustand</Text> when the client is created.
            Cart Store is read-only by default. Profile Store explicitly allows edits only to{" "}
            <Text style={styles.inlineCode}>profile.displayName</Text>. Fake password, session and
            token fields are captured with the rest of the state.
          </Text>
          <View style={styles.buttonGrid}>
            <Pressable
              testID="state-cart-item-button"
              accessibilityRole="button"
              onPress={() =>
                mutatePlaygroundState(
                  () => useCartStore.getState().incrementFirstItem(),
                  "Cart Store · increment nested item quantity and total",
                )
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Update nested item</Text>
            </Pressable>
            <Pressable
              testID="state-cart-step-button"
              accessibilityRole="button"
              onPress={() =>
                mutatePlaygroundState(
                  () => useCartStore.getState().cycleStep(),
                  "Cart Store · cycle checkout step",
                )
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Cycle step</Text>
            </Pressable>
            <Pressable
              testID="state-sequence-button"
              accessibilityRole="button"
              onPress={() =>
                mutatePlaygroundState(
                  () => burstCartSequence(25),
                  "Cart Store · 25 rapid synchronous updates coalesced into one revision",
                )
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Burst 25 updates</Text>
            </Pressable>
            <Pressable
              testID="state-sensitive-button"
              accessibilityRole="button"
              onPress={() =>
                mutatePlaygroundState(() => {
                  useCartStore.getState().rotateSensitive();
                  useProfileStore.getState().rotateToken();
                }, "Rotated fake sensitive fields")
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Rotate fake secrets</Text>
            </Pressable>
            <Pressable
              testID="state-profile-name-button"
              accessibilityRole="button"
              onPress={() =>
                mutatePlaygroundState(
                  () => useProfileStore.getState().rotateDisplayName(),
                  "Profile Store · update profile.displayName",
                )
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Update profile name</Text>
            </Pressable>
            <Pressable
              testID="state-profile-flag-button"
              accessibilityRole="button"
              onPress={() =>
                mutatePlaygroundState(
                  () => useProfileStore.getState().toggleExperimentalSync(),
                  "Profile Store · toggle flags.experimentalSync",
                )
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Toggle flag</Text>
            </Pressable>
          </View>
          {stateMessage ? (
            <Text testID="state-status" style={styles.helperText}>
              {stateMessage}
            </Text>
          ) : (
            <Text style={styles.helperText}>
              Open State in ReactoCrown to inspect structured values, changed paths and
              previous/current diffs. Enable edits only on Profile Store&apos;s allowlisted path and
              confirm the dialog; blank or blocked values fail safely.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Storage lab · Sprint 07</Text>
            <Badge label="MMKV + ASYNC" color={C.primary} background={C.primaryMuted} />
          </View>
          <Text style={styles.bodyText}>
            Registers one real MMKV instance and the default AsyncStorage through{" "}
            <Text style={styles.inlineCode}>@reactocrown/mmkv</Text> and{" "}
            <Text style={styles.inlineCode}>@reactocrown/async-storage</Text>. Only synthetic keys
            are used; synthetic keys are captured and values are fetched lazily page by page.
          </Text>
          <Pressable
            testID="storage-mutations-toggle"
            accessibilityRole="switch"
            accessibilityState={{ checked: storageMutations }}
            accessibilityLabel="Enable allowlisted storage mutations for the playground MMKV test instance"
            onPress={() => setStorageMutations((value) => !value)}
            disabled={isConnected || isBusy}
            style={({ pressed }) => [
              styles.toggleRow,
              storageMutations && styles.toggleRowActive,
              (isConnected || isBusy) && styles.disabledButton,
              pressed && styles.pressedButton,
            ]}
          >
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Enable test storage mutations (next connect)</Text>
              <Text style={styles.helperText}>
                Off by default. When enabled, only the allowlisted MMKV playground keys can be
                added, edited or deleted; clear requires confirmation in ReactoCrown. AsyncStorage
                stays read-only.
              </Text>
            </View>
            <Badge
              label={storageMutations ? "TEST MUTATIONS ON" : "MUTATIONS OFF"}
              color={storageMutations ? C.warning : C.muted}
              background={storageMutations ? "#2A2415" : C.elevated}
            />
          </Pressable>
          <View style={styles.buttonGrid}>
            <Pressable
              testID="storage-populate-button"
              accessibilityRole="button"
              onPress={() =>
                void runStorageLabAction(
                  () => seedPlaygroundStorage({ force: true }),
                  "Synthetic MMKV and AsyncStorage keys populated/refreshed",
                )
              }
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Populate storage</Text>
            </Pressable>
            <Pressable
              testID="storage-update-button"
              accessibilityRole="button"
              onPress={() =>
                void runStorageLabAction(
                  () => updatePlaygroundStorageValues(),
                  "Updated synthetic MMKV and AsyncStorage values from the app",
                )
              }
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Update app values</Text>
            </Pressable>
            <Pressable
              testID="storage-secrets-button"
              accessibilityRole="button"
              onPress={() =>
                void runStorageLabAction(
                  () => rotatePlaygroundStorageSecrets(),
                  "Rotated fake secrets",
                )
              }
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Rotate fake secrets</Text>
            </Pressable>
            <Pressable
              testID="storage-extra-button"
              accessibilityRole="button"
              onPress={() =>
                runStorageLabAction(
                  () => addPlaygroundStorageExtraKey(),
                  "Added synthetic allowlisted playground.extra key",
                )
              }
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Add extra key</Text>
            </Pressable>
          </View>
          {storageMessage ? (
            <Text testID="storage-status" style={styles.helperText}>
              {storageMessage}
            </Text>
          ) : (
            <Text style={styles.helperText}>
              Open Storage in ReactoCrown to inspect Playground MMKV and AsyncStorage (default),
              search keys, page through results and open values lazily. Large values and buffers
              show explicit truncation/type notes.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Query lab · Sprint 08</Text>
            <Badge label="TANSTACK QUERY" color={C.info} background="#17263A" />
          </View>
          <Text style={styles.bodyText}>
            Registers the real QueryClient through{" "}
            <Text style={styles.inlineCode}>@reactocrown/react-query</Text>. Queries and mutations
            run against the local fixture API; cached data, errors and variables are fetched lazily
            and bounded before leaving the app.
          </Text>
          <Pressable
            testID="query-actions-toggle"
            accessibilityRole="switch"
            accessibilityState={{ checked: queryActions }}
            accessibilityLabel="Enable allowlisted query cache actions for the playground QueryClient"
            onPress={() => setQueryActions((value) => !value)}
            disabled={isConnected || isBusy}
            style={({ pressed }) => [
              styles.toggleRow,
              queryActions && styles.toggleRowActive,
              (isConnected || isBusy) && styles.disabledButton,
              pressed && styles.pressedButton,
            ]}
          >
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Enable test query cache actions (next connect)</Text>
              <Text style={styles.helperText}>
                Off by default. When enabled, ReactoCrown can run confirmed refetch, invalidate,
                reset or remove actions against only the attached QueryClient. Mutations are never
                replayed.
              </Text>
            </View>
            <Badge
              label={queryActions ? "TEST ACTIONS ON" : "ACTIONS OFF"}
              color={queryActions ? C.warning : C.muted}
              background={queryActions ? "#2A2415" : C.elevated}
            />
          </Pressable>
          <View style={styles.buttonGrid}>
            <Pressable
              testID="query-successful-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runSuccessfulQuery(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Successful query</Text>
            </Pressable>
            <Pressable
              testID="query-slow-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runSlowQuery(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Slow query</Text>
            </Pressable>
            <Pressable
              testID="query-failed-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runFailedQuery(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Failed query</Text>
            </Pressable>
            <Pressable
              testID="query-stale-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runStaleQuery(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Stale query</Text>
            </Pressable>
            <Pressable
              testID="query-inactive-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runInactiveQuery(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Inactive query</Text>
            </Pressable>
            <Pressable
              testID="query-mutation-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runSuccessfulMutation(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Create mutation</Text>
            </Pressable>
            <Pressable
              testID="query-failing-mutation-button"
              accessibilityRole="button"
              onPress={() => void runQueryLabAction(() => runFailedMutation(fixtureUrl))}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Failed mutation</Text>
            </Pressable>
          </View>
          {queryMessage ? (
            <Text testID="query-status" style={styles.helperText}>
              {queryMessage}
            </Text>
          ) : (
            <Text style={styles.helperText}>
              Runs against the fixture API URL below. Open Queries in ReactoCrown to inspect cached
              data, errors and configuration lazily.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Network lab · Sprint 04</Text>
            <Badge label="SYNTHETIC" color={C.info} background="#17263A" />
          </View>
          <Text style={styles.bodyText}>
            Real fetch, XMLHttpRequest, Axios and WebSocket connections to the local fixture API.
            Run <Text style={styles.inlineCode}>pnpm dev:fixtures</Text> and forward port 7070 when
            testing over USB. Bodies appear in Requests only when the bodies toggle was enabled
            before connecting. WebSocket lifecycle rows appear after opening and closing a socket.
          </Text>
          <Text style={styles.fieldLabel}>Fixture API URL (loopback host)</Text>
          <TextInput
            testID="fixture-url-input"
            value={fixtureUrl}
            onChangeText={setFixtureUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="http://127.0.0.1:7070"
            placeholderTextColor={C.muted}
            style={styles.input}
          />
          <View style={styles.buttonGrid}>
            <Pressable
              testID="network-fetch-200-button"
              accessibilityRole="button"
              onPress={() => void runFetch("GET 200", "/v1/tasks?limit=3")}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>GET 200</Text>
            </Pressable>
            <Pressable
              testID="network-post-201-button"
              accessibilityRole="button"
              onPress={() =>
                void runFetch("POST 201", "/v1/tasks", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    title: "Synthetic task from playground",
                    password: "synthetic-body-password",
                    pin: "4821",
                  }),
                })
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>POST 201</Text>
            </Pressable>
            <Pressable
              testID="network-404-button"
              accessibilityRole="button"
              onPress={() => void runFetch("404 missing", "/v1/missing")}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>404</Text>
            </Pressable>
            <Pressable
              testID="network-500-button"
              accessibilityRole="button"
              onPress={() => void runFetch("500 error", "/v1/error")}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>500</Text>
            </Pressable>
            <Pressable
              testID="network-slow-button"
              accessibilityRole="button"
              onPress={() => void runFetch("Delayed 1.2 s", "/v1/slow?ms=1200")}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Delayed</Text>
            </Pressable>
            <Pressable
              testID="network-cancel-button"
              accessibilityRole="button"
              onPress={() =>
                void runFetch("Cancel via AbortController", "/v1/timeout?ms=10000", undefined, {
                  abortAfterMs: 600,
                })
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Cancel / timeout</Text>
            </Pressable>
            <Pressable
              testID="network-large-button"
              accessibilityRole="button"
              onPress={() => void runFetch("Large 600 KB response", "/v1/large?kb=600")}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Large response</Text>
            </Pressable>
            <Pressable
              testID="network-stream-button"
              accessibilityRole="button"
              onPress={() => void runFetch("Streaming response", "/v1/stream")}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Streaming</Text>
            </Pressable>
            <Pressable
              testID="network-sensitive-button"
              accessibilityRole="button"
              onPress={() =>
                void runFetch(
                  "Sensitive synthetic headers + body",
                  "/v1/tasks?token=synthetic-query-secret&api_key=synthetic-query-key",
                  {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: "Bearer synthetic-authorization-secret",
                      Cookie: "session=synthetic-cookie-secret",
                      "X-Api-Key": "synthetic-header-api-key",
                    },
                    body: JSON.stringify({
                      title: "Sensitive synthetic request",
                      password: "synthetic-password-secret",
                      pin: "4821",
                      customerEmail: "synthetic@example.invalid",
                      note: "visible synthetic field",
                    }),
                  },
                )
              }
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Secrets + body</Text>
            </Pressable>
            <Pressable
              testID="network-xhr-button"
              accessibilityRole="button"
              onPress={runXhr}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>XHR 200</Text>
            </Pressable>
            <Pressable
              testID="network-axios-button"
              accessibilityRole="button"
              onPress={() => void runAxios()}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Axios 200</Text>
            </Pressable>
            <Pressable
              testID="network-websocket-open-button"
              accessibilityRole="button"
              onPress={runWebSocketOpen}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>WS open</Text>
            </Pressable>
            <Pressable
              testID="network-websocket-close-button"
              accessibilityRole="button"
              onPress={runWebSocketClose}
              disabled={!isConnected}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                !isConnected && styles.disabledButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>WS close</Text>
            </Pressable>
          </View>
          {networkMessage ? (
            <Text testID="network-status" style={styles.helperText}>
              {networkMessage}
            </Text>
          ) : (
            <Text style={styles.helperText}>
              App results appear here; captured requests appear in ReactoCrown Network Requests.
              Fetch, XHR and Axios are captured once through one reversible hook.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Navigation lab · Sprint 09</Text>
            <Badge
              label={navigationSource === "expo-router" ? "EXPO ROUTER" : "RN FIXTURE"}
              color={C.info}
              background="#17263A"
            />
          </View>
          <Text style={styles.bodyText}>
            This playground uses nested Expo Router layouts: a root Stack, bottom Tabs, and a nested
            Tasks Stack with a dynamic <Text style={styles.inlineCode}>tasks/[id]</Text> route.
            Register <Text style={styles.inlineCode}>@reactocrown/navigation</Text> and inspect
            routes, hierarchy, params and navigation-only history in ReactoCrown.
          </Text>
          <Pressable
            testID="navigation-source-toggle"
            accessibilityRole="switch"
            accessibilityState={{ checked: navigationSource === "react-navigation" }}
            accessibilityLabel="Choose navigation source for next connect"
            onPress={() =>
              setNavigationSource((current) =>
                current === "expo-router" ? "react-navigation" : "expo-router",
              )
            }
            disabled={isConnected || isBusy}
            style={({ pressed }) => [
              styles.toggleRow,
              navigationSource === "react-navigation" && styles.toggleRowActive,
              (isConnected || isBusy) && styles.disabledButton,
              pressed && styles.pressedButton,
            ]}
          >
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Navigation source (next connect)</Text>
              <Text style={styles.helperText}>
                Expo Router uses useRootNavigationState() and usePathname(). The RN fixture uses
                real React Navigation tabs + native stack via an explicit container ref. Only one
                source is registered per connection; both are read-only in ReactoCrown.
              </Text>
            </View>
            <Badge
              label={navigationSource === "expo-router" ? "EXPO" : "RN FIXTURE"}
              color={navigationSource === "expo-router" ? C.primary : C.info}
              background={navigationSource === "expo-router" ? C.primaryMuted : "#17263A"}
            />
          </Pressable>
          <View style={styles.buttonGrid}>
            <Pressable
              testID="nav-open-tasks-button"
              accessibilityRole="button"
              onPress={() => router.push("/tasks")}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Open Tasks tab</Text>
            </Pressable>
            <Pressable
              testID="nav-open-detail-button"
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/tasks/[id]",
                  params: {
                    id: "demo-42",
                    token: "synthetic-navigation-token",
                    password: "synthetic-navigation-password",
                    customerEmail: "synthetic@example.invalid",
                    note: "synthetic-navigation-secret",
                    filter: "open",
                  },
                })
              }
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Push task detail</Text>
            </Pressable>
            <Pressable
              testID="nav-open-rn-fixture-button"
              accessibilityRole="button"
              onPress={() => router.push("/fixture")}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.smallLabButton,
                pressed && styles.pressedButton,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Open RN fixture</Text>
            </Pressable>
          </View>
          <Text style={styles.helperText}>
            Params include synthetic token/password/customerEmail/note values that are captured in
            ReactoCrown; the filter and id stay visible.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Custom commands lab · Sprint 10</Text>
            <Badge label="3 REGISTERED" color={C.primary} background={C.primaryMuted} />
          </View>
          <Text style={styles.bodyText}>
            Three explicit commands are registered with client.registerCommand(...) before each
            connect: Refresh demo config (select scope + optional note), Toggle fake development
            flag (boolean enabled) and Reset fictional state (destructive select scope). Open
            Commands in ReactoCrown to execute them, confirm destructive resets, and inspect results
            and execution-only history. No arbitrary eval, shell or remote code loading is
            registered.
          </Text>
          <View style={styles.statusGrid}>
            <Row
              label="Experimental flag"
              value={String(useProfileStore.getState().flags.experimentalSync)}
            />
            <Row label="Command capability" value="commands · 3 registered commands" />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Device identity</Text>
          <View style={styles.statusGrid}>
            <Row label="Application" value={`${deviceInfo.appName} ${deviceInfo.appVersion}`} />
            <Row label="Device" value={deviceInfo.deviceName} />
            <Row label="Platform" value={`${deviceInfo.platform} · OS ${deviceInfo.osVersion}`} />
            <Row
              label="Capabilities"
              value="logs, network, state, storage, queries, navigation, commands"
            />
            <Row label="Zustand stores" value="playground-cart · playground-profile" />
            <Row label="Storage providers" value="playground-mmkv · playground-async-storage" />
            <Row label="QueryClient" value="playground-react-query · TanStack Query v5" />
            <Row
              label="Navigation"
              value={
                navigationSource === "expo-router"
                  ? "playground-expo-router · Expo Router public hooks"
                  : "playground-react-navigation-fixture · NavigationContainer ref"
              }
            />
            <Row
              label="Instance"
              value={`Instance ${deviceProfile.toUpperCase()} · playground-instance-${deviceProfile}`}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Connect over USB / emulator</Text>
          <Text style={styles.helperText}>
            Loopback only. Local-network connections are not available.
          </Text>
          <View style={styles.codeBlock}>
            <Text style={styles.codeText} selectable>
              adb reverse tcp:9090 tcp:9090
            </Text>
          </View>
          <Text style={styles.bodyText}>
            1. Start ReactoCrown desktop and leave the local server running.{"\n"}
            2. Copy the pairing credential from Connection setup or the Devices dialog.{"\n"}
            3. Run adb reverse for the selected port, paste the credential above and press Connect.
            {"\n"}
            4. Press “Send sample log”, then open Logs in ReactoCrown to inspect persisted rows.
            {"\n"}
            5. For Network Requests: run pnpm dev:fixtures, adb reverse tcp:7070 tcp:7070, then use
            the Network lab. Requests are captured while connected; disconnect restores fetch and
            XMLHttpRequest.{"\n"}
            6. For State: open State in ReactoCrown to inspect Cart Store and Profile Store, then
            use the State lab controls below. Confirm profile.displayName is validated before edit.
            {"\n"}
            7. For Storage: open Storage in ReactoCrown to inspect Playground MMKV and AsyncStorage,
            search and page keys, and open values. Toggle test mutations before Connect to exercise
            confirmed add/edit/delete/clear against synthetic keys only.
            {"\n"}
            8. For Queries: start the fixture API, use the Query lab buttons, then open Queries in
            ReactoCrown to inspect query/mutation states and lazy cached details. Toggle test query
            actions before Connect to exercise confirmed refetch/invalidate/reset/remove.{"\n"}
            9. For Navigation: open the Tasks or RN fixture tab after connecting, push dynamic
            routes, switch tabs, toggle params and go back; inspect Navigation in ReactoCrown for
            hierarchy, captured params and navigation-only history. Choose the navigation source
            before Connect.{"\n"}
            10. For Commands: open Commands in ReactoCrown to inspect the three registered commands,
            run a parameterized command, toggle the fake flag, test invalid input and a destructive
            reset confirmation, and inspect results/history.
          </Text>
        </View>

        <Text style={styles.footerText}>
          {PLAYGROUND_APP_NAME} · synthetic development data only · ReactoCrown is disabled in
          production builds
        </Text>
      </ScrollView>
    </View>
  );
}

const mono = "monospace";
// Android 15+ edge-to-edge can report StatusBar.currentHeight as 0; keep a
// safe fallback so the header never sits under the system status bar.
const ANDROID_STATUS_BAR_FALLBACK = 40;
const TOP_INSET =
  Platform.OS === "android"
    ? Math.max(NativeStatusBar.currentHeight ?? 0, ANDROID_STATUS_BAR_FALLBACK) + 16
    : 20;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingBottom: 24,
    paddingTop: TOP_INSET,
    gap: 16,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: TOP_INSET,
    paddingBottom: 32,
    gap: 12,
  },
  header: { gap: 4, marginBottom: 4 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  brand: { color: C.text, fontSize: 22, fontWeight: "700", letterSpacing: 0.2 },
  subtitle: { color: C.muted, fontSize: 12, lineHeight: 18 },
  card: {
    backgroundColor: C.surface,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 6,
    padding: 14,
    gap: 8,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTitle: { color: C.text, fontSize: 15, fontWeight: "600" },
  bodyText: { color: C.secondary, fontSize: 12, lineHeight: 18 },
  helperText: { color: C.muted, fontSize: 11, lineHeight: 16 },
  fieldLabel: { color: C.secondary, fontSize: 11, fontWeight: "600", marginTop: 4 },
  input: {
    backgroundColor: C.bg,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 4,
    color: C.text,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    fontFamily: mono,
  },
  tokenRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tokenInput: { flex: 1 },
  buttonRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 4,
    backgroundColor: C.bg,
    padding: 10,
  },
  toggleRowActive: { borderColor: C.info, backgroundColor: "#121F2D" },
  profileBlock: {
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 4,
    backgroundColor: C.bg,
    padding: 10,
    gap: 8,
  },
  profileSelected: { borderColor: C.primary, backgroundColor: C.primaryMuted },
  profileSelectedText: { color: C.primary },
  toggleText: { flex: 1, gap: 3 },
  toggleTitle: { color: C.text, fontSize: 12, fontWeight: "600" },
  inlineCode: { color: C.primary, fontFamily: mono },
  buttonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  smallLabButton: { flexGrow: 1, minWidth: 86 },
  primaryButton: {
    backgroundColor: C.primary,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: { color: "#06231F", fontSize: 13, fontWeight: "700" },
  fullWidthButton: { width: "100%", marginTop: 4 },
  secondaryButton: {
    backgroundColor: C.elevated,
    borderColor: C.borderStrong,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: { color: C.secondary, fontSize: 12, fontWeight: "600" },
  flexButton: { flex: 1 },
  disabledButton: { opacity: 0.45 },
  pressedButton: { opacity: 0.75 },
  badge: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: 9, fontWeight: "700", letterSpacing: 0.6, fontFamily: mono },
  errorBox: {
    borderColor: "#5A2A2E",
    borderWidth: 1,
    backgroundColor: "#2B181B",
    borderRadius: 4,
    padding: 9,
    gap: 4,
  },
  errorText: { color: C.error, fontSize: 12, lineHeight: 17 },
  statusGrid: { gap: 4, marginTop: 4 },
  kvRow: {
    flexDirection: "row",
    gap: 8,
    borderTopColor: C.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    marginTop: 2,
  },
  kvLabel: {
    width: 86,
    color: C.muted,
    fontSize: 10,
    fontFamily: mono,
    textTransform: "uppercase",
  },
  kvValue: { flex: 1, color: C.secondary, fontSize: 11, lineHeight: 16, fontFamily: mono },
  codeBlock: {
    backgroundColor: C.bg,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
  },
  codeText: { color: C.primary, fontSize: 12, fontFamily: mono },
  footerText: { color: C.muted, fontSize: 10, textAlign: "center", lineHeight: 15, marginTop: 4 },
});
