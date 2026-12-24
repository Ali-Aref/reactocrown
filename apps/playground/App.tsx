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
import type { ReactoCrownClient, ReactoCrownStatus } from "@reactocrown/react-native";
import {
  DEFAULT_SERVER_URL,
  PLAYGROUND_APP_NAME,
  PLAYGROUND_APP_VERSION,
  configureClient,
  getDeviceInfo,
  isDevelopmentBuild,
  isEntryGuarded,
} from "./src/crown";

const C = {
  bg: "#0C1219",
  sidebar: "#101821",
  surface: "#131E28",
  elevated: "#192630",
  border: "#293B45",
  borderStrong: "#3B505B",
  primary: "#38DFC0",
  primaryMuted: "#173B36",
  text: "#E2ECF2",
  secondary: "#A6BAC8",
  muted: "#788D9C",
  error: "#F87171",
  warning: "#F4C56A",
  info: "#60A5FA",
} as const;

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

export default function App() {
  const devBuild = isDevelopmentBuild();
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [status, setStatus] = useState<ReactoCrownStatus | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [configured, setConfigured] = useState(false);
  const clientRef = useRef<ReactoCrownClient | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const guarded = isEntryGuarded();

  useEffect(() => {
    return () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      clientRef.current?.disconnect();
      clientRef.current = null;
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

  const handleConnect = () => {
    setLocalError(null);
    const trimmedToken = token.trim();
    if (trimmedToken.length === 0) {
      setLocalError("Paste the development pairing credential from ReactoCrown first.");
      return;
    }
    try {
      const client = configureClient({ url: serverUrl, token: trimmedToken });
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

          {localError ? (
            <Text testID="local-error" style={styles.errorText}>
              {localError}
            </Text>
          ) : null}

          <View style={styles.buttonRow}>
            <Pressable
              testID="connect-button"
              accessibilityRole="button"
              onPress={handleConnect}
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
            Press the button to send an explicit info log with synthetic structured data. The
            guaranteed-redacted event shows up in ReactoCrown with this device's identity.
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
          <Text style={styles.cardTitle}>Device identity</Text>
          <View style={styles.statusGrid}>
            <Row label="Application" value={`${deviceInfo.appName} ${deviceInfo.appVersion}`} />
            <Row label="Device" value={deviceInfo.deviceName} />
            <Row label="Platform" value={`${deviceInfo.platform} · OS ${deviceInfo.osVersion}`} />
            <Row label="Capabilities" value="logs" />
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
            4. Press “Send sample log” and watch the live preview in ReactoCrown.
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
