import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { C } from "../../../src/theme";

const SYNTHETIC_PARAMS = {
  token: "synthetic-navigation-token",
  password: "synthetic-navigation-password",
  customerEmail: "synthetic@example.invalid",
  note: "synthetic-navigation-secret",
  filter: "open",
} as const;

export default function TasksIndexScreen() {
  const router = useRouter();
  const openTask = (id: string) => {
    router.push({
      pathname: "/tasks/[id]",
      params: { id, ...SYNTHETIC_PARAMS },
    });
  };
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Expo Router tasks stack</Text>
      <Text style={styles.body}>
        This nested stack lives inside the Tasks tab of the Expo Router tab navigator. Open a
        dynamic task route, push another route, replace it or go back, then inspect the hierarchy,
        parameters and navigation-only history in ReactoCrown.
      </Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Synthetic route parameters</Text>
        <Text style={styles.mono}>id: demo-42 / demo-99</Text>
        <Text style={styles.mono}>token: synthetic-navigation-token (redacted on capture)</Text>
        <Text style={styles.mono}>password: synthetic-navigation-password (redacted)</Text>
        <Text style={styles.mono}>
          customerEmail: synthetic@example.invalid (configured redaction)
        </Text>
        <Text style={styles.mono}>
          note: synthetic-navigation-secret (literal secret redaction)
        </Text>
        <Text style={styles.mono}>filter: open (visible in params)</Text>
      </View>
      <Pressable
        testID="open-task-demo-42"
        accessibilityRole="button"
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        onPress={() => openTask("demo-42")}
      >
        <Text style={styles.primaryButtonText}>Open task /tasks/demo-42</Text>
      </Pressable>
      <Pressable
        testID="open-task-demo-99"
        accessibilityRole="button"
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        onPress={() => openTask("demo-99")}
      >
        <Text style={styles.secondaryButtonText}>Open task /tasks/demo-99</Text>
      </Pressable>
      <Text style={styles.helper}>
        Switch to the Setup tab or RN fixture tab to create nested tab and stack transitions. All
        routes and parameters here are synthetic development data.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { color: C.text, fontSize: 20, fontWeight: "700" },
  body: { color: C.secondary, fontSize: 12, lineHeight: 18 },
  helper: { color: C.muted, fontSize: 11, lineHeight: 16 },
  card: {
    backgroundColor: C.surface,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    gap: 4,
  },
  cardTitle: { color: C.text, fontSize: 14, fontWeight: "600", marginBottom: 4 },
  mono: { color: C.secondary, fontSize: 11, fontFamily: "monospace", lineHeight: 16 },
  primaryButton: {
    backgroundColor: C.primary,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 11,
    alignItems: "center",
  },
  primaryButtonText: { color: "#06231F", fontSize: 13, fontWeight: "700" },
  secondaryButton: {
    backgroundColor: C.elevated,
    borderColor: C.borderStrong,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
  },
  secondaryButtonText: { color: C.secondary, fontSize: 12, fontWeight: "600" },
  pressed: { opacity: 0.75 },
});
